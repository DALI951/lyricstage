import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import '../services/sync_manager.dart';
import '../services/updater_service.dart';

class SyncSettingsScreen extends StatefulWidget {
  final SyncManager sync;
  const SyncSettingsScreen({super.key, required this.sync});

  @override
  State<SyncSettingsScreen> createState() => _SyncSettingsScreenState();
}

class _SyncSettingsScreenState extends State<SyncSettingsScreen> {
  late final TextEditingController _lanUrlCtrl;
  final _codeCtrl = TextEditingController();
  late final TextEditingController _repoCtrl;
  final _ghTokenCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _geminiCtrl = TextEditingController();

  String? _banner;
  bool _bannerOk = true;
  AppUpdateInfo? _upd;
  bool _checkingUpd = false;

  @override
  void initState() {
    super.initState();
    _lanUrlCtrl = TextEditingController(
      text: widget.sync.pcLanUrl.isNotEmpty ? widget.sync.pcLanUrl : '192.168.1.',
    );
    _repoCtrl = TextEditingController(
      text: widget.sync.cloudRepo.isNotEmpty
          ? widget.sync.cloudRepo
          : 'DALI951/lyricstage-sync',
    );
  }

  @override
  void dispose() {
    _lanUrlCtrl.dispose();
    _codeCtrl.dispose();
    _repoCtrl.dispose();
    _ghTokenCtrl.dispose();
    _passCtrl.dispose();
    _geminiCtrl.dispose();
    super.dispose();
  }

  void _msg(String text, {bool ok = true}) {
    if (!mounted) return;
    setState(() {
      _banner = text;
      _bannerOk = ok;
    });
  }

