import 'dart:async';
import 'package:flutter/material.dart';
import 'package:just_audio_background/just_audio_background.dart';
import 'screens/home_screen.dart';
import 'screens/onboarding_pair_screen.dart';
import 'services/library_repo.dart';
import 'services/phone_media_bridge.dart';
import 'services/player_controller.dart';
import 'services/sync_manager.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await JustAudioBackground.init(
    androidNotificationChannelId: 'dev.dali951.lyricstage.audio',
    androidNotificationChannelName: 'LyricStage Background Playback',
    androidNotificationOngoing: true,
    androidStopForegroundOnPause: true,
  );
  runApp(const LyricStageApp());
}

class LyricStageApp extends StatefulWidget {
  const LyricStageApp({super.key});

  @override
  State<LyricStageApp> createState() => _LyricStageAppState();
}

class _LyricStageAppState extends State<LyricStageApp>
    with WidgetsBindingObserver {
  final LibraryRepository _repo = LibraryRepository();
  late final SyncManager _sync = SyncManager(_repo);
  late final PlayerController _player = PlayerController(_repo, sync: _sync);
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _boot();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      unawaited(_sync.flushPendingSync());
    }
  }

  Future<void> _boot() async {
    await _repo.init();
    await _sync.init();
    await PhoneMediaBridge.requestNotificationPermissionIfNeeded();
    if (mounted) setState(() => _ready = true);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _player.dispose();
    _sync.dispose();
    _repo.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: ColorScheme.fromSeed(
        seedColor: const Color(0xFFFF6EB4),
        brightness: Brightness.dark,
        surface: const Color(0xFF120814),
      ),
      scaffoldBackgroundColor: const Color(0xFF120814),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white.withValues(alpha: 0.06),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.16)),
        ),
      ),
    );

    return MaterialApp(
      title: 'LyricStage',
      debugShowCheckedModeBanner: false,
      theme: theme,
      home: !_ready
          ? const Scaffold(
              body: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(),
                    SizedBox(height: 14),
                    Text('Warming up LyricStage…'),
                  ],
                ),
              ),
            )
          : !_sync.onboardingDone
              ? OnboardingPairScreen(
                  sync: _sync,
                  onDone: () => setState(() {}),
                )
              : HomeScreen(
                  repo: _repo,
                  sync: _sync,
                  player: _player,
                ),
    );
  }
}
