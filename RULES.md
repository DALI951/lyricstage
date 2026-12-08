# RULES — LyricStage

Monorepo: React/Vite client + Node server (`server/`), PHP/MySQL cloud API (`cloud/`), Electron desktop (`desktop/`), Flutter Android app (`mobile/`), browser extension (`extension/`).

## Commands (exact)

- Install / test / build (repo root, PowerShell): `npm ci` → `npm test` → `npm run build`
- Desktop installer + portable: `npm run build:desktop` (output `dist-desktop/`, `--publish never`)
- Mobile (needs a Flutter 3.47.5 SDK, not installed on this PC): `cd mobile` → `flutter pub get` → `flutter analyze --no-fatal-infos` → `flutter test` → `flutter build apk --release`
- Release = push tag `vX.Y.Z` → `.github/workflows/release.yml` runs both jobs and publishes the GitHub release (Setup exe, Portable exe, extension zip, APK, SHA256SUMS).

## Conventions

- Version lives in `package.json` (desktop/web), `mobile/pubspec.yaml` (`version: X.Y.Z+CODE`, code = 230/240/241…), and the window title in `client/index.html`. Bump all three together.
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
- 2026-12-08 — v2.4.1 shipped only to fix the stale "v2.2" window title.
