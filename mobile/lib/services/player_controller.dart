import 'dart:async';
import 'dart:math';
import 'package:audio_session/audio_session.dart';
import 'package:flutter/foundation.dart';
import 'package:just_audio/just_audio.dart';
import 'package:just_audio_background/just_audio_background.dart';
import '../models/song.dart';
import 'library_repo.dart';
import 'media_importer.dart';
import 'playback_queue.dart';
import 'sync_manager.dart';

enum RepeatModeKind { off, all, one }

/// Imperative hook attached by the single persistent chrome-free YouTube WebView.
class YouTubeBridge {
  Future<void> Function()? play;
  Future<void> Function()? pause;
  Future<void> Function(double sec)? seekTo;
  Future<void> Function(double v01)? setVolume;
  Future<void> Function(bool muted)? setMuted;
  Future<void> Function(double rate)? setPlaybackRate;
}

/// Single global music player & karaoke clock engine.
/// Splits `viewedSong` from `playingSong` so browsing other tracks NEVER stops
/// the currently playing song — playback only stops when paused or another song starts!
class PlayerController extends ChangeNotifier {
  final LibraryRepository repo;
  final SyncManager? sync;
  final AudioPlayer _audio = AudioPlayer();
  final YouTubeBridge ytBridge = YouTubeBridge();

  Timer? _clockTimer;
  DateTime _lastTick = DateTime.now();

  String? _viewedSongId;
  String? _playingSongId;
  String? _playRecordedForId;

  /// Explicit playback queue.
  ///
  /// "Next" must NEVER be derived from `repo.songs` indexes: that list is
  /// re-sorted by `updatedAt` while you listen, so the playing song keeps
  /// jumping to index 0 and Next ping-pongs between two tracks (fixed here).
  final PlaybackQueue _queue = PlaybackQueue();
  bool _advancing = false;

  List<String> get queue => _queue.ids;
  int get queueIndex => _queue.index;

  bool isPlaying = false;
  bool loadingAudio = false;
  bool needsAudioFile = false;
  String? statusNotice;
  double currentSec = 0;
  double durationSec = 0;
  double volume = 0.9;
  bool muted = false;
  double playbackRate = 1.0;
  bool shuffle = false;
  RepeatModeKind repeatMode = RepeatModeKind.off;

  String primaryTrack = 'original'; // original | english | phonetic
  String secondaryTrack = 'none';

  bool _isBpmTimer = false;
  double _ytLastSec = 0;
  DateTime _ytLastPoll = DateTime.now();

  PlayerController(this.repo, {this.sync}) {
    _initAudio();
  }

  SongRecord? get viewedSong =>
      _viewedSongId != null ? repo.getById(_viewedSongId!) : repo.songs.firstOrNull;
  SongRecord? get playingSong =>
      _playingSongId != null ? repo.getById(_playingSongId!) : viewedSong;
  bool get isViewingPlaying =>
      viewedSong != null && playingSong != null && viewedSong!.id == playingSong!.id;
  bool get isViewingOther =>
      viewedSong != null && playingSong != null && viewedSong!.id != playingSong!.id;
  /// YouTube tracks now run in pure audio-only + cover-photo mode (no embedded video WebView!).
  /// Every playable track uses `just_audio_background` for offline & screen-off playback.
  bool get isPlayingYouTube => false;

  int get deckNowMs =>
      max(0, (currentSec * 1000).round() - (playingSong?.syncOffsetMs ?? 0));

