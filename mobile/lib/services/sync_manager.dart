import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'crypto_vault.dart';
import 'library_repo.dart';
import 'media_importer.dart';

/// Dual-Channel Bidirectional Sync Manager:
/// 1) Direct PC LAN Sync (first-run 6-digit pairing -> syncs Gemini API key,
///    cloud config, library JSON, AND missing local MP3s in BOTH directions!).
/// 2) Private GitHub Repo Cloud Sync (works anytime with NO PC around — JSON only,
///    ZERO MP3s ever pushed to Git; hard-refuses any public repository!).
class SyncManager extends ChangeNotifier {
  static const _syncFile = 'lyricstage-sync.json';
  static const _vaultFile = 'vault.enc.json';
  static const _secure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  final LibraryRepository repo;
  Timer? _debounce;
  Timer? _periodic;

  bool initialized = false;
  bool onboardingDone = false;
  bool busy = false;
  String statusMessage = 'Not synced yet';
  int lastSyncAt = 0;

  String deviceId = '';
  String deviceName = 'Android Phone';
  String pcLanUrl = '';
  String geminiModel = 'gemini-3.5-flash-lite';
  String customLang = 'ar';
  String cloudRepo = '';
  String cloudBranch = 'main';
  bool cloudEnabled = false;

  // Stored strictly inside hardware-backed Android Keystore (FlutterSecureStorage)
  String _geminiApiKey = '';
  String _pcSyncToken = '';
  String _cloudToken = '';

  String get geminiApiKey => _geminiApiKey;
  bool get hasApiKey => _geminiApiKey.isNotEmpty;
  String get apiKeyMasked => _mask(_geminiApiKey);
  bool get isPcPaired => pcLanUrl.isNotEmpty && _pcSyncToken.isNotEmpty;
  bool get hasCloudToken => _cloudToken.isNotEmpty;
  String get cloudTokenMasked => _mask(_cloudToken);
  bool get isCloudConfigured =>
      cloudEnabled && cloudRepo.isNotEmpty && _cloudToken.isNotEmpty;

  SyncManager(this.repo);

  static String _mask(String s) {
    if (s.isEmpty) return '';
    if (s.length <= 8) return '••••••••';
    return '${s.substring(0, 4)}••••••••${s.substring(s.length - 4)}';
  }

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    onboardingDone = prefs.getBool('ls_onboarding_done') ?? false;
    deviceId = prefs.getString('ls_device_id') ?? '';
    if (deviceId.isEmpty) {
      deviceId = LibraryRepository.createId('phone');
      await prefs.setString('ls_device_id', deviceId);
    }
    deviceName = prefs.getString('ls_device_name') ??
        'Android (${Platform.operatingSystemVersion.split(' ').first})';
    pcLanUrl = prefs.getString('ls_pc_lan_url') ?? '';
    geminiModel =
        prefs.getString('ls_gemini_model') ?? 'gemini-3.5-flash-lite';
    customLang = prefs.getString('ls_custom_lang') ?? 'ar';
    cloudRepo = prefs.getString('ls_cloud_repo') ?? '';
    cloudBranch = prefs.getString('ls_cloud_branch') ?? 'main';
    cloudEnabled = prefs.getBool('ls_cloud_enabled') ?? false;
    lastSyncAt = prefs.getInt('ls_last_sync_at') ?? 0;
    statusMessage = prefs.getString('ls_last_status') ?? 'Ready to sync';

    _geminiApiKey = (await _secure.read(key: 'ls_gemini_key')) ?? '';
    _pcSyncToken = (await _secure.read(key: 'ls_pc_sync_token')) ?? '';
    _cloudToken = (await _secure.read(key: 'ls_cloud_token')) ?? '';

    repo.onLocalMutation = scheduleAutoSync;
    initialized = true;
    notifyListeners();

