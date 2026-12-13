# RULES — LyricStage

Monorepo: React/Vite client + Node server (`server/`), PHP/MySQL cloud API (`cloud/`), Electron desktop (`desktop/`), Flutter Android app (`mobile/`), browser extension (`extension/`).

## Commands (exact)

- Install / test / build (repo root, PowerShell): `npm ci` → `npm test` → `npm run build`
- Desktop installer + portable: `npm run build:desktop` (output `dist-desktop/`, `--publish never`)
- Mobile (Flutter 3.47.5 SDK at `C:\Users\Dali\Tools\flutter-sdk\flutter\bin\flutter.bat` — NOT on PATH, call it by full path; CI uses the same version): `cd mobile` → `flutter pub get` → `flutter analyze --no-fatal-infos` → `flutter test` → `flutter build apk --release`
- Release = push tag `vX.Y.Z` → `.github/workflows/release.yml` runs both jobs and publishes the GitHub release (Setup exe, Portable exe, extension zip, APK, SHA256SUMS).

## Conventions

- Version lives in `package.json` (and `package-lock.json`), `mobile/pubspec.yaml` (`version: X.Y.Z+CODE`, code = 230/240/250…), `extension/manifest.json`, `cloud/api.php` (`LS_CLOUD_VERSION`), `client/index.html`, and `mobile/lib/services/updater_service.dart` (`defaultValue`). **Always bump the version across all of these together whenever making code changes, push `main`, AND create + push the `vX.Y.Z` tag so GitHub Releases publishes the new Windows EXEs, Browser Extension (ZIP + CRX), and Android APK.**
- Never hardcode a version in code. `server/index.js` reads `APP_VERSION` from `package.json`; the APK gets it from `--dart-define=APP_VERSION` (set in `release.yml` from `pubspec.yaml`). `tests/version-consistency.test.js` fails the build if package.json / pubspec / extension manifest / `LS_CLOUD_VERSION` / title drift apart.
- Library order is "most recently updated first" (`mobile/lib/services/library_repo.dart` `_sortSongs`); never derive playback order from it — use `PlaybackQueue` (`mobile/lib/services/playback_queue.dart`).
- Play statistics must never touch `updatedAt` or re-sort (`recordPlay`).
- Node is the only dependency-free tool here; use it for file edits (PowerShell 5.1 encodes UTF-8 with a BOM and mangles non-ASCII).

## Do nots

- Never commit `mobile/android/key.properties`, `mobile/android/app/*.jks`, `cloud/config.php`, `data/`, `dist/`, `dist-desktop/`.
- Never build APK/desktop with different version numbers (the updaters compare versions).
- Never force-push `main`; releases are tags on `main`.

## Decisions

- 2026-12-08 — auth gate (Google OAuth + password login) and Electron desktop build shipped in v2.4.0.
- 2026-12-08 — mobile Next/Prev bug root-caused to `recordPlay` bumping `updatedAt` (playing song jumped to index 0 → "next" was always index 1). Fixed with a queue snapshot; regression test `mobile/test/player_queue_test.dart`.
- 2026-12-08 — `build:desktop` passes `--publish never` (electron-builder otherwise demands `GH_TOKEN` on CI).
- 2026-12-10 — v2.4.1 shipped only to fix the stale "v2.2" window title.
- 2026-12-10 — lyric auto-scroll rewritten: `mobile/lib/widgets/lyric_auto_scroller.dart` centres the ACTIVE line with `Scrollable.ensureVisible(alignment: 0.42)`, with a two-step jump→centre fallback for rows the lazy list has not built. The old fixed `idx * 62 - 110` parked the sung line at the top edge. Regression test: `mobile/test/lyric_auto_scroller_test.dart`.
- 2026-12-10 — Add-Song import modes are `ChoiceChip`s in a `Wrap`, never a horizontally scrolling `SegmentedButton` (the "Paste lyrics" mode could slide out of view).
- 2026-12-10 — bottom tabs are **Library 0 · Stage 1 · Add 2 · Sync 3**. The Add tab renders `AddSongSheet(embedded: true)`; any `_tab` index change must update the `IndexedStack` children in the same order.
- 2026-12-10 — **do not use `just_audio_background`.** It builds its notification controls from the just_audio playlist, and this app plays a single `AudioSource.file` at a time, so Previous/Next never appeared. `mobile/lib/services/media_session.dart` (`LyricStageAudioHandler` on `audio_service`) owns the session, always publishes `[prev, play/pause, next]` and calls `PlayerController.playPrevious / togglePlay / playNext`. `androidStopForegroundOnPause: false` is deliberate: handing the service back on every pause lets Samsung freeze the app mid-song.
- 2026-12-10 — playback resilience lives in `PlayerController`: `interruptionEventStream` (pause + auto-resume), `becomingNoisyEventStream` (pause on unplug), `_guardStall()` (frozen position → re-`play()` up to 3×, then honest "stalled" notice). Do not remove these when refactoring the player.
- 2026-12-10 — phone karaoke parity: `mobile/lib/services/karaoke_schedule.dart` is a port of the PC `client/src/lib/karaoke.js` engine (`buildWordSchedule` / `getWordState`). Every cue now gets a word timeline by interpolating across the vocal window (weights = length + punctuation pause) unless the cue carries real Gemini `words`. `LyricCue` now keeps `vocalStartMs` / `vocalEndMs` / `beats` so word timing matches the PC instead of drifting into trailing silence. `mobile/lib/widgets/karaoke_line.dart` renders it (lit / mid-sweep / dim + glow).
- 2026-12-10 — word timelines are cached per (song, track, cue count) in `_HomeScreenState._schedules`; the lyric list rebuilds on every 55 ms clock tick, so per-tick tokenization is banned.
- 2026-12-10 — phone gained the PC "paste" import: `mobile/lib/services/lyric_parser.dart` (port of `server/lib/lyric-block-parser.js`) + `MediaImporter.importPastedLyrics` + a Lyrics tab in `AddSongSheet`, with `detectSongLink` auto-switching to the Suno/YouTube tab (PC `handleSmartChange` parity).
- 2026-12-13 — the media-session `AudioPlayer` is created with `handleInterruptions: false`; `PlayerController` is the ONLY interruption/duck/noisy handler. Never re-enable just_audio's built-in one (double pause/resume, un-duck doubled the volume).
- 2026-12-13 — Windows self-update picks the asset by runtime (`detectWindowsRuntime()`: installed → Setup exe, portable → portable exe replaced in place, source → legacy ZIP). Never launch the Setup exe from a source-layout install (separate app, empty library).
- 2026-12-13 — installer: never uninstall from `customInit` (runs before the wizard). yt-dlp lives in `%LOCALAPPDATA%\LyricStage\bin` (survives upgrades), not `$INSTDIR\bin`.
- 2026-12-13 — commit `fadf19a` was edited through PowerShell and lost em dashes (→ `?`) and regex backslashes. Edit with Node or the editor tools, never PowerShell `Set-Content`.