  Future<void> _initAudio() async {
    try {
      final session = await AudioSession.instance;
      await session.configure(const AudioSessionConfiguration.music());
    } catch (_) {}

    _audio.playerStateStream.listen((st) {
      if (isPlayingYouTube || _isBpmTimer) return;
      if (st.processingState == ProcessingState.completed) {
        unawaited(_handleTrackEnded());
        return;
      }
      if (isPlaying != st.playing) {
        isPlaying = st.playing;
        _maybeRecordPlay();
        notifyListeners();
      }
    });

    _audio.durationStream.listen((d) {
      if (d != null && d.inMilliseconds > 0 && !isPlayingYouTube) {
        durationSec = d.inMilliseconds / 1000.0;
        notifyListeners();
      }
    });

    _audio.playbackEventStream.listen(
      (_) {},
      onError: (Object e, StackTrace _) {
        isPlaying = false;
        loadingAudio = false;
        statusNotice = 'Audio playback error: $e';
        notifyListeners();
      },
    );

    _clockTimer = Timer.periodic(const Duration(milliseconds: 55), (_) {
      final now = DateTime.now();
      final dt = min(0.25, now.difference(_lastTick).inMicroseconds / 1e6);
      _lastTick = now;

      final deck = playingSong;
      if (deck == null || !isPlaying) return;

      if (isPlayingYouTube) {
        final elapsed =
            min(0.4, now.difference(_ytLastPoll).inMicroseconds / 1e6);
        currentSec = _ytLastSec + elapsed * playbackRate;
        notifyListeners();
      } else if (_isBpmTimer) {
        final maxD = max(10.0, durationSec > 0 ? durationSec : (deck.durationSec > 0 ? deck.durationSec : 180.0));
        final next = currentSec + dt * playbackRate;
        if (next >= maxD) {
          currentSec = maxD;
          isPlaying = false;
          unawaited(_handleTrackEnded());
        } else {
          currentSec = next;
        }
        notifyListeners();
      } else {
        currentSec = _audio.position.inMilliseconds / 1000.0;
        notifyListeners();
      }
    });
  }

  void _maybeRecordPlay() {
    final deck = playingSong;
    if (isPlaying && deck != null && _playRecordedForId != deck.id) {
      _playRecordedForId = deck.id;
      unawaited(repo.recordPlay(deck.id));
    }
  }

  void onYouTubeState({required bool playing, bool ended = false, double? timeSec, double? durSec}) {
    if (!isPlayingYouTube) return;
    if (durSec != null && durSec > 0) durationSec = durSec;
    if (timeSec != null && timeSec >= 0) {
      _ytLastSec = timeSec;
      _ytLastPoll = DateTime.now();
      currentSec = timeSec;
    }
    if (ended) {
      isPlaying = false;
      unawaited(_handleTrackEnded());
      notifyListeners();
      return;
    }
    if (isPlaying != playing) {
      isPlaying = playing;
      _maybeRecordPlay();
    }
    notifyListeners();
  }

  /// Rebuilds the queue from the current library order when the playing song
  /// is not part of it (fresh play, playlist change, song deleted...).
  void _rebuildQueue([String? currentId]) {
    _queue.replace(
      repo.songs.map((s) => s.id),
      startId: currentId,
      shuffle: shuffle,
    );
  }

  int _ensureQueueIndex(String? id) => _queue.syncTo(
        id,
        repo.songs.map((s) => s.id),
        shuffle: shuffle,
      );

  /// Explicitly replaces the queue (playlist "play all", filtered view...).
  void setQueue(Iterable<String> songIds, {String? startId}) {
    final known = repo.songs.map((s) => s.id).toSet();
    _queue.replace(
      songIds.where(known.contains),
      startId: startId,
      shuffle: shuffle,
    );
    notifyListeners();
  }

  /// Serialises track changes so a manual Next racing the "completed" event
  /// can never advance twice.
  Future<void> _guardedAdvance(Future<void> Function() body) async {
    if (_advancing) return;
    _advancing = true;
    try {
      await body();
    } finally {
      _advancing = false;
    }
  }

  /// Single-tap browsing: shows the song on Stage WITHOUT stopping what's playing!
  void viewSong(String id) {
    final s = repo.getById(id);
    if (s == null) return;
    _viewedSongId = s.id;
    primaryTrack = 'original';
    secondaryTrack = 'none';
    if (!isPlaying && _playingSongId != s.id) {
      _playingSongId = s.id;
      _ensureQueueIndex(s.id);
      currentSec = 0;
      durationSec = s.durationSec;
      _isBpmTimer = false;
      needsAudioFile = false;
      statusNotice = null;
      _playRecordedForId = null;
      unawaited(_audio.stop());
    }
    notifyListeners();
  }

