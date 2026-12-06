import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/sync_manager.dart';

/// First-use onboarding screen: pairs with PC over Wi-Fi (syncing Gemini API key,
/// cloud vault config, full library, and local MP3s immediately!), OR connects to
/// the private GitHub sync repo away from PC.
class OnboardingPairScreen extends StatefulWidget {
  final SyncManager sync;
  final VoidCallback onDone;

  const OnboardingPairScreen({
    super.key,
    required this.sync,
    required this.onDone,
  });

  @override
  State<OnboardingPairScreen> createState() => _OnboardingPairScreenState();
}

class _OnboardingPairScreenState extends State<OnboardingPairScreen> {
  int _tab = 0; // 0 = PC Wi-Fi (recommended), 1 = Private Cloud (no PC)
  final _urlCtrl = TextEditingController(text: '192.168.1.');
  final _codeCtrl = TextEditingController();
  final _repoCtrl = TextEditingController(text: 'DALI951/lyricstage-sync');
  final _tokenCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  bool _working = false;
  String? _error;
  String? _success;

  @override
  void dispose() {
    _urlCtrl.dispose();
    _codeCtrl.dispose();
    _repoCtrl.dispose();
    _tokenCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _pastePairLink() async {
    final data = await Clipboard.getData('text/plain');
    final txt = (data?.text ?? '').trim();
    if (txt.isEmpty) {
      setState(() => _error = 'Clipboard is empty.');
      return;
    }
    final parsed = SyncManager.parsePairLink(txt);
    if (parsed != null) {
      if (parsed.url.isNotEmpty) _urlCtrl.text = parsed.url;
      _codeCtrl.text = parsed.code;
      setState(() {
        _error = null;
        _success = 'Pairing link pasted — tap Pair & Sync Now!';
      });
    } else if (RegExp(r'^\d{6}$').hasMatch(txt)) {
      _codeCtrl.text = txt;
      setState(() => _error = null);
    } else {
      _urlCtrl.text = txt;
      setState(() => _error = null);
    }
  }

  Future<void> _doPairPc() async {
    setState(() {
      _working = true;
      _error = null;
      _success = null;
    });
    try {
      final msg = await widget.sync.pairWithPc(
        rawUrl: _urlCtrl.text,
        code: _codeCtrl.text,
      );
      setState(() => _success = msg);
      await Future.delayed(const Duration(milliseconds: 500));
      if (mounted) widget.onDone();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _doCloudSetup() async {
    setState(() {
      _working = true;
      _error = null;
      _success = null;
    });
    try {
      final msg = await widget.sync.setupCloudSync(
        repoFullName: _repoCtrl.text,
        token: _tokenCtrl.text,
      );
      if (_passCtrl.text.trim().isNotEmpty) {
        try {
          await widget.sync.unlockCloudKeyVault(_passCtrl.text.trim());
        } catch (_) {}
      }
      setState(() => _success = msg);
      await Future.delayed(const Duration(milliseconds: 500));
      if (mounted) widget.onDone();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: RadialGradient(
            center: Alignment(-0.5, -0.7),
            radius: 1.3,
            colors: [Color(0xFF3A1242), Color(0xFF120814)],
          ),
        ),
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 16),
                Row(
                  children: [
                    Container(
                      width: 48,
                      height: 48,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        gradient: const LinearGradient(
                          colors: [Color(0xFFFF5EA8), Color(0xFF8B5CF6)],
                        ),
                      ),
                      alignment: Alignment.center,
                      child: const Icon(Icons.graphic_eq, color: Colors.white, size: 28),
                    ),
                    const SizedBox(width: 14),
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'LyricStage',
                            style: TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w900,
                              letterSpacing: -0.5,
                            ),
                          ),
                          Text(
                            'First-time setup · Sync from PC',
                            style: TextStyle(color: Color(0xCCFFE0F0), fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 22),
                const Text(
                  'Pair with your PC once to pull your Gemini API key, cloud vault, synced karaoke songs, and local MP3s automatically.',
                  style: TextStyle(color: Color(0xB8FFE0F0), height: 1.45),
                ),
                const SizedBox(height: 18),
                SegmentedButton<int>(
                  segments: const [
                    ButtonSegment(
                      value: 0,
                      icon: Icon(Icons.wifi),
                      label: Text('Sync from PC'),
                    ),
                    ButtonSegment(
                      value: 1,
                      icon: Icon(Icons.cloud_outlined),
                      label: Text('Cloud Only'),
                    ),
                  ],
                  selected: {_tab},
                  onSelectionChanged: (s) => setState(() {
                    _tab = s.first;
                    _error = null;
                  }),
                ),
                const SizedBox(height: 20),
                if (_tab == 0) ...[
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.05),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: const Color(0x33FFB6D9),
                      ),
                    ),
                    child: const Text(
                      'On PC:\n1. Run "Launch LyricStage (Phone LAN).bat"\n2. Open Settings → click "Start Phone Pairing"\n3. Enter the LAN IP & 6-digit code below (or paste the pair link).',
                      style: TextStyle(fontSize: 12.5, height: 1.5, color: Color(0xD8FFF4FA)),
                    ),
                  ),
                  const SizedBox(height: 14),
                  OutlinedButton.icon(
                    onPressed: _working ? null : _pastePairLink,
                    icon: const Icon(Icons.content_paste, size: 17),
                    label: const Text('Paste Pair Link from Clipboard'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _urlCtrl,
                    decoration: const InputDecoration(
                      labelText: 'PC LAN Address',
                      hintText: 'http://192.168.1.50:4785',
                      prefixIcon: Icon(Icons.computer),
                    ),
                    keyboardType: TextInputType.url,
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _codeCtrl,
                    decoration: const InputDecoration(
                      labelText: '6-Digit Pairing Code',
                      hintText: '123456',
                      prefixIcon: Icon(Icons.pin),
                    ),
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 6,
                    ),
                  ),
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: _working ? null : _doPairPc,
                    icon: _working
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.sync),
                    label: Text(_working ? 'Pairing & Importing…' : 'Pair & Sync Everything from PC'),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 15),
                    ),
                  ),
                ] else ...[
                  TextField(
                    controller: _repoCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Private GitHub Sync Repo (owner/repo)',
                      hintText: 'DALI951/lyricstage-sync',
                      prefixIcon: Icon(Icons.lock_outline),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _tokenCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'GitHub PAT (repo scope)',
                      prefixIcon: Icon(Icons.key),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _passCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Encrypted API Key Passphrase (optional)',
                      hintText: 'Unlocks vault.enc.json if backed up from PC',
                      prefixIcon: Icon(Icons.enhanced_encryption),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: _working ? null : _doCloudSetup,
                    icon: _working
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.cloud_download),
                    label: Text(_working ? 'Syncing Private Cloud…' : 'Connect Private GitHub Cloud'),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 15),
                    ),
                  ),
                ],
                if (_error != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0x33EF4444),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0x88F87171)),
                    ),
                    child: Text(_error!, style: const TextStyle(color: Color(0xFFFECACA))),
                  ),
                ],
                if (_success != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0x3310B981),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0x8834D399)),
                    ),
                    child: Text(_success!, style: const TextStyle(color: Color(0xFFA7F3D0))),
                  ),
                ],
                const SizedBox(height: 18),
                TextButton(
                  onPressed: _working
                      ? null
                      : () async {
                          await widget.sync.markOnboardingComplete();
                          if (mounted) widget.onDone();
                        },
                  child: const Text('Skip for now (Start Offline · pair later in Sync tab)'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