  Widget _card({required Widget child}) => Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.05),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white.withValues(alpha: 0.12)),
        ),
        child: child,
      );

  @override
  Widget build(BuildContext context) {
    final s = widget.sync;
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final missingMp3Count = s.repo.songs
            .where((x) => !x.isYouTube && !s.repo.hasLocalAudio(x))
            .length;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 120),
          children: [
            _card(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.sync, color: Color(0xFFFF8CC6)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Sync Overview',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                        ),
                      ),
                      FilledButton.tonalIcon(
                        onPressed: s.busy
                            ? null
                            : () async {
                                try {
                                  final r = await s.syncAll();
                                  _msg(r);
                                } catch (e) {
                                  _msg(e.toString().replaceFirst('Exception: ', ''),
                                      ok: false);
                                }
                              },
                        icon: s.busy
                            ? const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.refresh, size: 16),
                        label: const Text('Sync All'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    s.statusMessage,
                    style: const TextStyle(fontSize: 12.5, color: Color(0xCCFFE0F0)),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${s.repo.songs.length} tracks on phone · ${s.repo.playlists.length} playlists'
                    '${missingMp3Count > 0 ? ' · $missingMp3Count waiting for audio cache/Wi-Fi' : ' · all audio ready'}',
                    style: const TextStyle(fontSize: 11.5, color: Color(0x88FFE0F0)),
                  ),
                ],
              ),
            ),

            if (_banner != null)
              Container(
                margin: const EdgeInsets.only(bottom: 14),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: _bannerOk
                      ? const Color(0x2810B981)
                      : const Color(0x28EF4444),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: _bannerOk
                        ? const Color(0x8834D399)
                        : const Color(0x88F87171),
                  ),
                ),
                child: Text(
                  _banner!,
                  style: TextStyle(
                    fontSize: 12.5,
                    color: _bannerOk
                        ? const Color(0xFFA7F3D0)
                        : const Color(0xFFFECACA),
                  ),
                ),
              ),

            // 1) PC Wi-Fi Direct Pairing & Bidirectional MP3 Sync
            _card(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.wifi, size: 18, color: Color(0xFFFF8CC6)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'PC Wi-Fi Sync (MP3s + API Key)',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                      if (s.isPcPaired)
                        const Chip(
                          label: Text('Paired', style: TextStyle(fontSize: 10.5)),
                          visualDensity: VisualDensity.compact,
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Transfers custom MP3s both ways (PC ↔ Phone) and syncs your Gemini API key & private cloud settings automatically.',
                    style: TextStyle(fontSize: 12, color: Color(0xAAFFE0F0)),
                  ),
                  const SizedBox(height: 10),
                  if (s.isPcPaired) ...[
                    Text(
                      'Connected PC: ${s.pcLanUrl}',
                      style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: s.busy
                                ? null
                                : () async {
                                    try {
                                      _msg(await s.syncWithPcLan());
                                    } catch (e) {
                                      _msg(
                                        e.toString().replaceFirst('Exception: ', ''),
                                        ok: false,
                                      );
                                    }
                                  },
                            icon: const Icon(Icons.swap_horiz, size: 17),
                            label: const Text('Sync PC ↔ Phone'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: s.busy ? null : s.unpairPc,
                          child: const Text('Unpair'),
                        ),
                      ],
                    ),
                  ] else ...[
                    TextField(
                      controller: _lanUrlCtrl,
                      decoration: const InputDecoration(
                        labelText: 'PC LAN URL',
                        hintText: 'http://192.168.1.50:4785',
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _codeCtrl,
                            maxLength: 6,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: '6-digit code',
                              counterText: '',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton.outlined(
                          tooltip: 'Paste pair link',
                          onPressed: () async {
                            final d = await Clipboard.getData('text/plain');
                            final p = SyncManager.parsePairLink(d?.text ?? '');
                            if (p != null) {
                              if (p.url.isNotEmpty) _lanUrlCtrl.text = p.url;
                              _codeCtrl.text = p.code;
                            }
                          },
                          icon: const Icon(Icons.content_paste),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    FilledButton(
                      onPressed: s.busy
                          ? null
                          : () async {
                              try {
                                _msg(await s.pairWithPc(
                                  rawUrl: _lanUrlCtrl.text,
                                  code: _codeCtrl.text,
                                ));
                                _codeCtrl.clear();
                              } catch (e) {
                                _msg(
                                  e.toString().replaceFirst('Exception: ', ''),
                                  ok: false,
                                );
                              }
                            },
                      child: const Text('Pair with PC & Pull API Key'),
                    ),
                  ],
                ],
              ),
            ),

            // 2) Always-On Private GitHub Cloud Sync (No PC needed, zero MP3s!)
            _card(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.cloud_done_outlined,
                          size: 18, color: Color(0xFFA78BFA)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Private GitHub Cloud (No PC Needed)',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                      if (s.isCloudConfigured)
                        const Chip(
                          label: Text('Auto 5m', style: TextStyle(fontSize: 10.5)),
                          visualDensity: VisualDensity.compact,
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Stores tiny JSON lyrics, metadata & playlists in a strictly PRIVATE repo (public repos blocked). Raw MP3s are NEVER uploaded to Git — Suno audio auto-downloads straight from Suno CDN.',
                    style: TextStyle(fontSize: 12, color: Color(0xAAFFE0F0)),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _repoCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Private Repo (owner/repo)',
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _ghTokenCtrl,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: s.hasCloudToken
                          ? 'GitHub PAT (${s.cloudTokenMasked})'
                          : 'GitHub PAT (repo scope)',
                      hintText: s.hasCloudToken
                          ? 'Leave blank to keep saved token'
                          : 'ghp_...',
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: FilledButton.tonal(
                          onPressed: s.busy
                              ? null
                              : () async {
                                  try {
                                    _msg(await s.setupCloudSync(
                                      repoFullName: _repoCtrl.text,
                                      token: _ghTokenCtrl.text,
                                    ));
                                    _ghTokenCtrl.clear();
                                  } catch (e) {
                                    _msg(
                                      e.toString().replaceFirst('Exception: ', ''),
                                      ok: false,
                                    );
                                  }
                                },
                          child: Text(s.isCloudConfigured
                              ? 'Save & Sync Cloud'
                              : 'Enable Private Cloud'),
                        ),
                      ),
                    ],
                  ),
                  if (s.isCloudConfigured) ...[
                    const Divider(height: 22),
                    TextField(
                      controller: _passCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Encrypted Key Vault Passphrase',
                        hintText: 'AES-256-GCM vault.enc.json',
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: s.busy
                                ? null
                                : () async {
                                    try {
                                      await s.unlockCloudKeyVault(_passCtrl.text.trim());
                                      _passCtrl.clear();
                                      _msg('Unlocked Gemini API key from private vault!');
                                    } catch (e) {
                                      _msg(
                                        e.toString().replaceFirst('Exception: ', ''),
                                        ok: false,
                                      );
                                    }
                                  },
                            icon: const Icon(Icons.lock_open, size: 15),
                            label: const Text('Unlock Key'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: s.busy || !s.hasApiKey
                                ? null
                                : () async {
                                    try {
                                      await s.pushCloudKeyVault(_passCtrl.text.trim());
                                      _passCtrl.clear();
                                      _msg('Encrypted Gemini key pushed to vault.enc.json!');
                                    } catch (e) {
                                      _msg(
                                        e.toString().replaceFirst('Exception: ', ''),
                                        ok: false,
                                      );
                                    }
                                  },
                            icon: const Icon(Icons.lock, size: 15),
                            label: const Text('Backup Key'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),

            // 3) Gemini API Key (synced from PC, stored in Android Keystore)
            _card(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.key, size: 18, color: Color(0xFF6EE7B7)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Gemini API Key (Android Keystore)',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                      if (s.hasApiKey)
                        Text(
                          s.apiKeyMasked,
                          style: const TextStyle(
                            fontSize: 11,
                            fontFamily: 'monospace',
                            color: Color(0xFF6EE7B7),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _geminiCtrl,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: s.hasApiKey
                          ? 'Replace API Key (synced from PC)'
                          : 'Paste Gemini API Key (or pair with PC)',
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      FilledButton.tonal(
                        onPressed: () async {
                          if (_geminiCtrl.text.trim().isEmpty) return;
                          await s.saveApiKey(_geminiCtrl.text.trim());
                          _geminiCtrl.clear();
                          _msg('Saved Gemini API key in encrypted Keystore.');
                        },
                        child: const Text('Save Key'),
                      ),
                      const SizedBox(width: 8),
                      if (s.hasApiKey)
                        TextButton(
                          onPressed: () async {
                            await s.saveApiKey('');
                            _msg('Cleared saved key.');
                          },
                          child: const Text('Clear'),
                        ),
                    ],
                  ),
                ],
              ),
            ),

            // 4) Self-Updater (GitHub Releases)
            _card(
              child: Row(
                children: [
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'LyricStage Android v${UpdaterService.currentVersion}',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                        Text(
                          'Auto-updated via GitHub Releases & DaliHub',
                          style: TextStyle(fontSize: 11.5, color: Color(0x99FFE0F0)),
                        ),
                      ],
                    ),
                  ),
                  if (_upd?.hasUpdate == true)
                    FilledButton(
                      onPressed: () {
                        final target =
                            _upd!.apkUrl.isNotEmpty ? _upd!.apkUrl : _upd!.releaseUrl;
                        launchUrl(Uri.parse(target),
                            mode: LaunchMode.externalApplication);
                      },
                      child: Text('Get ${_upd!.latestTag}'),
                    )
                  else
                    OutlinedButton(
                      onPressed: _checkingUpd
                          ? null
                          : () async {
                              setState(() => _checkingUpd = true);
                              try {
                                final info = await UpdaterService.checkLatest();
                                setState(() => _upd = info);
                                _msg(info.hasUpdate
                                    ? 'Update available: ${info.latestTag}!'
                                    : 'You are on the latest release (${info.latestTag}).');
                              } catch (e) {
                                _msg('Update check failed: $e', ok: false);
                              } finally {
                                if (mounted) setState(() => _checkingUpd = false);
                              }
                            },
                      child: Text(_checkingUpd ? 'Checking…' : 'Check Update'),
                    ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}