  void focusPlayingSong() {
    if (_playingSongId != null) {
      _viewedSongId = _playingSongId;
      notifyListeners();
    }
  }

  /// Explicitly stops the old track and starts playing `id` (optionally from `startSec`).
  Future<void> playSong(String id, {double startSec = 0, bool forceRestart = false}) async {
    final initialSong = repo.getById(id);
    if (initialSong == null) return;
    var song = initialSong;
    statusNotice = null;
    needsAudioFile = false;
    final clampedStart = max(0.0, startSec);

    if (!forceRestart && _playingSongId == song.id && (isPlaying || _audio.duration != null)) {
      _viewedSongId = song.id;
      _ensureQueueIndex(song.id);
      if (clampedStart > 0) await seekTo(clampedStart);
      if (!isPlaying) await togglePlay();
      notifyListeners();
      return;
    }

    // Stop previous engine cleanly
    await ytBridge.pause?.call();
    await _audio.stop();
    isPlaying = false;
    _isBpmTimer = false;
    _viewedSongId = song.id;
    _playingSongId = song.id;
    _ensureQueueIndex(song.id);
    _playRecordedForId = null;
    currentSec = clampedStart;
    durationSec = song.durationSec;
    _ytLastSec = clampedStart;
    _ytLastPoll = DateTime.now();
    notifyListeners();

    // Local, Suno, or YouTube audio-only -> plays via Android Foreground Service
    // (just_audio_background) so music keeps playing when the phone screen is locked!
    var file = repo.getAudioFile(song);
    if (file == null && sync != null && (sync!.isCloudDbConfigured || sync!.isDriveBackupConfigured)) {
      loadingAudio = true;
      statusNotice = 'Fetching MP3 from Cloud DB…';
      notifyListeners();
      file = await sync!.tryDownloadAudioFromCloudOrDrive(song).catchError((_) => null);
      song = repo.getById(id) ?? song;
      loadingAudio = false;
      statusNotice = null;
      if (_playingSongId != id) {
        notifyListeners();
        return;
      }
    }
    if (file == null && song.isYouTube) {
      loadingAudio = true;
      statusNotice = 'Downloading YouTube audio & cover photo…';
      notifyListeners();
      try {
        final res = await MediaImporter.downloadAudioForExistingYouTubeSong(
          song: song,
          repo: repo,
          autoTreatIfNoLyrics: false,
          fetchFromCloud: sync?.tryDownloadAudioFromCloudOrDrive,
          onProgress: (m) {
            if (_playingSongId == id) {
              statusNotice = m;
              notifyListeners();
            }
          },
        );
        song = res.song;
        file = repo.getAudioFile(song);
        statusNotice = null;
      } catch (e) {
        statusNotice =
            'Could not download YouTube audio: ${e.toString().replaceFirst('Exception: ', '')}';
      } finally {
        loadingAudio = false;
      }
      // User switched to another track while downloading
      if (_playingSongId != id) {
        notifyListeners();
        return;
      }
    } else if (file == null && song.isSuno) {
      loadingAudio = true;
      statusNotice = 'Checking Cloud DB & Suno audio…';
      notifyListeners();
      file = await MediaImporter.ensureSunoAudioCached(
        song,
        repo,
        fetchFromCloud: sync?.tryDownloadAudioFromCloudOrDrive,
      );
      unawaited(MediaImporter.ensureCoverCached(song, repo));
      song = repo.getById(id) ?? song;
      loadingAudio = false;
      statusNotice = null;
      if (_playingSongId != id) {
        notifyListeners();
        return;
      }
    }

    if (file != null) {
      try {
        final localCov = repo.getCoverFile(song);
        final artUri = localCov != null
            ? Uri.file(localCov.path)
            : (song.bestRemoteCover.startsWith('https://')
                ? Uri.tryParse(song.bestRemoteCover)
                : null);
        final source = AudioSource.file(
          file.path,
          tag: MediaItem(
            id: song.id,
            title: song.title,
            artist: song.artist.isNotEmpty ? song.artist : song.source.toUpperCase(),
            album: song.palette.label,
            duration: song.durationSec > 0
                ? Duration(milliseconds: (song.durationSec * 1000).round())
                : null,
            artUri: artUri,
          ),
        );
        await _audio.setAudioSource(source);
        await _audio.setVolume(muted ? 0 : volume);
        await _audio.setSpeed(playbackRate);
        if (clampedStart > 0) {
          await _audio.seek(Duration(milliseconds: (clampedStart * 1000).round()));
        }
        // IMPORTANT: Do NOT await `_audio.play()` — in `just_audio`, the returned Future
        // stays pending until playback is paused or reaches the end of the track!
        unawaited(
          _audio.play().catchError((Object e) {
            isPlaying = false;
            statusNotice = 'Could not play audio: $e';
            notifyListeners();
          }),
        );
        isPlaying = true;
        needsAudioFile = false;
        _maybeRecordPlay();
      } catch (e) {
        isPlaying = false;
        statusNotice = 'Could not play audio: $e';
      }
      notifyListeners();
      return;
    }

    // Do NOT silently pretend to play a missing MP3 — surface a clear message + action!
    isPlaying = false;
    _isBpmTimer = false;
    needsAudioFile = true;
    statusNotice ??= song.isSuno
        ? 'No MP3 yet for this Suno song (Suno blocks direct download). Tap "Attach MP3" or sync with PC over Wi-Fi.'
        : song.isYouTube
            ? 'YouTube audio not downloaded yet — tap "Download Audio" or sync with PC over Wi-Fi.'
            : song.needsLanAudioTransfer
                ? 'Audio file missing — sync with PC over Wi-Fi or tap "Attach MP3".'
                : 'No audio file attached yet — tap "Attach MP3" to hear sound.';
    notifyListeners();
  }