    _startPeriodicLoop();
    if (isPcPaired || isCloudConfigured) {
      // Quiet boot sync: tries LAN first (2.5s timeout), always updates Cloud!
      unawaited(syncAll(quiet: true));
    }
  }

  void _startPeriodicLoop() {
    _periodic?.cancel();
    _periodic = Timer.periodic(const Duration(minutes: 5), (_) {
      if (!busy && (isPcPaired || isCloudConfigured)) {
        unawaited(syncAll(quiet: true));
      }
    });
  }

  void scheduleAutoSync() {
    if (!isPcPaired && !isCloudConfigured) return;
    _debounce?.cancel();
    _debounce = Timer(const Duration(seconds: 6), () {
      if (!busy) unawaited(syncAll(quiet: true));
    });
  }

  Future<void> markOnboardingComplete() async {
    onboardingDone = true;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('ls_onboarding_done', true);
    notifyListeners();
  }

  Future<void> saveApiKey(String key, {String? model}) async {
    _geminiApiKey = key.trim();
    if (_geminiApiKey.isEmpty) {
      await _secure.delete(key: 'ls_gemini_key');
    } else {
      await _secure.write(key: 'ls_gemini_key', value: _geminiApiKey);
    }
    if (model != null && model.isNotEmpty) {
      geminiModel = model;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ls_gemini_model', geminiModel);
    }
    notifyListeners();
  }

  Future<void> _setStatus(String msg, {bool markTime = false}) async {
    statusMessage = msg;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('ls_last_status', msg);
    if (markTime) {
      lastSyncAt = DateTime.now().millisecondsSinceEpoch;
      await prefs.setInt('ls_last_sync_at', lastSyncAt);
    }
    notifyListeners();
  }

  static String normalizeBaseUrl(String raw) {
    var s = raw.trim().replaceAll(RegExp(r'/+$'), '');
    if (s.isEmpty) return '';
    if (!s.startsWith('http://') && !s.startsWith('https://')) {
      s = 'http://$s';
    }
    final uri = Uri.tryParse(s);
    if (uri != null && !uri.hasPort && uri.scheme == 'http') {
      return '${uri.scheme}://${uri.host}:4785';
    }
    return s;
  }

  /// Parses `lyricstage://pair?url=http%3A%2F%2F192.168.1.50%3A4785&code=123456`
  static ({String url, String code})? parsePairLink(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null || uri.scheme != 'lyricstage') return null;
    final url = uri.queryParameters['url'] ?? '';
    final code = uri.queryParameters['code'] ?? '';
    if (code.isEmpty) return null;
    return (url: url, code: code);
  }

  /// First-use PC pairing handshake: exchanges 6-digit code for permanent syncToken,
  /// Gemini API key, private GitHub cloud config, and immediately runs full LAN sync!
  Future<String> pairWithPc({
    required String rawUrl,
    required String code,
  }) async {
    final base = normalizeBaseUrl(rawUrl);
    if (base.isEmpty) throw Exception('Enter your PC LAN address (e.g. 192.168.1.10:4785).');
    final cleanCode = code.replaceAll(RegExp(r'\D'), '');
    if (cleanCode.length != 6) throw Exception('Enter the 6-digit pairing code shown on your PC.');

    busy = true;
    await _setStatus('Pairing with PC…');
    try {
      final res = await http
          .post(
            Uri.parse('$base/api/sync/pair/redeem'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'code': cleanCode,
              'deviceId': deviceId,
              'deviceName': deviceName,
            }),
          )
          .timeout(const Duration(seconds: 12));
      final body = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200 || body['ok'] != true) {
        throw Exception(body['error'] ?? 'Pairing failed (HTTP ${res.statusCode}).');
      }

      _pcSyncToken = (body['syncToken'] ?? '').toString();
      pcLanUrl = base;
      await _secure.write(key: 'ls_pc_sync_token', value: _pcSyncToken);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ls_pc_lan_url', pcLanUrl);

      final cfg = body['config'] is Map
          ? Map<String, dynamic>.from(body['config'] as Map)
          : const <String, dynamic>{};
      await _applyPcConfig(cfg);
      await markOnboardingComplete();
      busy = false;
      final syncSummary = await syncWithPcLan();
      return 'Paired & synced! $syncSummary';
    } catch (e) {
      busy = false;
      await _setStatus('Pairing failed: $e');
      rethrow;
    }
  }

  Future<void> _applyPcConfig(Map<String, dynamic> cfg) async {
    final prefs = await SharedPreferences.getInstance();
    final key = (cfg['apiKey'] ?? '').toString().trim();
    if (key.isNotEmpty) {
      _geminiApiKey = key;
      await _secure.write(key: 'ls_gemini_key', value: key);
    }
    final m = (cfg['model'] ?? '').toString().trim();
    if (m.isNotEmpty) {
      geminiModel = m;
      await prefs.setString('ls_gemini_model', m);
    }
    final lang = (cfg['customLang'] ?? '').toString().trim();
    if (lang.isNotEmpty) {
      customLang = lang;
      await prefs.setString('ls_custom_lang', lang);
    }
    if (cfg['cloudSync'] is Map) {
      final cs = Map<String, dynamic>.from(cfg['cloudSync'] as Map);
      final r = (cs['repo'] ?? '').toString().trim();
      final tok = (cs['token'] ?? '').toString().trim();
      if (r.isNotEmpty && tok.isNotEmpty) {
        cloudRepo = r;
        cloudBranch = (cs['branch'] ?? 'main').toString().trim();
        cloudEnabled = cs['enabled'] != false;
        _cloudToken = tok;
        await _secure.write(key: 'ls_cloud_token', value: tok);
        await prefs.setString('ls_cloud_repo', cloudRepo);
        await prefs.setString('ls_cloud_branch', cloudBranch);
        await prefs.setBool('ls_cloud_enabled', cloudEnabled);
      }
    }
    notifyListeners();
  }

  Future<void> unpairPc() async {
    pcLanUrl = '';
    _pcSyncToken = '';
    await _secure.delete(key: 'ls_pc_sync_token');
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('ls_pc_lan_url');
    notifyListeners();
  }

  /// Bidirectional PC <-> Phone LAN sync (library JSON + API key refresh + MP3 transfer both ways!)
  Future<String> syncWithPcLan({bool shortTimeout = false}) async {
    if (!isPcPaired) throw Exception('Pair with your PC first.');
    busy = true;
    await _setStatus('Syncing with PC over Wi-Fi…');
    try {
      final headers = {
        'Content-Type': 'application/json',
        'X-LyricStage-Token': _pcSyncToken,
      };
      final timeout = Duration(seconds: shortTimeout ? 3 : 15);

      // 1) Pull latest Gemini API key & Cloud Sync config from PC
      try {
        final cfgRes = await http
            .get(Uri.parse('$pcLanUrl/api/sync/config'), headers: headers)
            .timeout(timeout);
        if (cfgRes.statusCode == 200) {
          final cj = jsonDecode(cfgRes.body) as Map<String, dynamic>;
          if (cj['config'] is Map) {
            await _applyPcConfig(Map<String, dynamic>.from(cj['config'] as Map));
          }
        }
      } catch (_) {}

      // 2) Exchange full LWW manifest + audio inventory
      final snap =
          repo.buildPortableSnapshot(deviceId: deviceId, deviceName: deviceName);
      final exRes = await http
          .post(
            Uri.parse('$pcLanUrl/api/sync/exchange'),
            headers: headers,
            body: jsonEncode({
              ...snap,
              'audioInventory': repo.buildAudioInventory(),
            }),
          )
          .timeout(Duration(seconds: shortTimeout ? 4 : 25));

      if (exRes.statusCode == 401) {
        throw Exception('PC rejected sync token — re-pair with a fresh 6-digit code.');
      }
      if (exRes.statusCode != 200) {
        throw Exception('PC LAN sync failed (HTTP ${exRes.statusCode}).');
      }
      final data = jsonDecode(exRes.body) as Map<String, dynamic>;
      final merged = await repo.mergeRemoteSnapshot(
        Map<String, dynamic>.from(data['snapshot'] as Map),
      );

      // 3) Download missing MP3s/audio from PC -> Phone
      var dlAudio = 0;
      final avail = (data['availableAudioOnServer'] as List?) ?? const [];
      for (final item in avail) {
        if (item is! Map) continue;
        final sid = item['id'].toString();
        final ext = (item['ext'] ?? '.mp3').toString();
        await _setStatus('Importing audio from PC (${dlAudio + 1}/${avail.length})…');
        try {
          final ar = await http
              .get(Uri.parse('$pcLanUrl/api/sync/songs/$sid/audio'), headers: headers)
              .timeout(const Duration(seconds: 60));
          if (ar.statusCode == 200 && ar.bodyBytes.isNotEmpty) {
            await repo.saveLocalAudioBytes(sid, ar.bodyBytes, ext: ext);
            dlAudio++;
          }
        } catch (_) {}
      }

      // 4) Upload phone-only local/Suno MP3s from Phone -> PC (skip YouTube offline copies since PC streams YT cleanly)
      var ulAudio = 0;
      final missingOnSrv = (data['missingAudioOnServer'] as List?) ?? const [];
      for (final rawId in missingOnSrv) {
        final sid = rawId.toString();
        final song = repo.getById(sid);
        if (song == null || song.isYouTube) continue;
        final file = repo.getAudioFile(song);
        if (file == null) continue;
        await _setStatus('Sending audio to PC (${ulAudio + 1}/${missingOnSrv.length})…');
        try {
          final req = http.MultipartRequest(
            'POST',
            Uri.parse('$pcLanUrl/api/sync/songs/$sid/audio'),
          )
            ..headers['X-LyricStage-Token'] = _pcSyncToken
            ..files.add(await http.MultipartFile.fromPath('audio', file.path));
          final sr = await req.send().timeout(const Duration(seconds: 60));
          if (sr.statusCode == 200) ulAudio++;
        } catch (_) {}
      }

      // 5) Download missing covers PC -> Phone
      final availCov = (data['availableCoversOnServer'] as List?) ?? const [];
      for (final item in availCov) {
        if (item is! Map) continue;
        final sid = item['id'].toString();
        final ext = (item['ext'] ?? '.jpg').toString();
        try {
          final cr = await http
              .get(Uri.parse('$pcLanUrl/api/sync/songs/$sid/cover'), headers: headers)
              .timeout(const Duration(seconds: 15));
          if (cr.statusCode == 200 && cr.bodyBytes.isNotEmpty) {
            await repo.saveLocalCoverBytes(sid, cr.bodyBytes, ext: ext);
          }
        } catch (_) {}
      }

      final msg =
          'PC LAN ✓  +${merged.added} ~${merged.updated} -${merged.deleted} · ↓$dlAudio ↑$ulAudio MP3';
      await _setStatus(msg, markTime: true);
      return msg;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Map<String, String> _ghHeaders(String token) => {
        'Authorization': 'Bearer $token',
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'LyricStage-Android/2.1.0',
        'X-GitHub-Api-Version': '2022-11-28',
      };

  /// Configure always-on Private GitHub Cloud Sync (auto-creates private repo if 404,
  /// HARD REFUSES any public repository!).
  Future<String> setupCloudSync({
    required String repoFullName,
    required String token,
    bool createIfMissing = true,
  }) async {
    final clean = repoFullName
        .trim()
        .replaceAll(RegExp(r'^https?://github\.com/', caseSensitive: false), '')
        .replaceAll(RegExp(r'\.git$', caseSensitive: false), '');
    final tok = token.trim().isNotEmpty ? token.trim() : _cloudToken;
    if (!RegExp(r'^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$').hasMatch(clean)) {
      throw Exception('Use "owner/repo" format (e.g. DALI951/lyricstage-sync).');
    }
    if (tok.isEmpty) throw Exception('Enter a GitHub PAT with "repo" scope.');

    busy = true;
    await _setStatus('Checking private GitHub repo…');
    try {
      final check = await http
          .get(Uri.parse('https://api.github.com/repos/$clean'),
              headers: _ghHeaders(tok))
          .timeout(const Duration(seconds: 15));

      String branch = 'main';
      String fullName = clean;
      if (check.statusCode == 200) {
        final j = jsonDecode(check.body) as Map<String, dynamic>;
        if (j['private'] != true) {
          throw Exception(
              'Refusing to sync to PUBLIC repo "$clean". Use a PRIVATE repository only.');
        }
        fullName = (j['full_name'] ?? clean).toString();
        branch = (j['default_branch'] ?? 'main').toString();
      } else if (check.statusCode == 404 && createIfMissing) {
        final nameOnly = clean.split('/').last;
        final cr = await http
            .post(
              Uri.parse('https://api.github.com/user/repos'),
              headers: {..._ghHeaders(tok), 'Content-Type': 'application/json'},
              body: jsonEncode({
                'name': nameOnly,
                'description':
                    'LyricStage private library sync vault (JSON only — no MP3s)',
                'private': true,
                'auto_init': true,
              }),
            )
            .timeout(const Duration(seconds: 20));
        if (cr.statusCode < 200 || cr.statusCode >= 300) {
          throw Exception('Could not create private repo (HTTP ${cr.statusCode}).');
        }
        final j = jsonDecode(cr.body) as Map<String, dynamic>;
        if (j['private'] != true) {
          throw Exception('Created repo was not private — aborting.');
        }
        fullName = (j['full_name'] ?? clean).toString();
        branch = (j['default_branch'] ?? 'main').toString();
      } else {
        throw Exception('GitHub returned HTTP ${check.statusCode}. Check token & repo.');
      }

      cloudRepo = fullName;
      cloudBranch = branch;
      cloudEnabled = true;
      _cloudToken = tok;
      await _secure.write(key: 'ls_cloud_token', value: tok);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ls_cloud_repo', cloudRepo);
      await prefs.setString('ls_cloud_branch', cloudBranch);
      await prefs.setBool('ls_cloud_enabled', true);
      await markOnboardingComplete();
      busy = false;
      return await syncWithGitHubCloud();
    } catch (e) {
      busy = false;
      await _setStatus('Cloud setup error: $e');
      rethrow;
    }
  }

  Future<({bool exists, String? sha, Map<String, dynamic>? data})>
      _readGhJson(String filePath) async {
    final res = await http
        .get(
          Uri.parse(
            'https://api.github.com/repos/$cloudRepo/contents/${Uri.encodeComponent(filePath)}?ref=${Uri.encodeComponent(cloudBranch)}',
          ),
          headers: _ghHeaders(_cloudToken),
        )
        .timeout(const Duration(seconds: 20));
    if (res.statusCode == 404) {
      return (exists: false, sha: null, data: null);
    }
    if (res.statusCode != 200) {
      throw Exception('GitHub read failed (HTTP ${res.statusCode}).');
    }
    final j = jsonDecode(res.body) as Map<String, dynamic>;
    String raw = '';
    if (j['content'] != null && j['content'].toString().isNotEmpty) {
      raw = utf8.decode(
          base64Decode(j['content'].toString().replaceAll(RegExp(r'\s+'), '')));
    } else if (j['git_url'] != null) {
      final br = await http
          .get(Uri.parse(j['git_url'].toString()),
              headers: _ghHeaders(_cloudToken))
          .timeout(const Duration(seconds: 25));
      if (br.statusCode == 200) {
        final bj = jsonDecode(br.body) as Map<String, dynamic>;
        raw = utf8.decode(base64Decode(
            (bj['content'] ?? '').toString().replaceAll(RegExp(r'\s+'), '')));
      }
    }
    return (
      exists: true,
      sha: j['sha']?.toString(),
      data: raw.isNotEmpty
          ? Map<String, dynamic>.from(jsonDecode(raw) as Map)
          : null,
    );
  }

  /// Bidirectional Cloud Sync with Private GitHub Repo (NO PC needed, ZERO MP3s in Git!).
  Future<String> syncWithGitHubCloud() async {
    if (!isCloudConfigured) throw Exception('Cloud Sync is not configured.');
    busy = true;
    await _setStatus('Syncing with private cloud…');
    try {
      // Safety verify repo is still PRIVATE
      final check = await http
          .get(Uri.parse('https://api.github.com/repos/$cloudRepo'),
              headers: _ghHeaders(_cloudToken))
          .timeout(const Duration(seconds: 12));
      if (check.statusCode != 200) {
        throw Exception('Could not reach private repo (HTTP ${check.statusCode}).');
      }
      final rj = jsonDecode(check.body) as Map<String, dynamic>;
      if (rj['private'] != true) {
        throw Exception('Blocked: "$cloudRepo" is NOT private!');
      }

      var merged = const MergeResult(changed: false, added: 0, updated: 0, deleted: 0);
      var pushed = false;

      for (var attempt = 0; attempt < 2; attempt++) {
        final remote = await _readGhJson(_syncFile);
        final remoteCore = remote.data != null
            ? jsonEncode({
                'songs': remote.data!['songs'] ?? [],
                'playlists': remote.data!['playlists'] ?? [],
                'deletedSongs': remote.data!['deletedSongs'] ?? {},
                'deletedPlaylists': remote.data!['deletedPlaylists'] ?? {},
              })
            : '';

        if (remote.exists && remote.data != null) {
          merged = await repo.mergeRemoteSnapshot(remote.data!);
        }

        final localSnap = repo.buildPortableSnapshot(
          deviceId: deviceId,
          deviceName: deviceName,
        );
        final localCore = jsonEncode({
          'songs': localSnap['songs'],
          'playlists': localSnap['playlists'],
          'deletedSongs': localSnap['deletedSongs'],
          'deletedPlaylists': localSnap['deletedPlaylists'],
        });

        if (!remote.exists || localCore != remoteCore) {
          final putBody = {
            'message':
                'sync($deviceName): ${(localSnap['songs'] as List).length} tracks',
            'content': base64Encode(utf8.encode(jsonEncode(localSnap))),
            'branch': cloudBranch,
            if (remote.sha != null) 'sha': remote.sha,
          };
          final putRes = await http
              .put(
                Uri.parse(
                    'https://api.github.com/repos/$cloudRepo/contents/$_syncFile'),
                headers: {
                  ..._ghHeaders(_cloudToken),
                  'Content-Type': 'application/json',
                },
                body: jsonEncode(putBody),
              )
              .timeout(const Duration(seconds: 25));
          if (putRes.statusCode == 409 && attempt == 0) continue;
          if (putRes.statusCode < 200 || putRes.statusCode >= 300) {
            throw Exception('Cloud write failed (HTTP ${putRes.statusCode}).');
          }
          pushed = true;
        }
        break;
      }

      // Background-hydrate Suno MP3s directly from Suno CDN (so they play offline!)
      unawaited(_hydrateSunoTracksInBackground());

      final msg =
          'Cloud ✓  +${merged.added} ~${merged.updated} -${merged.deleted}${pushed ? ' (pushed)' : ''}';
      await _setStatus(msg, markTime: true);
      return msg;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> _hydrateSunoTracksInBackground() async {
    for (final s in repo.songs) {
      if (s.source == 'suno' && !repo.hasLocalAudio(s)) {
        await MediaImporter.ensureSunoAudioCached(s, repo);
      }
    }
  }

  /// Decrypt AES-256-GCM encrypted Gemini key from `vault.enc.json` (no PC needed!)
  Future<void> unlockCloudKeyVault(String passphrase) async {
    if (!isCloudConfigured) throw Exception('Configure Private Cloud Sync first.');
    final file = await _readGhJson(_vaultFile);
    if (!file.exists || file.data == null) {
      throw Exception('No vault.enc.json found in $cloudRepo. Encrypt your key from PC Settings first.');
    }
    final clear = await CryptoVault.decryptEnvelope(file.data!, passphrase);
    final key = (clear['apiKey'] ?? '').toString().trim();
    if (key.isEmpty) throw Exception('Vault contained no API key.');
    await saveApiKey(key, model: clear['model']?.toString());
  }

  Future<void> pushCloudKeyVault(String passphrase) async {
    if (!isCloudConfigured) throw Exception('Configure Private Cloud Sync first.');
    if (_geminiApiKey.isEmpty) throw Exception('No Gemini API key saved on device.');
    final env = await CryptoVault.encryptEnvelope({
      'apiKey': _geminiApiKey,
      'model': geminiModel,
      'customLang': customLang,
      'exportedFrom': deviceName,
    }, passphrase);
    final existing = await _readGhJson(_vaultFile);
    final res = await http.put(
      Uri.parse('https://api.github.com/repos/$cloudRepo/contents/$_vaultFile'),
      headers: {..._ghHeaders(_cloudToken), 'Content-Type': 'application/json'},
      body: jsonEncode({
        'message': 'vault: update AES-256-GCM encrypted key envelope',
        'content': base64Encode(utf8.encode(jsonEncode(env))),
        'branch': cloudBranch,
        if (existing.sha != null) 'sha': existing.sha,
      }),
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('Could not save vault (HTTP ${res.statusCode}).');
    }
  }

  /// Tries direct PC LAN sync first (for MP3s & API key) if paired & reachable,
  /// then syncs Private GitHub Cloud so phone & cloud stay in lockstep anywhere!
  Future<String> syncAll({bool quiet = false}) async {
    if (busy) return statusMessage;
    final parts = <String>[];
    if (isPcPaired) {
      try {
        parts.add(await syncWithPcLan(shortTimeout: quiet));
      } catch (e) {
        if (!isCloudConfigured && !quiet) rethrow;
        // PC offline / away from home -> seamlessly fall through to Cloud Sync!
      }
    }
    if (isCloudConfigured) {
      try {
        parts.add(await syncWithGitHubCloud());
      } catch (e) {
        if (parts.isEmpty && !quiet) rethrow;
      }
    }
    if (parts.isEmpty) {
      return isPcPaired
          ? 'PC unreachable on Wi-Fi (enable Cloud Sync for away-from-PC sync)'
          : 'No sync channel configured';
    }
    final combined = parts.join(' · ');
    await _setStatus(combined, markTime: true);
    return combined;
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _periodic?.cancel();
    super.dispose();
  }
}
