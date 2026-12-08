# HANDOFF — LyricStage

_Updated 2026-12-08_

## State

- **Released: v2.4.1** (tag `v2.4.1`) — https://github.com/DALI951/lyricstage/releases/tag/v2.4.1
- `main` clean and level with `origin/main`; CI green on `v2.4.1` (Windows/desktop + Flutter analyze/test/APK).
- Installed PC app updated to 2.4.1 at `C:\Program Files\LyricStage\LyricStage.exe`.

## Done this session

1. Account/auth gate (Google OAuth, password + token login, account bundle) — `server/lib/auth-service.js`, `cloud/api.php`, `client/src/components/LoginGate.jsx`.
2. Electron desktop build (NSIS + portable) — `desktop/main.cjs`, `desktop/preload.cjs`, `package.json` `build` block.
3. Mobile playback fix: Next/Prev no longer ping-pong between two tracks. New `PlaybackQueue` snapshot; `recordPlay` no longer bumps `updatedAt`; repeat-one uses `forceRestart`; prev at queue start restarts; advances serialised.
4. `mobile/test/player_queue_test.dart` — 8 regression tests (pass in CI).
5. `build:desktop --publish never` so the CI job stops failing on missing `GH_TOKEN`.
6. Window title `v2.2` → `v2.4.1`.

## Next

- Install `lyricstage-android-v2.4.1.apk` on the phone and confirm Next walks the whole library.
- `AI_HANDOFF_PROMPT.md` still says v2.1.0 and describes the old WebView YouTube player — refresh or delete.
- Playlist "play all" does not call `PlayerController.setQueue` yet (queue falls back to library order). Wire it when playlists get attention.
- No Flutter SDK on this PC: mobile builds/tests only run in CI unless Flutter 3.47.5 is installed.

## Environment

- Node 22+ on PATH; `gh` authenticated as DALI951; Android SDK at `%LOCALAPPDATA%\Android\Sdk`; no Flutter SDK.