  /// Optional explicit silent lyric-timer mode when a user wants to read timed lyrics without an MP3.
  void startSilentLyricTimer() {
    final deck = playingSong;
    if (deck == null) return;
    _isBpmTimer = true;
    _lastTick = DateTime.now();
    isPlaying = true;
    statusNotice = 'Silent lyric timer (no audio file attached).';
    notifyListeners();
  }

  Future<void> togglePlay() async {
    final deck = playingSong;
    if (deck == null) return;
    if (_playingSongId != deck.id) {
      await playSong(deck.id, startSec: currentSec);
      return;
    }
    if (isPlayingYouTube) {
      if (isPlaying) {
        await ytBridge.pause?.call();
        isPlaying = false;
      } else {
        await ytBridge.play?.call();
        isPlaying = true;
        _ytLastPoll = DateTime.now();
      }
      notifyListeners();
      return;
    }
    if (_isBpmTimer) {
      isPlaying = !isPlaying;
      _lastTick = DateTime.now();
      notifyListeners();
      return;
    }
    if (_audio.processingState == ProcessingState.idle) {
      await playSong(deck.id, startSec: currentSec);
      return;
    }
    if (_audio.playing) {
      await _audio.pause();
      isPlaying = false;
    } else {
      unawaited(
        _audio.play().catchError((Object e) {
          isPlaying = false;
          statusNotice = 'Could not play audio: $e';
          notifyListeners();
        }),
      );
      isPlaying = true;
    }
    notifyListeners();
  }

  Future<void> seekTo(double sec) async {
    final deck = playingSong;
    if (deck == null) return;
    final maxD = durationSec > 0 ? durationSec : (deck.durationSec > 0 ? deck.durationSec : 3600.0);
    final clamped = sec.clamp(0.0, maxD);
    currentSec = clamped;
    if (isPlayingYouTube) {
      _ytLastSec = clamped;
      _ytLastPoll = DateTime.now();
      await ytBridge.seekTo?.call(clamped);
    } else if (!_isBpmTimer && _audio.processingState != ProcessingState.idle) {
      await _audio.seek(Duration(milliseconds: (clamped * 1000).round()));
    }
    notifyListeners();
  }

