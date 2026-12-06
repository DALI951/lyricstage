import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:youtube_explode_dart/youtube_explode_dart.dart';
import '../models/song.dart';
import 'gemini_client.dart';
import 'library_repo.dart';
import 'phone_media_bridge.dart';

final RegExp _uuidRe = RegExp(
  r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
  caseSensitive: false,
);

const Map<String, String> _browserHeaders = {
  'User-Agent':
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

bool isValidAudioBytes(List<int> buf) {
  if (buf.length < 12) return false;
  // MP4 / M4A (....ftyp)
  if (buf[4] == 0x66 && buf[5] == 0x74 && buf[6] == 0x79 && buf[7] == 0x70) {
    return true;
  }
  // MP3 ID3
  if (buf[0] == 0x49 && buf[1] == 0x44 && buf[2] == 0x33) return true;
  // MPEG frame sync
  if (buf[0] == 0xff && (buf[1] & 0xe0) == 0xe0 && (buf[1] & 0x06) != 0) {
    return true;
  }
  // OggS
  if (buf[0] == 0x4f && buf[1] == 0x67 && buf[2] == 0x67 && buf[3] == 0x53) {
    return true;
  }
  // RIFF WAVE
  if (buf[0] == 0x52 &&
      buf[1] == 0x49 &&
      buf[2] == 0x46 &&
      buf[3] == 0x46 &&
      buf[8] == 0x57 &&
      buf[9] == 0x41) {
    return true;
  }
  // FLAC
  if (buf[0] == 0x66 && buf[1] == 0x4c && buf[2] == 0x61 && buf[3] == 0x43) {
    return true;
  }
  // WebM / Matroska EBML
  if (buf[0] == 0x1a && buf[1] == 0x45 && buf[2] == 0xdf && buf[3] == 0xa3) {
    return true;
  }
  // ADTS AAC frame
  if (buf[0] == 0xff && (buf[1] & 0xf6) == 0xf0) return true;
  return false;
}

String? extractYouTubeId(String input) {
  final s = input.trim();
  if (RegExp(r'^[a-zA-Z0-9_-]{11}$').hasMatch(s)) return s;
  final uri = Uri.tryParse(s);
  if (uri == null) return null;
  final host = uri.host.toLowerCase();
  if (host == 'youtu.be') {
    final seg = uri.pathSegments.isNotEmpty ? uri.pathSegments.first : '';
    return RegExp(r'^[a-zA-Z0-9_-]{11}$').hasMatch(seg) ? seg : null;
  }
  if (host.contains('youtube.com') || host.contains('youtube-nocookie.com')) {
    final v = uri.queryParameters['v'];
    if (v != null && RegExp(r'^[a-zA-Z0-9_-]{11}$').hasMatch(v)) return v;
    final m = RegExp(r'^/(?:embed|shorts|live|v)/([a-zA-Z0-9_-]{11})')
        .firstMatch(uri.path);
    if (m != null) return m.group(1);
  }
  return null;
}

bool isSunoUrl(String input) {
  final uri = Uri.tryParse(input.trim());
  if (uri == null) return false;
  final h = uri.host.toLowerCase();
  return (uri.scheme == 'https' || uri.scheme == 'http') &&
      (h == 'suno.com' ||
          h == 'www.suno.com' ||
          h == 'suno.ai' ||
          h == 'www.suno.ai' ||
          h == 'app.suno.ai');
}

List<LyricCue> buildSimpleBpmCues(String rawLyrics, {double durationSec = 180}) {
  final lines = rawLyrics
      .split(RegExp(r'\r?\n'))
      .map((l) => l.trim())
      .where((l) => l.isNotEmpty)
      .toList();
  final kept = <({String text, String section})>[];
  var curSection = '';
  for (final l in lines) {
    if (RegExp(r'^\[[^\[\]]{1,60}\]$').hasMatch(l)) {
      curSection = l.substring(1, l.length - 1).trim();
      continue;
    }
    kept.add((text: l, section: curSection));
  }
  if (kept.isEmpty) return const [];
  final totalMs = ((durationSec > 20 ? durationSec : kept.length * 3.5) * 1000)
      .round();
  final step = (totalMs * 0.92 / kept.length).round().clamp(1400, 6500);
  final startOffset = (totalMs * 0.04).round();
  return [
    for (var i = 0; i < kept.length; i++)
      LyricCue(
        id: i,
        text: kept[i].text,
        section: kept[i].section,
        startMs: startOffset + i * step,
        endMs: startOffset + (i + 1) * step - 80,
      ),
  ];
}

class MediaImporter {
  static String _decodeEntities(String s) => s
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&#x27;', "'");

  static String? _metaContent(String html, String prop) {
    final re = RegExp(
      '<meta\\s+[^>]*(?:property|name)=["\']$prop["\'][^>]*content=["\']([^"\']*)["\']',
      caseSensitive: false,
    );
    final m = re.firstMatch(html);
    if (m != null) return _decodeEntities(m.group(1) ?? '').trim();
    final re2 = RegExp(
      '<meta\\s+[^>]*content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']$prop["\']',
      caseSensitive: false,
    );
    final m2 = re2.firstMatch(html);
    return m2 != null ? _decodeEntities(m2.group(1) ?? '').trim() : null;
  }

  /// Auto-downloads a Suno track's MP3 directly from Suno CDN (so Git stays MP3-free!).
  static Future<File?> ensureSunoAudioCached(
    SongRecord song,
    LibraryRepository repo,
  ) async {
    final existing = repo.getAudioFile(song);
    if (existing != null) return existing;
    if (song.source != 'suno') return null;

    final candidates = <String>[];
    if (song.remoteAudioUrl.startsWith('https://') &&
        !song.remoteAudioUrl.endsWith('.m3u8')) {
      candidates.add(song.remoteAudioUrl);
    }
    final uuid = _uuidRe.firstMatch(song.externalId.isNotEmpty
            ? song.externalId
            : song.sourceUrl)
        ?.group(0)
        ?.toLowerCase();
    if (uuid != null) {
      candidates.addAll([
        'https://cdn1.suno.ai/$uuid.mp3',
        'https://cdn2.suno.ai/$uuid.mp3',
        'https://cdn1.suno.ai/$uuid.m4a',
      ]);
    }

    for (final url in candidates.toSet()) {
      try {
        final res = await http
            .get(Uri.parse(url), headers: _browserHeaders)
            .timeout(const Duration(seconds: 35));
        if (res.statusCode == 200 && isValidAudioBytes(res.bodyBytes)) {
          final isM4a = url.contains('.m4a') ||
              (res.headers['content-type'] ?? '').contains('mp4');
          final upd = await repo.saveLocalAudioBytes(
            song.id,
            res.bodyBytes,
            ext: isM4a ? '.m4a' : '.mp3',
            mime: isM4a ? 'audio/mp4' : 'audio/mpeg',
            audioSource: 'suno-cdn',
          );
          if (upd != null) return repo.getAudioFile(upd);
        }
      } catch (_) {
        // try next CDN mirror
      }
    }
    return null;
  }

  /// Ensures cover art / YouTube thumbnail photo is downloaded & cached locally,
  /// even when Suno CDN audio returns HTTP 403.
  static Future<File?> ensureCoverCached(
    SongRecord song,
    LibraryRepository repo,
  ) async {
    final existing = repo.getCoverFile(song);
    if (existing != null) return existing;

    final candidates = <String>[];
    if (song.bestRemoteCover.startsWith('https://')) {
      candidates.add(song.bestRemoteCover);
    }
    if (song.isYouTube && song.youtubeId.isNotEmpty) {
      candidates.addAll([
        'https://i.ytimg.com/vi/${song.youtubeId}/maxresdefault.jpg',
        'https://i.ytimg.com/vi/${song.youtubeId}/hqdefault.jpg',
      ]);
    } else if (song.isSuno) {
      final uuid = _uuidRe
          .firstMatch(song.externalId.isNotEmpty ? song.externalId : song.sourceUrl)
          ?.group(0)
          ?.toLowerCase();
      if (uuid != null) {
        candidates.addAll([
          'https://cdn2.suno.ai/image_large_$uuid.jpeg',
          'https://cdn2.suno.ai/image_$uuid.jpeg',
        ]);
      }
    }

    for (final url in candidates.toSet()) {
      try {
        final res = await http
            .get(Uri.parse(url), headers: _browserHeaders)
            .timeout(const Duration(seconds: 12));
        if (res.statusCode == 200 && res.bodyBytes.length > 1024) {
          final ct = (res.headers['content-type'] ?? '').toLowerCase();
          final ext = ct.contains('webp')
              ? '.webp'
              : ct.contains('png')
                  ? '.png'
                  : '.jpg';
          await repo.saveLocalCoverBytes(song.id, res.bodyBytes, ext: ext);
          final upd = repo.getById(song.id);
          if (upd != null) return repo.getCoverFile(upd);
        }
      } catch (_) {
        // try next mirror
      }
    }
    return null;
  }

  /// Attaches a user-selected MP3/M4A/WAV/OGG/FLAC audio file to an existing song
  /// (e.g. a Suno track whose direct CDN returns HTTP 403).
  static Future<SongRecord> attachAudioFileToSong({
    required SongRecord song,
    required File file,
    required String displayName,
    required LibraryRepository repo,
  }) async {
    final extMatch =
        RegExp(r'\.([a-z0-9]+)$', caseSensitive: false).firstMatch(displayName);
    final ext = extMatch != null ? '.${extMatch.group(1)!.toLowerCase()}' : '.mp3';
    final mime = LibraryRepository.mimeTypeForExt(ext);
    final bytes = await file.readAsBytes();
    if (bytes.length < 1024) {
      throw Exception('Selected audio file appears to be empty.');
    }
    final saved = await repo.saveLocalAudioBytes(
      song.id,
      bytes,
      ext: ext,
      mime: mime,
      audioSource: 'upload',
      bumpUpdatedAt: true,
    );
    return saved ?? song;
  }

  /// Import Suno link right on Android: fetches metadata, downloads MP3 directly,
  /// and auto-treats lyrics with Gemini if an API key is configured!
  static Future<SongRecord> importSunoUrl({
    required String url,
    required LibraryRepository repo,
    String apiKey = '',
    String model = 'gemini-3.5-flash-lite',
    String overrideLyrics = '',
    bool autoSync = true,
    void Function(String msg)? onProgress,
  }) async {
    if (!isSunoUrl(url)) {
      throw Exception('Please paste a valid suno.com song link.');
    }
    onProgress?.call('Fetching Suno song info…');
    final client = http.Client();
    String finalUrl = url.trim();
    String html = '';
    try {
      final req = http.Request('GET', Uri.parse(finalUrl))
        ..headers.addAll(_browserHeaders)
        ..followRedirects = true;
      final streamed = await client.send(req).timeout(const Duration(seconds: 20));
      finalUrl = streamed.request?.url.toString() ?? finalUrl;
      html = await streamed.stream.bytesToString();
      if (streamed.statusCode >= 400) {
        throw Exception('Suno returned HTTP ${streamed.statusCode}.');
      }
    } finally {
      client.close();
    }

    final uuid = _uuidRe.firstMatch(finalUrl)?.group(0)?.toLowerCase() ??
        _uuidRe.firstMatch(html)?.group(0)?.toLowerCase() ??
        '';
    final ogTitle = _metaContent(html, 'og:title');
    final title = (ogTitle != null && ogTitle.isNotEmpty)
        ? ogTitle
            .replaceAll(RegExp(r'\s*\|\s*Suno\s*$', caseSensitive: false), '')
            .trim()
        : 'Untitled Suno Track';
    final coverUrl = _metaContent(html, 'og:image') ??
        (uuid.isNotEmpty ? 'https://cdn2.suno.ai/image_$uuid.jpeg' : '');
    final audioHint = _metaContent(html, 'og:audio') ??
        (uuid.isNotEmpty ? 'https://cdn1.suno.ai/$uuid.mp3' : '');

    // Best-effort prompt extraction from embedded JSON if overrideLyrics empty
    var lyrics = overrideLyrics.trim();
    if (lyrics.isEmpty) {
      final m = RegExp(r'\\"prompt\\":\\"((?:[^"\\]|\\\\.)*)\\"')
          .firstMatch(html);
      if (m != null) {
        try {
          lyrics = jsonDecode('"${m.group(1)!.replaceAll(r'\\', r'\')}"')
              .toString()
              .trim();
        } catch (_) {}
      }
    }

    final existing =
        uuid.isNotEmpty ? repo.findByExternalId('suno', uuid) : null;
    final id = existing?.id ?? LibraryRepository.createId('suno');
    final now = DateTime.now().millisecondsSinceEpoch;
    final initialCues = lyrics.isNotEmpty
        ? buildSimpleBpmCues(lyrics)
        : (existing?.cues ?? const <LyricCue>[]);

    var song = SongRecord(
      id: id,
      source: 'suno',
      sourceUrl: finalUrl,
      externalId: uuid,
      remoteAudioUrl: audioHint,
      remoteCoverUrl: coverUrl,
      title: title,
      artist: 'Suno Creator',
      rawLyrics: lyrics,
      cues: initialCues,
      timingSource: initialCues.isNotEmpty ? 'bpm' : 'none',
      favorite: existing?.favorite ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    );
    song = await repo.upsertSong(song, triggerSync: false);

    onProgress?.call('Downloading MP3 from Suno CDN…');
    final audioFile = await ensureSunoAudioCached(song, repo);
    if (coverUrl.startsWith('https://')) {
      try {
        final cr = await http
            .get(Uri.parse(coverUrl), headers: _browserHeaders)
            .timeout(const Duration(seconds: 15));
        if (cr.statusCode == 200 && cr.bodyBytes.isNotEmpty) {
          await repo.saveLocalCoverBytes(song.id, cr.bodyBytes, ext: '.jpg');
        }
      } catch (_) {}
    }

    song = repo.getById(song.id) ?? song;
    if (autoSync && audioFile != null && apiKey.isNotEmpty) {
      onProgress?.call('Syncing vocals once with Gemini AI…');
      try {
        final syncedCues = await GeminiClient.syncAudioLyrics(
          apiKey: apiKey,
          model: model,
          audioFile: audioFile,
          mimeType: song.audioMime,
          title: song.title,
          rawLyrics: song.rawLyrics,
        );
        if (syncedCues.isNotEmpty) {
          song = await repo.upsertSong(song.copyWith(
            cues: syncedCues,
            rawLyrics: song.rawLyrics.isNotEmpty
                ? song.rawLyrics
                : syncedCues.map((c) => c.text).join('\n'),
            timingSource: 'ai-line',
            syncConfidence: 0.88,
            syncModel: model,
          ));
          return song;
        }
      } catch (_) {
        // Keep downloaded audio + BPM lyrics if Gemini call fails
      }
    }

    return repo.upsertSong(song);
  }

  /// Extract native YouTube subtitles FIRST (`json3`, manual -> ASR) directly on Android!
  static Future<({List<LyricCue> cues, String lang, String tier, Map<String, String>? enMap})>
      fetchYouTubeCaptions(String videoId, String watchHtml) async {
    final marker = '"captionTracks":';
    final idx = watchHtml.indexOf(marker);
    if (idx < 0) {
      return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
    }
    final start = watchHtml.indexOf('[', idx);
    if (start < 0) {
      return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
    }
    var depth = 0;
    var inStr = false;
    var esc = false;
    var end = -1;
    for (var i = start; i < watchHtml.length; i++) {
      final ch = watchHtml.codeUnitAt(i);
      if (esc) {
        esc = false;
        continue;
      }
      if (ch == 92 && inStr) {
        esc = true;
        continue;
      }
      if (ch == 34) {
        inStr = !inStr;
        continue;
      }
      if (!inStr) {
        if (ch == 91) depth++;
        if (ch == 93) {
          depth--;
          if (depth == 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end < 0) {
      return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
    }
    List<Map<String, dynamic>> tracks = [];
    try {
      final raw = jsonDecode(watchHtml.substring(start, end)) as List;
      tracks = raw
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    } catch (_) {
      return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
    }
    if (tracks.isEmpty) {
      return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
    }

    // Prefer manual human captions over auto-generated ASR
    final manual = tracks.where((t) => t['kind'] != 'asr').toList();
    final asr = tracks.where((t) => t['kind'] == 'asr').toList();
    final ordered = [...manual, ...asr];

    Future<List<LyricCue>> loadJson3(String baseUrl) async {
      final sep = baseUrl.contains('?') ? '&' : '?';
      final url = baseUrl.contains('fmt=') ? baseUrl : '$baseUrl${sep}fmt=json3';
      final res = await http
          .get(Uri.parse(url), headers: _browserHeaders)
          .timeout(const Duration(seconds: 15));
      if (res.statusCode != 200 || !res.body.trimLeft().startsWith('{')) {
        return const [];
      }
      final j = jsonDecode(res.body) as Map<String, dynamic>;
      final events = (j['events'] as List?) ?? const [];
      final out = <LyricCue>[];
      for (final ev in events) {
        if (ev is! Map) continue;
        final segs = ev['segs'];
        if (segs is! List) continue;
        final text = segs
            .whereType<Map>()
            .map((s) => (s['utf8'] ?? '').toString())
            .join()
            .replaceAll(RegExp(r'\s+'), ' ')
            .trim();
        if (text.isEmpty) continue;
        final startMs = ((ev['tStartMs'] as num?) ?? 0).round();
        final durMs = ((ev['dDurationMs'] as num?) ?? 2400).round();
        out.add(LyricCue(
          id: out.length,
          text: text,
          startMs: startMs,
          endMs: startMs + (durMs > 300 ? durMs : 2000),
        ));
      }
      return out;
    }

    for (final t in ordered) {
      final baseUrl = (t['baseUrl'] ?? '').toString();
      if (baseUrl.isEmpty) continue;
      try {
        final cues = await loadJson3(baseUrl);
        if (cues.isNotEmpty) {
          final isAsr = t['kind'] == 'asr';
          final lang = (t['languageCode'] ?? 'auto').toString();
          return (
            cues: cues,
            lang: lang,
            tier: isAsr ? 'asr' : 'manual',
            enMap: null,
          );
        }
      } catch (_) {}
    }

    return (cues: const <LyricCue>[], lang: 'auto', tier: 'none', enMap: null);
  }

  static String _safeMusicFilename(String title, String suffix, String ext) {
    final base = title
        .replaceAll(RegExp(r'[<>:"/\\|?*\x00-\x1F]'), '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    final trimmed = base.length > 64 ? base.substring(0, 64).trim() : base;
    final cleanBase = trimmed.isNotEmpty ? trimmed : 'LyricStage_Track';
    final cleanExt = ext.startsWith('.') ? ext : '.$ext';
    return suffix.isNotEmpty ? '$cleanBase [$suffix]$cleanExt' : '$cleanBase$cleanExt';
  }

  /// Downloads audio-only stream from a YouTube video via `youtube_explode_dart`
  /// (trying multiple API clients with timeouts + temp-file validation),
  /// stores a cached copy for offline & screen-off background playback, AND exports
  /// a copy into the phone's public `Music/LyricStage/` folder via Android MediaStore.
  static Future<({File file, String ext, String mime, String musicDisplayPath})>
      _downloadYouTubeAudioFiles({
    required String videoId,
    required String songId,
    required String title,
    required String artist,
    required LibraryRepository repo,
    void Function(String msg)? onProgress,
  }) async {
    final yt = YoutubeExplode();
    final clientStrategies = <List<YoutubeApiClient>?>[
      null, // default youtube_explode_dart 3.x strategy
      [YoutubeApiClient.ios],
      [YoutubeApiClient.androidVr],
      [YoutubeApiClient.mweb],
    ];
    try {
      StreamManifest? manifest;
      AudioOnlyStreamInfo? chosen;
      Object? lastErr;

      for (var i = 0; i < clientStrategies.length; i++) {
        final strategy = clientStrategies[i];
        try {
          onProgress?.call(
            i == 0
                ? 'Fetching YouTube audio stream…'
                : 'Trying alternate YouTube stream (${i + 1}/${clientStrategies.length})…',
          );
          manifest = strategy == null
              ? await yt.videos.streamsClient
                  .getManifest(videoId)
                  .timeout(const Duration(seconds: 20))
              : await yt.videos.streamsClient
                  .getManifest(videoId, ytClients: strategy)
                  .timeout(const Duration(seconds: 20));
          final audioStreams = manifest.audioOnly.toList();
          if (audioStreams.isEmpty) continue;

          // Prefer MP4/M4A audio stream for universal Android MediaStore + just_audio compatibility
          final mp4Streams = audioStreams
              .where((s) => s.container.name.toLowerCase() == 'mp4')
              .toList()
            ..sort((a, b) =>
                b.bitrate.bitsPerSecond.compareTo(a.bitrate.bitsPerSecond));
          chosen = mp4Streams.isNotEmpty
              ? mp4Streams.first
              : (audioStreams
                    ..sort((a, b) => b.bitrate.bitsPerSecond
                        .compareTo(a.bitrate.bitsPerSecond)))
                  .first;
          break;
        } catch (e) {
          lastErr = e;
        }
      }

      if (chosen == null) {
        throw Exception(
          'Could not fetch downloadable YouTube audio${lastErr != null ? ' ($lastErr)' : ''}. '
          'Pair with PC on Wi-Fi to sync audio automatically.',
        );
      }

      final isMp4 = chosen.container.name.toLowerCase() == 'mp4';
      final ext = isMp4 ? '.m4a' : '.${chosen.container.name.toLowerCase()}';
      final mime = LibraryRepository.mimeTypeForExt(ext);
      final totalBytes = chosen.size.totalBytes;

      final dir = await repo.ensureSongMediaDir(songId);
      final tmpFile = File('${dir.path}/audio_dl_${DateTime.now().millisecondsSinceEpoch}$ext');
      final destFile = File('${dir.path}/audio$ext');
      final headBytes = <int>[];
      var downloaded = 0;

      Future<void> streamViaExplode() async {
        final sink = tmpFile.openWrite();
        try {
          final stream = yt.videos.streamsClient.get(chosen!);
          await for (final chunk in stream.timeout(const Duration(seconds: 25))) {
            sink.add(chunk);
            if (headBytes.length < 16) {
              headBytes.addAll(chunk.take(16 - headBytes.length));
            }
            downloaded += chunk.length;
            if (totalBytes > 0) {
              final pct = ((downloaded / totalBytes) * 100).clamp(0, 100).round();
              onProgress?.call('Downloading audio… $pct%');
            }
          }
          await sink.flush();
        } finally {
          await sink.close();
        }
      }

      Future<void> streamViaChunkedHttp() async {
        headBytes.clear();
        downloaded = 0;
        if (await tmpFile.exists()) await tmpFile.delete();
        final client = http.Client();
        final sink = tmpFile.openWrite();
        try {
          const chunkSize = 512 * 1024;
          var offset = 0;
          final target = totalBytes > 0 ? totalBytes : (128 * 1024 * 1024);
          while (offset < target) {
            final end = (offset + chunkSize - 1).clamp(0, target - 1);
            final req = http.Request('GET', chosen!.url)
              ..headers.addAll(_browserHeaders)
              ..headers['Range'] = 'bytes=$offset-$end';
            final res = await client.send(req).timeout(const Duration(seconds: 20));
            if (res.statusCode != 200 && res.statusCode != 206) {
              throw Exception('YouTube audio HTTP ${res.statusCode}');
            }
            final data =
                await res.stream.toBytes().timeout(const Duration(seconds: 25));
            if (data.isEmpty) break;
            sink.add(data);
            if (headBytes.length < 16) {
              headBytes.addAll(data.take(16 - headBytes.length));
            }
            downloaded += data.length;
            offset += data.length;
            if (totalBytes > 0) {
              final pct = ((downloaded / totalBytes) * 100).clamp(0, 100).round();
              onProgress?.call('Downloading audio… $pct%');
            }
            if (res.statusCode == 200 || data.length < chunkSize) break;
          }
          await sink.flush();
        } finally {
          await sink.close();
          client.close();
        }
      }

      try {
        try {
          await streamViaExplode();
        } catch (_) {
          onProgress?.call('Retrying audio download…');
          await streamViaChunkedHttp();
        }

        if (!await tmpFile.exists() || await tmpFile.length() < 4096) {
          throw Exception('Downloaded audio file was empty.');
        }
        if (headBytes.length >= 12 && !isValidAudioBytes(headBytes)) {
          throw Exception('Downloaded stream was not valid audio.');
        }

        // Remove older audio.* files with a different extension once validated
        await for (final ent in dir.list()) {
          if (ent is File) {
            final base = ent.uri.pathSegments.last;
            if (RegExp(r'^audio\.[a-z0-9]+$', caseSensitive: false).hasMatch(base) &&
                base != 'audio$ext') {
              try {
                await ent.delete();
              } catch (_) {}
            }
          }
        }
        if (await destFile.exists()) await destFile.delete();
        await tmpFile.rename(destFile.path);
      } catch (e) {
        if (await tmpFile.exists()) {
          try {
            await tmpFile.delete();
          } catch (_) {}
        }
        rethrow;
      }

      onProgress?.call('Saving copy to Music/LyricStage/…');
      final pubName = _safeMusicFilename(title, videoId, ext);
      String displayPath = 'App Cache/audio$ext';
      try {
        final pubSaved = await PhoneMediaBridge.saveToPublicMusicFolder(
          sourcePath: destFile.path,
          fileName: pubName,
          mimeType: mime,
          title: title,
          artist: artist,
          subFolder: 'LyricStage',
        );
        if (pubSaved != null) {
          displayPath = pubSaved.displayPath;
          final fLen = await destFile.length();
          await PhoneMediaBridge.markImportedKeys([
            'music/lyricstage/${pubSaved.fileName.toLowerCase()}::$fLen',
          ]);
        }
      } catch (_) {
        // Keep internal offline cache even if MediaStore export is denied
      }

      return (
        file: destFile,
        ext: ext,
        mime: mime,
        musicDisplayPath: displayPath,
      );
    } finally {
      yt.close();
    }
  }

  static Future<({List<LyricCue> cues, String lang, String tier})>
      _fetchCaptionsViaExplode(String videoId) async {
    final yt = YoutubeExplode();
    try {
      final manifest = await yt.videos.closedCaptions.getManifest(videoId);
      final tracks = manifest.tracks.toList();
      if (tracks.isEmpty) {
        return (cues: const <LyricCue>[], lang: 'auto', tier: 'none');
      }
      final manual = tracks.where((t) => !t.isAutoGenerated).toList();
      final auto = tracks.where((t) => t.isAutoGenerated).toList();
      final ordered = [...manual, ...auto];
      for (final t in ordered) {
        try {
          final cc = await yt.videos.closedCaptions.get(t);
          if (cc.captions.isEmpty) continue;
          final cues = <LyricCue>[];
          for (final c in cc.captions) {
            final text = c.text.replaceAll(RegExp(r'\s+'), ' ').trim();
            if (text.isEmpty) continue;
            final startMs = c.offset.inMilliseconds;
            final durMs = c.duration.inMilliseconds;
            cues.add(LyricCue(
              id: cues.length,
              text: text,
              startMs: startMs,
              endMs: startMs + (durMs > 300 ? durMs : 2200),
            ));
          }
          if (cues.isNotEmpty) {
            return (
              cues: cues,
              lang: t.language.code,
              tier: t.isAutoGenerated ? 'asr' : 'manual',
            );
          }
        } catch (_) {}
      }
    } catch (_) {
    } finally {
      yt.close();
    }
    return (cues: const <LyricCue>[], lang: 'auto', tier: 'none');
  }

  /// Download audio to `Music/LyricStage/` for an already-saved YouTube track
  /// (enables offline + screen-off background playback, and AI-syncs if it had no captions).
  static Future<({SongRecord song, String musicPath})>
      downloadAudioForExistingYouTubeSong({
    required SongRecord song,
    required LibraryRepository repo,
    String apiKey = '',
    String model = 'gemini-3.5-flash-lite',
    bool autoTreatIfNoLyrics = true,
    void Function(String msg)? onProgress,
  }) async {
    if (!song.isYouTube) {
      throw Exception('Not a YouTube track.');
    }
    await ensureCoverCached(song, repo);
    final freshSong = repo.getById(song.id) ?? song;
    final dl = await _downloadYouTubeAudioFiles(
      videoId: freshSong.youtubeId,
      songId: freshSong.id,
      title: freshSong.title,
      artist: freshSong.artist,
      repo: repo,
      onProgress: onProgress,
    );
    var updated = (await repo.upsertSong(
      freshSong.copyWith(
        localAudioFile: 'audio${dl.ext}',
        audioMime: dl.mime,
        audioSource: 'yt-download',
      ),
      triggerSync: true,
      urgentSync: true,
    ));

    // Fetch real subtitles first if song has none yet
    if (updated.cues.isEmpty) {
      onProgress?.call('Checking native YouTube subtitles…');
      final cap = await _fetchCaptionsViaExplode(song.youtubeId);
      if (cap.cues.isNotEmpty) {
        updated = await repo.upsertSong(updated.copyWith(
          cues: cap.cues,
          rawLyrics: cap.cues.map((c) => c.text).join('\n'),
          sourceLanguage: cap.lang,
          timingSource: cap.tier == 'asr' ? 'yt-asr' : 'yt-cc',
          syncConfidence: 0.92,
        ));
        return (song: updated, musicPath: dl.musicDisplayPath);
      }
    }

    // Only scan with Gemini AI if video truly has ZERO native subtitles!
    if (autoTreatIfNoLyrics && updated.cues.isEmpty && apiKey.isNotEmpty) {
      onProgress?.call('No subtitles — syncing vocals with Gemini AI…');
      try {
        final synced = await GeminiClient.syncAudioLyrics(
          apiKey: apiKey,
          model: model,
          audioFile: dl.file,
          mimeType: dl.mime,
          title: updated.title,
        );
        if (synced.isNotEmpty) {
          updated = await repo.upsertSong(updated.copyWith(
            cues: synced,
            rawLyrics: synced.map((c) => c.text).join('\n'),
            timingSource: 'ai-line',
            syncConfidence: 0.85,
            syncModel: model,
          ));
          return (song: updated, musicPath: dl.musicDisplayPath);
        }
      } catch (_) {}
    }

    return (song: updated, musicPath: dl.musicDisplayPath);
  }

  static Future<SongRecord> importYouTubeUrl({
    required String url,
    required LibraryRepository repo,
    bool skipCaptions = false,
    bool downloadAudioToMusic = true,
    String apiKey = '',
    String model = 'gemini-3.5-flash-lite',
    bool autoSyncIfNoCaptions = true,
    void Function(String msg)? onProgress,
  }) async {
    final videoId = extractYouTubeId(url);
    if (videoId == null) {
      throw Exception('Please paste a valid YouTube link.');
    }
    onProgress?.call('Fetching YouTube metadata & native subtitles…');
    var title = 'YouTube Video';
    var artist = 'YouTube';
    final thumbUrl = 'https://i.ytimg.com/vi/$videoId/hqdefault.jpg';

    try {
      final oe = await http
          .get(Uri.parse(
              'https://www.youtube.com/oembed?url=${Uri.encodeQueryComponent("https://www.youtube.com/watch?v=$videoId")}&format=json'))
          .timeout(const Duration(seconds: 10));
      if (oe.statusCode == 200) {
        final j = jsonDecode(oe.body) as Map<String, dynamic>;
        title = (j['title'] ?? title).toString().trim();
        artist = (j['author_name'] ?? artist).toString().trim();
      }
    } catch (_) {}

    List<LyricCue> cues = const [];
    var lang = 'auto';
    var timingSource = 'none';
    var durationSec = 0.0;

    if (!skipCaptions) {
      final exCap = await _fetchCaptionsViaExplode(videoId);
      if (exCap.cues.isNotEmpty) {
        cues = exCap.cues;
        lang = exCap.lang;
        timingSource = exCap.tier == 'asr' ? 'yt-asr' : 'yt-cc';
      } else {
        try {
          final wr = await http
              .get(
                Uri.parse('https://www.youtube.com/watch?v=$videoId'),
                headers: _browserHeaders,
              )
              .timeout(const Duration(seconds: 15));
          if (wr.statusCode == 200) {
            final dm = RegExp(r'"lengthSeconds":"(\d+)"').firstMatch(wr.body);
            if (dm != null) durationSec = double.tryParse(dm.group(1)!) ?? 0;
            final cap = await fetchYouTubeCaptions(videoId, wr.body);
            if (cap.cues.isNotEmpty) {
              cues = cap.cues;
              lang = cap.lang;
              timingSource = cap.tier == 'asr' ? 'yt-asr' : 'yt-cc';
            }
          }
        } catch (_) {}
      }
    }

    final existing = repo.findByExternalId('youtube', videoId);
    final id = existing?.id ?? LibraryRepository.createId('yt');
    final now = DateTime.now().millisecondsSinceEpoch;
    var song = SongRecord(
      id: id,
      source: 'youtube',
      sourceUrl: 'https://www.youtube.com/watch?v=$videoId',
      externalId: videoId,
      youtubeId: videoId,
      remoteCoverUrl: thumbUrl,
      title: title,
      artist: artist,
      durationSec: durationSec > 0 ? durationSec : (existing?.durationSec ?? 0),
      rawLyrics: cues.map((c) => c.text).join('\n'),
      cues: cues,
      sourceLanguage: lang,
      timingSource: timingSource,
      syncConfidence: cues.isNotEmpty ? 0.92 : null,
      favorite: existing?.favorite ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    );
    song = await repo.upsertSong(
      song,
      triggerSync: !downloadAudioToMusic,
      urgentSync: true,
    );

    // Cache video cover photo locally (offline cover & lock-screen notification artwork)
    await ensureCoverCached(song, repo);
    song = repo.getById(song.id) ?? song;

    if (downloadAudioToMusic) {
      final res = await downloadAudioForExistingYouTubeSong(
        song: song,
        repo: repo,
        apiKey: apiKey,
        model: model,
        autoTreatIfNoLyrics: !skipCaptions && autoSyncIfNoCaptions,
        onProgress: onProgress,
      );
      return res.song;
    }

    return song;
  }

  static Future<SongRecord> importLocalAudioFile({
    required File file,
    required String displayName,
    required LibraryRepository repo,
    String title = '',
    String artist = '',
    String rawLyrics = '',
    double durationSecHint = 0,
    String apiKey = '',
    String model = 'gemini-3.5-flash-lite',
    bool autoSync = true,
    void Function(String msg)? onProgress,
  }) async {
    final extMatch = RegExp(r'\.([a-z0-9]+)$', caseSensitive: false)
        .firstMatch(displayName);
    final ext = extMatch != null ? '.${extMatch.group(1)!.toLowerCase()}' : '.mp3';
    final cleanTitle = title.trim().isNotEmpty
        ? title.trim()
        : displayName.replaceAll(RegExp(r'\.[^.]+$'), '');
    final mime = ext == '.m4a'
        ? 'audio/mp4'
        : ext == '.wav'
            ? 'audio/wav'
            : ext == '.ogg'
                ? 'audio/ogg'
                : ext == '.flac'
                    ? 'audio/flac'
                    : 'audio/mpeg';

    final now = DateTime.now().millisecondsSinceEpoch;
    final id = LibraryRepository.createId('local');
    final initialCues = rawLyrics.trim().isNotEmpty
        ? buildSimpleBpmCues(rawLyrics, durationSec: durationSecHint > 0 ? durationSecHint : 180)
        : const <LyricCue>[];
    var song = SongRecord(
      id: id,
      source: 'local',
      title: cleanTitle,
      artist: artist.trim().isNotEmpty ? artist.trim() : 'Local Track',
      audioMime: mime,
      audioSource: 'upload',
      needsLanAudioTransfer: true,
      durationSec: durationSecHint > 0 ? durationSecHint : 0,
      rawLyrics: rawLyrics.trim(),
      cues: initialCues,
      timingSource: initialCues.isNotEmpty ? 'bpm' : 'none',
      createdAt: now,
      updatedAt: now,
    );
    await repo.upsertSong(song, triggerSync: false);
    onProgress?.call('Saving audio to local storage…');
    final bytes = await file.readAsBytes();
    final saved = await repo.saveLocalAudioBytes(
      id,
      bytes,
      ext: ext,
      mime: mime,
      audioSource: 'upload',
    );
    song = saved ?? song;

    if (autoSync && apiKey.isNotEmpty) {
      final cachedFile = repo.getAudioFile(song);
      if (cachedFile != null) {
        onProgress?.call('Syncing vocals once with Gemini AI…');
        try {
          final synced = await GeminiClient.syncAudioLyrics(
            apiKey: apiKey,
            model: model,
            audioFile: cachedFile,
            mimeType: mime,
            title: song.title,
            rawLyrics: song.rawLyrics,
          );
          if (synced.isNotEmpty) {
            song = song.copyWith(
              cues: synced,
              rawLyrics: song.rawLyrics.isNotEmpty
                  ? song.rawLyrics
                  : synced.map((c) => c.text).join('\n'),
              timingSource: 'ai-line',
              syncConfidence: 0.88,
              syncModel: model,
            );
          }
        } catch (_) {}
      }
    }
    return repo.upsertSong(song);
  }
}
