import 'dart:async';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../models/song.dart';
import '../services/gemini_client.dart';
import '../services/library_repo.dart';
import '../services/media_importer.dart';
import '../services/karaoke_schedule.dart';
import '../services/phone_media_bridge.dart';
import '../services/player_controller.dart';
import '../services/sync_manager.dart';
import '../services/updater_service.dart';
import '../widgets/karaoke_line.dart';
import '../widgets/lyric_auto_scroller.dart';
import '../widgets/song_cover.dart';
import 'add_song_sheet.dart';
import 'scan_phone_screen.dart';
import 'sync_settings_screen.dart';

class HomeScreen extends StatefulWidget {
  final LibraryRepository repo;
  final SyncManager sync;
  final PlayerController player;

  const HomeScreen({
    super.key,
    required this.repo,
    required this.sync,
    required this.player,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0; // 0 = Library, 1 = Stage, 2 = Add, 3 = Sync
  String _query = '';
  String _filter = 'all'; // all | suno | youtube | local | fav
  String? _activePlaylistId;
  bool _busyTransform = false;
  bool _busyYtDownload = false;
  bool _busyAttach = false;
  String _ytDownloadMsg = '';
  AppUpdateInfo? _updateInfo;
  bool _dismissedUpdate = false;
  bool _updatingApp = false;
  double _updateProgress = 0;
  String _updateLabel = '';
  String? _downloadedApkPath;

  final ScrollController _lyricsScroll = ScrollController();
  int _lastScrolledCue = -99;
  String _scrollSongId = '';

  @override
  void initState() {
    super.initState();
    unawaited(_checkUpdateSilently());
  }

  Future<void> _checkUpdateSilently() async {
    try {
      final info = await UpdaterService.checkLatest();
      if (mounted && info.hasUpdate) {
        setState(() => _updateInfo = info);
      }
    } catch (_) {}
  }

  Future<void> _startInAppUpdate() async {
    final info = _updateInfo;
    if (info == null || _updatingApp) return;
    setState(() {
      _updatingApp = true;
      _updateProgress = 0.02;
      _updateLabel = 'Preparing update ${info.latestTag}…';
    });
    try {
      if (_downloadedApkPath != null) {
        final st = await PhoneMediaBridge.installApk(_downloadedApkPath!);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                st == 'needs_permission'
                    ? 'Enable "Allow from this source" for LyricStage, then tap Install again.'
                    : 'Installer opened for ${info.latestTag}!',
              ),
            ),
          );
        }
        return;
      }
      final res = await UpdaterService.downloadAndInstall(
        info,
        onProgress: (p, label) {
          if (mounted) {
            setState(() {
              _updateProgress = p;
              _updateLabel = label;
            });
          }
        },
      );
      _downloadedApkPath = res.apkPath;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              res.status == 'needs_permission'
                  ? 'Enable "Allow from this source" in Settings, then tap Install ${info.latestTag} again.'
                  : 'Installer opened (${info.latestTag}${res.verifiedSha256 ? ' · SHA-256 ✓' : ''})',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Update error: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _updatingApp = false;
          _updateLabel = '';
        });
      }
    }
  }

  @override
  void dispose() {
    _lyricsScroll.dispose();
    super.dispose();
  }

  Future<void> _selectTrack(SongRecord song, String key, {bool force = false}) async {
    if (key == 'original') {
      widget.player.setTracks(primary: 'original');
      return;
    }
    final cached = song.tracks[key];
    if (!force && LibraryRepository.isTrackCached(song.cues, cached)) {
      widget.player.setTracks(primary: key);
      return;
    }
    if (song.cues.isEmpty) return;
    if (!widget.sync.hasApiKey) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Pair with PC or add Gemini API key in Sync tab first.')),
      );
      return;
    }
    final String mode;
    final String targetLang;
    final String label = SyncManager.labelForTrackKey(key);
    if (key == 'phonetic') {
      mode = 'phonetic';
      targetLang = 'en';
    } else if (key == 'english') {
      mode = 'english';
      targetLang = 'en';
    } else if (key.startsWith('lang:')) {
      mode = 'translate';
      targetLang = label;
    } else {
      mode = 'english';
      targetLang = 'en';
    }

    setState(() => _busyTransform = true);
    try {
      final map = await GeminiClient.transformTrack(
        apiKey: widget.sync.geminiApiKey,
        model: widget.sync.geminiModel,
        cues: song.cues,
        mode: mode,
        targetLang: targetLang,
      );
      if (map.isNotEmpty) {
        final normalized =
            LibraryRepository.normalizeTrackMapForCache(song.cues, map);
        final nextTracks = Map<String, Map<String, String>>.from(song.tracks);
        nextTracks[key] = normalized;
        await widget.repo.upsertSong(
          song.copyWith(tracks: nextTracks),
          urgentSync: true,
        );
        widget.player.setTracks(primary: key);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('$label saved & syncing!'),
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Transform error: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _busyTransform = false);
    }
  }

  void _showLanguageSheet(SongRecord song) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1A0D20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        final currentKey = widget.player.primaryTrack;
        final currentDefault = widget.sync.defaultDisplayTrack;
        final options = <({String key, String label, String sub})>[
          (key: 'original', label: 'Original Lyrics', sub: 'As written / sung'),
          (key: 'english', label: 'English', sub: 'Natural translation'),
          (key: 'phonetic', label: 'Sounds Like', sub: 'English phonetic pronunciation'),
          for (final l in SyncManager.supportedLanguages)
            if (l.code != 'en')
              (key: 'lang:${l.code}', label: l.name, sub: l.nativeName),
        ];

        return SafeArea(
          child: DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.65,
            maxChildSize: 0.9,
            builder: (_, scrollCtrl) => Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(18, 16, 18, 8),
                  child: Row(
                    children: [
                      const Icon(Icons.translate_rounded, size: 20),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Song Display Language',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                        ),
                      ),
                      TextButton(
                        onPressed: () async {
                          await widget.sync.saveLanguagePrefs(defaultTrack: currentKey);
                          if (ctx.mounted) Navigator.pop(ctx);
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  'Default language set to ${SyncManager.labelForTrackKey(currentKey)}.',
                                ),
                              ),
                            );
                          }
                        },
                        child: Text(
                          currentDefault == currentKey
                              ? 'Default ✓'
                              : 'Set Default',
                          style: const TextStyle(fontSize: 12.5),
                        ),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1, color: Color(0x1FFFFFFF)),
                Expanded(
                  child: ListView.builder(
                    controller: scrollCtrl,
                    itemCount: options.length,
                    itemBuilder: (_, i) {
                      final opt = options[i];
                      final isSelected = currentKey == opt.key;
                      final isCached = opt.key == 'original' ||
                          LibraryRepository.isTrackCached(
                              song.cues, song.tracks[opt.key]);
                      final isDef = currentDefault == opt.key;
                      return ListTile(
                        dense: true,
                        title: Text(
                          '${opt.label}${isCached && opt.key != 'original' ? ' ✓' : ''}',
                          style: TextStyle(
                            fontWeight: isSelected ? FontWeight.w800 : FontWeight.w500,
                          ),
                        ),
                        subtitle: Text(
                          isDef ? '${opt.sub} · Default for all songs' : opt.sub,
                          style: const TextStyle(fontSize: 11.5, color: Color(0x99FFE0F0)),
                        ),
                        trailing: isSelected
                            ? const Icon(Icons.check_circle, color: Color(0xFFFF72D2), size: 19)
                            : IconButton(
                                icon: Icon(
                                  isDef ? Icons.star_rounded : Icons.star_border_rounded,
                                  size: 18,
                                  color: isDef ? const Color(0xFFFFB74D) : Colors.white38,
                                ),
                                tooltip: 'Set as default display language',
                                onPressed: () async {
                                  await widget.sync.saveLanguagePrefs(defaultTrack: opt.key);
                                  if (ctx.mounted) Navigator.pop(ctx);
                                  await _selectTrack(song, opt.key);
                                },
                              ),
                        onTap: () {
                          Navigator.pop(ctx);
                          _selectTrack(song, opt.key);
                        },
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Future<void> _attachLocalAudio(SongRecord song) async {
    if (_busyAttach) return;
    setState(() => _busyAttach = true);
    try {
      final picked = await PhoneMediaBridge.pickSingleAudioFile();
      if (picked == null) return;
      final updated = await MediaImporter.attachAudioFileToSong(
        song: song,
        file: picked.file,
        displayName: picked.name,
        repo: widget.repo,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Attached “${picked.name}” to “${updated.title}”!')),
        );
      }
      await widget.player.playSong(updated.id);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Attach failed: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _busyAttach = false);
    }
  }

  void _openScanPhone() {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ScanPhoneScreen(
          repo: widget.repo,
          sync: widget.sync,
        ),
      ),
    );
  }

  Future<void> _downloadYtAudio(SongRecord song) async {
    if (_busyYtDownload) return;
    setState(() {
      _busyYtDownload = true;
      _ytDownloadMsg = 'Starting…';
    });
    try {
      final res = await MediaImporter.downloadAudioForExistingYouTubeSong(
        song: song,
        repo: widget.repo,
        apiKey: widget.sync.geminiApiKey,
        model: widget.sync.geminiModel,
        fetchFromCloud: widget.sync.tryDownloadAudioFromCloudOrDrive,
        fetchFromPc: widget.sync.tryDownloadAudioFromPcLan,
        onProgress: (m) => mounted ? setState(() => _ytDownloadMsg = m) : null,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Saved to ${res.musicPath} — background playback & cloud sync ready!',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Download failed: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _busyYtDownload = false;
          _ytDownloadMsg = '';
        });
      }
    }
  }

  Future<void> _fetchSunoAudio(SongRecord song) async {
    if (_busyYtDownload) return;
    setState(() {
      _busyYtDownload = true;
      _ytDownloadMsg = 'Checking Cloud DB & Suno…';
    });
    try {
      final f = await MediaImporter.ensureSunoAudioCached(
        song,
        widget.repo,
        fetchFromCloud: widget.sync.tryDownloadAudioFromCloudOrDrive,
        fetchFromPc: widget.sync.tryDownloadAudioFromPcLan,
        onProgress: (m) => mounted ? setState(() => _ytDownloadMsg = m) : null,
      );
      if (mounted) {
        if (f != null) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Saved MP3 to Music/LyricStage/ — ready to play!'),
            ),
          );
          await widget.player.playSong(song.id);
        } else {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text(
                'Suno blocks direct MP3 download (403 / encoded stream). Tap "Open Suno" to download it once, then "Attach MP3" — it syncs to your Cloud DB & PC automatically.',
              ),
              duration: Duration(seconds: 6),
            ),
          );
        }
      }
    } finally {
      if (mounted) {
        setState(() {
          _busyYtDownload = false;
          _ytDownloadMsg = '';
        });
      }
    }
  }

  Future<void> _exportSongToMusic(SongRecord song) async {
    final f = widget.repo.getAudioFile(song);
    if (f == null) return;
    final out = await MediaImporter.exportSongAudioToMusicFolder(song, f);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            out.isNotEmpty
                ? 'Saved to $out!'
                : 'Could not export to Music/LyricStage/.',
          ),
        ),
      );
    }
  }

  void _openAddSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1A0D20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (_) => AddSongSheet(
        repo: widget.repo,
        sync: widget.sync,
        onImported: _onSongImported,
      ),
    );
  }

  void _onSongImported(SongRecord song) {
    widget.player.viewSong(song.id);
    setState(() => _tab = 1);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Imported ${song.title} — syncing automatically!')),
    );
  }

  /// The "Add" tab: the SAME add-song form as the sheet, but as a permanent
  /// page. The sheet entry point was too easy to miss, so adding songs is now a
  /// bottom-bar tab.
  Widget _buildAddTab() {
    return AddSongSheet(
      repo: widget.repo,
      sync: widget.sync,
      embedded: true,
      onImported: _onSongImported,
    );
  }

  void _showVolumeSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1A0D20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => ListenableBuilder(
        listenable: widget.player,
        builder: (context, _) {
          final p = widget.player;
          final deck = p.playingSong;
          return Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Deck Controls',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                Row(
                  children: [
                    IconButton(
                      onPressed: p.toggleMute,
                      icon: Icon(p.muted || p.volume < 0.01
                          ? Icons.volume_off
                          : Icons.volume_up),
                    ),
                    Expanded(
                      child: Slider(
                        value: p.muted ? 0 : p.volume,
                        onChanged: p.setVolume,
                      ),
                    ),
                    Text('${((p.muted ? 0 : p.volume) * 100).round()}%'),
                  ],
                ),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: [
                    FilterChip(
                      label: const Text('Shuffle'),
                      selected: p.shuffle,
                      onSelected: (_) => p.toggleShuffle(),
                    ),
                    ActionChip(
                      label: Text('Repeat: ${p.repeatMode.name}'),
                      onPressed: p.cycleRepeat,
                    ),
                    ActionChip(
                      label: Text('${p.playbackRate}×'),
                      onPressed: p.cycleSpeed,
                    ),
                  ],
                ),
                if (deck != null) ...[
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Text('Lyric Offset: ', style: TextStyle(fontSize: 12.5)),
                      TextButton(
                        onPressed: () =>
                            widget.repo.adjustSyncOffset(deck.id, deck.syncOffsetMs - 200),
                        child: const Text('-0.2s'),
                      ),
                      Text(
                        '${deck.syncOffsetMs >= 0 ? '+' : ''}${deck.syncOffsetMs}ms',
                        style: const TextStyle(fontFamily: 'monospace'),
                      ),
                      TextButton(
                        onPressed: () =>
                            widget.repo.adjustSyncOffset(deck.id, deck.syncOffsetMs + 200),
                        child: const Text('+0.2s'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _createPlaylistDialog() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Playlist'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'Playlist name'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (name != null && name.isNotEmpty) {
      await widget.repo.createPlaylist(name);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([widget.repo, widget.sync, widget.player]),
      builder: (context, _) {
        final viewed = widget.player.viewedSong;
        final deck = widget.player.playingSong;
        final pal = (viewed ?? deck)?.palette ?? const SongPalette();

        return Stack(
          children: [
            Scaffold(
              backgroundColor: pal.bgDeep,
              body: Container(
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    center: const Alignment(-0.6, -0.8),
                    radius: 1.4,
                    colors: [
                      pal.orb1.withValues(alpha: 0.28),
                      pal.bgMid.withValues(alpha: 0.65),
                      pal.bgDeep,
                    ],
                  ),
                ),
                child: SafeArea(
                  bottom: false,
                  child: Column(
                    children: [
                      _buildTopBar(pal),
                      if (_updateInfo?.hasUpdate == true && !_dismissedUpdate)
                        Container(
                          margin: const EdgeInsets.fromLTRB(14, 0, 14, 6),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: pal.accent.withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: pal.accent.withValues(alpha: 0.45)),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Row(
                                children: [
                                  Icon(Icons.system_update_rounded, size: 17, color: pal.lit),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      _updatingApp
                                          ? _updateLabel
                                          : 'Update ${_updateInfo!.latestTag} available',
                                      style: const TextStyle(
                                          fontSize: 12, fontWeight: FontWeight.w700),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (!_updatingApp) ...[
                                    FilledButton(
                                      onPressed: _startInAppUpdate,
                                      style: FilledButton.styleFrom(
                                        visualDensity: VisualDensity.compact,
                                        padding: const EdgeInsets.symmetric(horizontal: 10),
                                        backgroundColor: pal.accent,
                                        foregroundColor: Colors.black,
                                      ),
                                      child: Text(
                                        _downloadedApkPath != null ? 'Install' : 'Update',
                                        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                      ),
                                    ),
                                    IconButton(
                                      visualDensity: VisualDensity.compact,
                                      padding: EdgeInsets.zero,
                                      constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                                      icon: const Icon(Icons.close, size: 16),
                                      onPressed: () => setState(() => _dismissedUpdate = true),
                                    ),
                                  ],
                                ],
                              ),
                              if (_updatingApp) ...[
                                const SizedBox(height: 6),
                                LinearProgressIndicator(
                                  value: _updateProgress > 0 ? _updateProgress : null,
                                  minHeight: 3.5,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                              ],
                            ],
                          ),
                        ),
                      Expanded(
                        child: IndexedStack(
                          index: _tab,
                          children: [
                            _buildLibraryTab(pal),
                            _buildStageTab(pal, viewed),
                            _buildAddTab(),
                            SyncSettingsScreen(sync: widget.sync),
                          ],
                        ),
                      ),
                      if (deck != null) _buildSinglePlayerDock(pal, deck),
                      NavigationBar(
                        height: 62,
                        backgroundColor: const Color(0xCC0D0714),
                        indicatorColor: pal.accent.withValues(alpha: 0.25),
                        selectedIndex: _tab,
                        onDestinationSelected: (i) => setState(() => _tab = i),
                        destinations: const [
                          NavigationDestination(
                            icon: Icon(Icons.library_music_outlined),
                            selectedIcon: Icon(Icons.library_music),
                            label: 'Library',
                          ),
                          NavigationDestination(
                            icon: Icon(Icons.lyrics_outlined),
                            selectedIcon: Icon(Icons.lyrics),
                            label: 'Stage',
                          ),
                          NavigationDestination(
                            icon: Icon(Icons.add_circle_outline),
                            selectedIcon: Icon(Icons.add_circle),
                            label: 'Add',
                          ),
                          NavigationDestination(
                            icon: Icon(Icons.sync_outlined),
                            selectedIcon: Icon(Icons.sync),
                            label: 'Sync',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              floatingActionButton: _tab == 0
                  ? Padding(
                      padding: EdgeInsets.only(bottom: deck != null ? 112 : 12),
                      child: FloatingActionButton(
                        backgroundColor: pal.accent,
                        foregroundColor: Colors.black,
                        onPressed: _openAddSheet,
                        child: const Icon(Icons.add),
                      ),
                    )
                  : null,
            ),
          ],
        );
      },
    );
  }

  Widget _buildTopBar(SongPalette pal) {
    final s = widget.sync;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 12, 6),
      child: Row(
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(9),
              gradient: LinearGradient(colors: [pal.orb1, pal.orb2]),
            ),
            child: const Icon(Icons.graphic_eq, size: 18, color: Colors.white),
          ),
          const SizedBox(width: 10),
          const Text(
            'LyricStage',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, letterSpacing: -0.4),
          ),
          const Spacer(),
          IconButton(
            tooltip: 'Scan phone for MP3s (opt-in)',
            icon: const Icon(Icons.manage_search_rounded, size: 22),
            onPressed: _openScanPhone,
          ),
          ActionChip(
            avatar: s.busy
                ? const SizedBox(
                    width: 13,
                    height: 13,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Icon(
                    s.isCloudDbConfigured
                        ? Icons.storage_rounded
                        : s.isCloudConfigured || s.isDriveBackupConfigured
                            ? Icons.cloud_done
                            : s.isPcPaired
                                ? Icons.wifi
                                : Icons.cloud_off,
                    size: 15,
                    color: s.hasAnySyncChannel
                        ? const Color(0xFF6EE7B7)
                        : Colors.white54,
                  ),
            label: Text(
              s.busy
                  ? 'Syncing…'
                  : (s.isCloudDbConfigured
                      ? 'Cloud DB'
                      : s.isDriveBackupConfigured
                          ? 'Drive'
                          : s.isCloudConfigured
                              ? 'Synced'
                              : s.isPcPaired
                                  ? 'PC Wi-Fi'
                                  : 'Setup Sync'),
              style: const TextStyle(fontSize: 11.5),
            ),
            onPressed: () {
              if (!s.hasAnySyncChannel) {
                setState(() => _tab = 3);
              } else {
                s.syncAll().then((msg) {
                  if (mounted) {
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(msg)));
                  }
                }).catchError((e) {
                  if (mounted) {
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text('$e')));
                  }
                });
              }
            },
          ),
        ],
      ),
    );
  }

  Widget _buildLibraryTab(SongPalette pal) {
    final activePl = _activePlaylistId == null
        ? null
        : widget.repo.playlists
            .where((p) => p.id == _activePlaylistId)
            .firstOrNull;
    final plSet = activePl?.songIds.toSet();
    final q = _query.trim().toLowerCase();

    final filtered = widget.repo.songs.where((s) {
      if (plSet != null && !plSet.contains(s.id)) return false;
      if (_filter == 'suno' && s.source != 'suno') return false;
      if (_filter == 'youtube' && s.source != 'youtube') return false;
      if (_filter == 'local' && s.source != 'local' && s.source != 'paste') {
        return false;
      }
      if (_filter == 'fav' && !s.favorite) return false;
      if (q.isEmpty) return true;
      return s.title.toLowerCase().contains(q) ||
          s.artist.toLowerCase().contains(q) ||
          s.rawLyrics.toLowerCase().contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: () async {
        await widget.sync.syncAll(quiet: true);
      },
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: TextField(
              onChanged: (v) => setState(() => _query = v),
              decoration: InputDecoration(
                hintText: 'Search title, artist, or any lyric line…',
                prefixIcon: const Icon(Icons.search, size: 19),
                isDense: true,
                filled: true,
                fillColor: Colors.white.withValues(alpha: 0.06),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ),
          SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                for (final f in const [
                  ('all', 'All'),
                  ('suno', 'Suno'),
                  ('youtube', 'YouTube'),
                  ('local', 'Local'),
                  ('fav', '★ Fav'),
                ])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(f.$2, style: const TextStyle(fontSize: 12)),
                      selected: _filter == f.$1,
                      onSelected: (_) => setState(() => _filter = f.$1),
                      visualDensity: VisualDensity.compact,
                    ),
                  ),
                const VerticalDivider(width: 14),
                ActionChip(
                  avatar: const Icon(Icons.manage_search, size: 15),
                  label: const Text('Scan Phone', style: TextStyle(fontSize: 11.5)),
                  visualDensity: VisualDensity.compact,
                  onPressed: _openScanPhone,
                ),
                const SizedBox(width: 6),
                ActionChip(
                  avatar: const Icon(Icons.playlist_add, size: 15),
                  label: const Text('New Playlist', style: TextStyle(fontSize: 11.5)),
                  visualDensity: VisualDensity.compact,
                  onPressed: _createPlaylistDialog,
                ),
                for (final pl in widget.repo.playlists)
                  Padding(
                    padding: const EdgeInsets.only(left: 6),
                    child: ChoiceChip(
                      label: Text('${pl.name} (${pl.songIds.length})',
                          style: const TextStyle(fontSize: 11.5)),
                      selected: _activePlaylistId == pl.id,
                      onSelected: (sel) => setState(
                          () => _activePlaylistId = sel ? pl.id : null),
                      visualDensity: VisualDensity.compact,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: filtered.isEmpty
                ? ListView(
                    children: [
                      const SizedBox(height: 80),
                      Icon(Icons.music_note,
                          size: 56, color: pal.accent.withValues(alpha: 0.45)),
                      const SizedBox(height: 12),
                      Center(
                        child: Text(
                          widget.repo.songs.isEmpty
                              ? 'Your library is empty.\nSync from PC or tap + to add a song.'
                              : 'No matching tracks',
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Color(0xAAFFE0F0)),
                        ),
                      ),
                    ],
                  )
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 100),
                    itemCount: filtered.length,
                    itemBuilder: (context, i) {
                      final s = filtered[i];
                      final isDeck = widget.player.playingSong?.id == s.id;
                      final isDeckPlaying = isDeck && widget.player.isPlaying;
                      final hasMp3 = widget.repo.hasLocalAudio(s);
                      return Card(
                        color: isDeckPlaying
                            ? pal.accent.withValues(alpha: 0.16)
                            : Colors.white.withValues(alpha: 0.04),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(
                            color: isDeckPlaying
                                ? pal.accent.withValues(alpha: 0.7)
                                : Colors.transparent,
                          ),
                        ),
                        margin: const EdgeInsets.symmetric(vertical: 3.5),
                        child: ListTile(
                          // Single tap opens Stage view WITHOUT stopping currently playing track!
                          onTap: () {
                            widget.player.viewSong(s.id);
                            setState(() => _tab = 1);
                          },
                          leading: Stack(
                            alignment: Alignment.center,
                            children: [
                              SongCover(song: s, repo: widget.repo, size: 50),
                              if (isDeckPlaying)
                                Container(
                                  width: 50,
                                  height: 50,
                                  decoration: BoxDecoration(
                                    color: Colors.black45,
                                    borderRadius: BorderRadius.circular(11),
                                  ),
                                  child: Icon(Icons.equalizer, color: pal.lit),
                                ),
                            ],
                          ),
                          title: Text(
                            s.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          subtitle: Row(
                            children: [
                              Text(
                                s.source.toUpperCase(),
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  color: s.isYouTube
                                      ? const Color(0xFFFCA5A5)
                                      : pal.accent,
                                ),
                              ),
                              const Text(' · ', style: TextStyle(fontSize: 11)),
                              Expanded(
                                child: Text(
                                  '${s.artist.isNotEmpty ? s.artist : 'Track'}'
                                  '${s.cues.isNotEmpty ? ' · ${s.cues.length} lines' : ''}'
                                  '${!hasMp3 ? (s.isYouTube ? ' · tap to download' : s.isSuno ? ' · needs MP3' : ' · pending sync') : ''}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 11.5, color: Color(0x99FFE0F0)),
                                ),
                              ),
                            ],
                          ),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (!isDeckPlaying)
                                IconButton(
                                  tooltip: 'Play now',
                                  icon: const Icon(Icons.play_arrow_rounded),
                                  onPressed: () {
                                    widget.player.playSong(s.id);
                                    setState(() => _tab = 1);
                                  },
                                ),
                              IconButton(
                                icon: Icon(
                                  s.favorite
                                      ? Icons.favorite
                                      : Icons.favorite_border,
                                  size: 19,
                                  color: s.favorite ? pal.accent : Colors.white54,
                                ),
                                onPressed: () => widget.repo.toggleFavorite(s.id),
                              ),
                            ],
                          ),
                          onLongPress: () => _songOptionsMenu(s),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  void _songOptionsMenu(SongRecord s) {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1A0D20),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.play_circle),
              title: Text('Play “${s.title}”'),
              onTap: () {
                Navigator.pop(ctx);
                widget.player.playSong(s.id);
                setState(() => _tab = 1);
              },
            ),
            for (final pl in widget.repo.playlists)
              ListTile(
                leading: Icon(pl.songIds.contains(s.id)
                    ? Icons.playlist_add_check
                    : Icons.playlist_add),
                title: Text(pl.songIds.contains(s.id)
                    ? 'Remove from ${pl.name}'
                    : 'Add to ${pl.name}'),
                onTap: () {
                  Navigator.pop(ctx);
                  widget.repo.toggleSongInPlaylist(pl.id, s.id);
                },
              ),
            ListTile(
              leading: const Icon(Icons.delete_outline, color: Color(0xFFF87171)),
              title: const Text('Delete track (syncs deletion)',
                  style: TextStyle(color: Color(0xFFFCA5A5))),
              onTap: () async {
                Navigator.pop(ctx);
                await widget.repo.deleteSong(s.id);
                await widget.player.stopIfDeleted(s.id);
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStageTab(SongPalette pal, SongRecord? song) {
    if (song == null) {
      return Center(
        child: FilledButton.icon(
          onPressed: _openAddSheet,
          icon: const Icon(Icons.add),
          label: const Text('Add Your First Song'),
        ),
      );
    }

    final isViewingPlaying = widget.player.isViewingPlaying;
    final nowMs = isViewingPlaying ? widget.player.deckNowMs : 0;
    final idxInfo = isViewingPlaying
        ? findActiveCueIndex(song.cues, nowMs)
        : (activeIdx: -1, nextIdx: -1);

    // Switching songs must re-centre even if both start on the same cue index.
    if (_scrollSongId != song.id) {
      _scrollSongId = song.id;
      _lastScrolledCue = -99;
    }

    if (isViewingPlaying &&
        idxInfo.activeIdx >= 0 &&
        idxInfo.activeIdx != _lastScrolledCue) {
      _lastScrolledCue = idxInfo.activeIdx;
      // Defer: we are inside build(), the scroll view has not laid out yet.
      WidgetsBinding.instance
          .addPostFrameCallback((_) => _lyricsFocus.focus(idxInfo.activeIdx));
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
          child: Column(
            children: [
              // Pure cover-photo + audio stage for ALL sources (including YouTube audio-only!)
              Row(
                children: [
                  SongCover(song: song, repo: widget.repo, size: 84, radius: 16),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          song.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.w900),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          '${song.artist.isNotEmpty ? song.artist : song.source.toUpperCase()} · ${song.timingSource}'
                          '${widget.repo.hasLocalAudio(song) ? ' · OFFLINE / BG' : song.isYouTube ? ' · AUDIO PENDING' : ' · NEEDS MP3'}',
                          style: const TextStyle(
                              fontSize: 12, color: Color(0xAAFFE0F0)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    if (!isViewingPlaying)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: FilledButton.icon(
                          onPressed: () => widget.player.playSong(song.id),
                          icon: const Icon(Icons.play_arrow, size: 17),
                          label: const Text('Play This Track'),
                          style: FilledButton.styleFrom(
                            visualDensity: VisualDensity.compact,
                            backgroundColor: pal.accent,
                            foregroundColor: Colors.black,
                          ),
                        ),
                      ),
                    if (song.isYouTube && !widget.repo.hasLocalAudio(song))
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          avatar: _busyYtDownload
                              ? const SizedBox(
                                  width: 13,
                                  height: 13,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.download_rounded, size: 15),
                          label: Text(
                            _busyYtDownload ? _ytDownloadMsg : 'Download Audio',
                            style: const TextStyle(fontSize: 11.5),
                          ),
                          visualDensity: VisualDensity.compact,
                          onPressed: _busyYtDownload ? null : () => _downloadYtAudio(song),
                        ),
                      ),
                    if (widget.repo.hasLocalAudio(song))
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          avatar: const Icon(Icons.folder_copy_outlined, size: 14),
                          label: const Text('Save to Music', style: TextStyle(fontSize: 11.5)),
                          visualDensity: VisualDensity.compact,
                          onPressed: () => _exportSongToMusic(song),
                        ),
                      ),
                    if (!song.isYouTube && !widget.repo.hasLocalAudio(song)) ...[
                      if (song.isSuno)
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ActionChip(
                            avatar: _busyYtDownload
                                ? const SizedBox(
                                    width: 13,
                                    height: 13,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : const Icon(Icons.cloud_download_outlined, size: 15),
                            label: Text(
                              _busyYtDownload ? _ytDownloadMsg : 'Fetch MP3',
                              style: const TextStyle(fontSize: 11.5),
                            ),
                            visualDensity: VisualDensity.compact,
                            onPressed: _busyYtDownload ? null : () => _fetchSunoAudio(song),
                          ),
                        ),
                      if (song.isSuno && song.sourceUrl.startsWith('http'))
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ActionChip(
                            avatar: const Icon(Icons.open_in_new, size: 14),
                            label: const Text('Open Suno', style: TextStyle(fontSize: 11.5)),
                            visualDensity: VisualDensity.compact,
                            onPressed: () => launchUrl(
                              Uri.parse(song.sourceUrl),
                              mode: LaunchMode.externalApplication,
                            ),
                          ),
                        ),
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          avatar: _busyAttach
                              ? const SizedBox(
                                  width: 13,
                                  height: 13,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.audio_file_rounded, size: 15),
                          label: Text(
                            _busyAttach ? 'Attaching…' : 'Attach MP3',
                            style: const TextStyle(fontSize: 11.5),
                          ),
                          visualDensity: VisualDensity.compact,
                          onPressed: _busyAttach ? null : () => _attachLocalAudio(song),
                        ),
                      ),
                    ],
                    if (!widget.repo.hasLocalAudio(song) && widget.sync.isPcPaired)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          avatar: const Icon(Icons.wifi_rounded, size: 14),
                          label: const Text('Sync PC', style: TextStyle(fontSize: 11.5)),
                          visualDensity: VisualDensity.compact,
                          onPressed: widget.sync.busy
                              ? null
                              : () async {
                                  final messenger = ScaffoldMessenger.of(context);
                                  try {
                                    final m = await widget.sync.syncWithPcLan();
                                    if (mounted) {
                                      messenger.showSnackBar(SnackBar(content: Text(m)));
                                    }
                                  } catch (e) {
                                    if (mounted) {
                                      messenger.showSnackBar(
                                        SnackBar(content: Text('PC sync error: $e')),
                                      );
                                    }
                                  }
                                },
                        ),
                      ),
                    if (isViewingPlaying &&
                        widget.player.needsAudioFile &&
                        song.cues.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          avatar: const Icon(Icons.timer_outlined, size: 14),
                          label: const Text('Silent Timer', style: TextStyle(fontSize: 11.5)),
                          visualDensity: VisualDensity.compact,
                          onPressed: widget.player.startSilentLyricTimer,
                        ),
                      ),
                    for (final tk in [
                      ('original', 'Original'),
                      ('english', 'English'),
                      ('phonetic', 'Sounds Like'),
                      for (final k in song.tracks.keys)
                        if (k.startsWith('lang:')) (k, SyncManager.labelForTrackKey(k)),
                    ])
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(
                            tk.$1 != 'original' &&
                                    LibraryRepository.isTrackCached(
                                        song.cues, song.tracks[tk.$1])
                                ? '${tk.$2} ✓'
                                : tk.$2,
                            style: const TextStyle(fontSize: 11.5),
                          ),
                          selected: widget.player.primaryTrack == tk.$1,
                          onSelected: _busyTransform
                              ? null
                              : (_) => _selectTrack(song, tk.$1),
                          visualDensity: VisualDensity.compact,
                        ),
                      ),
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ActionChip(
                        avatar: const Icon(Icons.translate_rounded, size: 14),
                        label: const Text('More Languages', style: TextStyle(fontSize: 11.5)),
                        visualDensity: VisualDensity.compact,
                        onPressed: _busyTransform ? null : () => _showLanguageSheet(song),
                      ),
                    ),
                    if (_busyTransform)
                      const Padding(
                        padding: EdgeInsets.only(left: 6),
                        child: SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                      ),
                  ],
                ),
              ),
              if (widget.player.statusNotice != null && isViewingPlaying)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    widget.player.statusNotice!,
                    style: TextStyle(fontSize: 11.5, color: pal.lit),
                    textAlign: TextAlign.center,
                  ),
                ),
            ],
          ),
        ),
        const Divider(height: 1, color: Color(0x1FFFFFFF)),
        Expanded(
          child: song.cues.isEmpty
              ? const Center(
                  child: Text(
                    'No timed lyrics yet for this track.',
                    style: TextStyle(color: Color(0x88FFE0F0)),
                  ),
                )
              : ListView.builder(
                  controller: _lyricsScroll,
                  padding: const EdgeInsets.fromLTRB(18, 16, 18, 90),
                  itemCount: song.cues.length,
                  itemBuilder: (context, i) {
                    final cue = song.cues[i];
                    final isActive = i == idxInfo.activeIdx;
                    final isPast =
                        isViewingPlaying && idxInfo.activeIdx >= 0 && i < idxInfo.activeIdx;
                    final text =
                        song.resolveTrackText(cue, widget.player.primaryTrack);
                    return InkWell(
                      key: _lyricsFocus.keyFor(song.id, i),
                      borderRadius: BorderRadius.circular(12),
                      onTap: () {
                        final targetSec =
                            ((cue.startMs + song.syncOffsetMs) / 1000.0)
                                .clamp(0.0, 36000.0);
                        if (isViewingPlaying) {
                          widget.player.seekTo(targetSec);
                          if (!widget.player.isPlaying) {
                            widget.player.togglePlay();
                          }
                        } else {
                          widget.player.playSong(song.id, startSec: targetSec);
                        }
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                            vertical: 10, horizontal: 8),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              width: 42,
                              child: Text(
                                formatDuration(cue.startMs / 1000.0),
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontFamily: 'monospace',
                                  color: isActive
                                      ? pal.accent
                                      : Colors.white38,
                                ),
                              ),
                            ),
                            Expanded(
                              child: _buildLyricLine(
                                song: song,
                                cue: cue,
                                text: text,
                                isActive: isActive,
                                isPast: isPast,
                                nowMs: nowMs,
                                pal: pal,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildLyricLine({
    required SongRecord song,
    required LyricCue cue,
    required String text,
    required bool isActive,
    required bool isPast,
    required int nowMs,
    required SongPalette pal,
  }) {
    final schedule = _scheduleFor(song, cue, text);
    return KaraokeLine(
      schedule: schedule,
      nowMs: nowMs,
      isActive: isActive && widget.player.isViewingPlaying,
      isPast: isPast,
      fontSize: 20,
      litColor: pal.lit,
      glowColor: pal.accent,
    );
  }

  /// Word timelines are cached for the WHOLE song + selected track: the lyric
  /// list rebuilds every ~55 ms while a song plays, so re-tokenizing ~100 lines
  /// on every tick would burn battery and drop frames.
  String _scheduleOwner = '';
  Map<int, KaraokeSchedule> _schedules = {};

  KaraokeSchedule _scheduleFor(SongRecord song, LyricCue cue, String text) {
    final owner = '${song.id}|${widget.player.primaryTrack}|${song.cues.length}';
    if (owner != _scheduleOwner) {
      _scheduleOwner = owner;
      _schedules = {};
    }
    return _schedules.putIfAbsent(
      cue.id,
      () => buildWordSchedule(
        cue: cue,
        displayText: text,
        isOriginalTrack: widget.player.primaryTrack == 'original',
      ),
    );
  }

  /// Keeps the line being sung in the MIDDLE of the lyric view.
  late final LyricAutoScroller _lyricsFocus = LyricAutoScroller(_lyricsScroll);

  /// THE single sound & playback control deck across the entire Android app.
  Widget _buildSinglePlayerDock(SongPalette pal, SongRecord deck) {
    final p = widget.player;
    final dur = p.durationSec > 0
        ? p.durationSec
        : (deck.durationSec > 0 ? deck.durationSec : 1.0);
    final pos = p.currentSec.clamp(0.0, dur);

    return Container(
      decoration: BoxDecoration(
        color: const Color(0xE0100718),
        border: Border(top: BorderSide(color: Colors.white.withValues(alpha: 0.1))),
      ),
      padding: const EdgeInsets.fromLTRB(12, 4, 8, 6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SliderTheme(
            data: SliderTheme.of(context).copyWith(
              trackHeight: 3,
              thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 5.5),
              overlayShape: const RoundSliderOverlayShape(overlayRadius: 12),
              activeTrackColor: pal.accent,
              thumbColor: Colors.white,
              inactiveTrackColor: Colors.white12,
            ),
            child: Slider(
              value: pos,
              min: 0,
              max: dur,
              onChanged: p.seekTo,
            ),
          ),
          Row(
            children: [
              Expanded(
                child: InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () {
                    p.focusPlayingSong();
                    setState(() => _tab = 1);
                  },
                  child: Row(
                    children: [
                      SongCover(song: deck, repo: widget.repo, size: 42, radius: 9),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    deck.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                                if (p.isViewingOther && p.isPlaying)
                                  Container(
                                    margin: const EdgeInsets.only(left: 6),
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 5, vertical: 1),
                                    decoration: BoxDecoration(
                                      color: pal.accent.withValues(alpha: 0.25),
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      'LIVE',
                                      style: TextStyle(
                                        fontSize: 9,
                                        fontWeight: FontWeight.w900,
                                        color: pal.lit,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                            Text(
                              '${formatDuration(pos)} / ${formatDuration(dur)}',
                              style: const TextStyle(
                                fontSize: 11,
                                fontFamily: 'monospace',
                                color: Color(0xAAFFE0F0),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.skip_previous_rounded),
                onPressed: p.playPrevious,
                visualDensity: VisualDensity.compact,
              ),
              Container(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: LinearGradient(colors: [pal.orb1, pal.orb2]),
                ),
                child: IconButton(
                  icon: p.loadingAudio
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                              strokeWidth: 2, color: Colors.white),
                        )
                      : Icon(
                          p.isPlaying
                              ? Icons.pause_rounded
                              : Icons.play_arrow_rounded,
                          color: Colors.white,
                        ),
                  onPressed: p.togglePlay,
                ),
              ),
              IconButton(
                icon: const Icon(Icons.skip_next_rounded),
                onPressed: p.playNext,
                visualDensity: VisualDensity.compact,
              ),
              IconButton(
                icon: const Icon(Icons.tune_rounded, size: 20),
                tooltip: 'Volume, speed, repeat & offset',
                onPressed: _showVolumeSheet,
                visualDensity: VisualDensity.compact,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