  Future<void> skip(double deltaSec) => seekTo(currentSec + deltaSec);

  Future<void> setVolume(double v) async {
    volume = v.clamp(0.0, 1.0);
    if (volume > 0 && muted) muted = false;
    await _audio.setVolume(muted ? 0 : volume);
    await ytBridge.setVolume?.call(volume);
    await ytBridge.setMuted?.call(muted);
    notifyListeners();
  }

  Future<void> toggleMute() async {
    muted = !muted;
    await _audio.setVolume(muted ? 0 : volume);
    await ytBridge.setMuted?.call(muted);
    notifyListeners();
  }

  Future<void> cycleSpeed() async {
    const speeds = [0.75, 0.85, 1.0, 1.1, 1.25];
    final idx = speeds.indexOf(playbackRate);
    playbackRate = speeds[(idx + 1) % speeds.length];
    await _audio.setSpeed(playbackRate);
    await ytBridge.setPlaybackRate?.call(playbackRate);
    notifyListeners();
  }

  void toggleShuffle() {
    shuffle = !shuffle;
    notifyListeners();
  }

  void cycleRepeat() {
    repeatMode = switch (repeatMode) {
      RepeatModeKind.off => RepeatModeKind.all,
      RepeatModeKind.all => RepeatModeKind.one,
      RepeatModeKind.one => RepeatModeKind.off,
    };
    notifyListeners();
  }

  void setTracks({String? primary, String? secondary}) {
    if (primary != null) primaryTrack = primary;
    if (secondary != null) secondaryTrack = secondary;
    notifyListeners();
  }

  Future<void> playPrevious() async {
    if (currentSec > 4) {
      await seekTo(0);
      return;
    }
    await _guardedAdvance(_advancePrevious);
  }

  Future<void> _advancePrevious() async {
    final curId = playingSong?.id;
    _ensureQueueIndex(curId);
    if (_queue.isEmpty) return;
    final prev = _queue.previousId(repeatAll: repeatMode == RepeatModeKind.all);
    if (prev != null) {
      await playSong(prev);
      return;
    }
    // First track: restart it instead of silently doing nothing.
    if (curId != null) await seekTo(0);
  }

  Future<void> playNext() => _guardedAdvance(_advanceNext);

  Future<void> _advanceNext() async {
    final curId = playingSong?.id;
    _ensureQueueIndex(curId);
    if (_queue.isEmpty) return;
    if (shuffle) {
      final pick = _queue.randomOtherId();
      if (pick != null) await playSong(pick);
      return;
    }
    final next = _queue.nextId(repeatAll: repeatMode == RepeatModeKind.all);
    if (next != null) await playSong(next);
  }

  Future<void> _handleTrackEnded() async {
    if (repeatMode == RepeatModeKind.one && playingSong != null) {
      // `forceRestart` because a completed player would otherwise fall into the
      // "already loaded" early-return of playSong and stay silent.
      await playSong(playingSong!.id, startSec: 0, forceRestart: true);
      return;
    }
    _ensureQueueIndex(playingSong?.id);
    final hasNext = shuffle
        ? _queue.length > 1
        : _queue.nextId() != null;
    if (hasNext || repeatMode == RepeatModeKind.all) {
      await _guardedAdvance(_advanceNext);
    } else {
      isPlaying = false;
      notifyListeners();
    }
  }

  Future<void> stopIfDeleted(String songId) async {
    _queue.remove(songId);
    if (_playingSongId == songId) {
      await ytBridge.pause?.call();
      await _audio.stop();
      isPlaying = false;
      _playingSongId = repo.songs.firstOrNull?.id;
      currentSec = 0;
    }
    if (_viewedSongId == songId) {
      _viewedSongId = _playingSongId ?? repo.songs.firstOrNull?.id;
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _clockTimer?.cancel();
    _audio.dispose();
    super.dispose();
  }
}
