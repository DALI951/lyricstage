# HANDOFF - LyricStage

_Updated 2026-12-13_

## State

- `v2.4.7` is tagged and released at `b6d0510` (installer fixes). Version on disk: **2.4.7** everywhere.
- Working tree has **uncommitted** work on top of v2.4.7 (not tagged): the phone media-session rewrite plus a review/fix pass on everything since `fadf19a`.
- `npm test`: 23/23 pass. `flutter analyze`: no issues. `flutter test`: 50/50 pass (2026-12-13).

## Done in the review pass (2026-12-13, uncommitted)

### Mobile
- **Build was broken:** the code had moved to `audio_service` (`media_session.dart`), but `pubspec.yaml` still listed `just_audio_background` (commit `29c9e28` put it back for CI). `pubspec.lock` disagreed with the yaml. Now `audio_service: ^0.18.19` is in the yaml, `just_audio_background` is gone, lock regenerated.
- **Interruptions were handled twice:** just_audio's built-in `handleInterruptions` ran alongside `PlayerController`'s. That meant double pause/resume, and just_audio's un-duck doubled the volume. The session player is now `AudioPlayer(handleInterruptions: false)`, so `PlayerController` owns focus handling by itself. Ducking is relative to the user's volume (it no longer compounds). Permanent focus loss (`unknown`) pauses and does NOT auto-resume. A manual play/pause clears any pending auto-resume.
- **Stall watchdog:** it used to fire a false "Recovering playback…" on every resume after a pause longer than 4 s. It ignores loading/buffering now. Recovery re-seeks (a bare `play()` does nothing while just_audio thinks it is playing). When it gives up it really pauses the engine (before, play needed two taps). The notice clears once playback recovers.
- **Notification state:** any `isPlaying` change now reaches the media session (via a `notifyListeners` override). Before, track end, errors and stalls left a stale "pause" button.
- `PlayerController.dispose` no longer disposes the session-owned player.
- Add tab: no double keyboard padding in embedded mode. The catch block now has a `mounted` guard. The vacuous "does not pop" test was renamed to say what it really checks.
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` was declared but never used. The Sync tab's background-playback card now has an "Allow playback with screen off" button (`permission_handler`).
- `UpdaterService` fallback version was 2.4.6. It is 2.4.7 now, and `tests/version-consistency.test.js` keeps it in sync.

### Desktop / server
- **Encoding damage from `fadf19a`** in `server/index.js`: em dashes and ellipses had become `?`, and regex escapes were lost (`/^SHA256SUMS.txt$/`, `/.exe$/`). Restored.
- **Updater picked the wrong asset for the runtime:** a source-layout (`node server/index.js`) install would launch the Setup exe. That installs a separate app with an empty `%APPDATA%` library. A portable exe user got a new exe in `%TEMP%` while their own file stayed old. New `detectWindowsRuntime()` (`installed` / `portable` / `source`) + `pickWindowsReleaseAsset(assets, runtime)`. The portable flow waits for the app to exit, copies the new exe over `PORTABLE_EXECUTABLE_FILE` and relaunches it. Tests are in `tests/v2.test.js`.
- **Installer (`desktop/installer.nsh`):**
  - Removed the uninstall step from `customInit`. It ran in `.onInit`, before the wizard, so cancelling the wizard left no app at all, and `$INSTDIR` was not yet the old location. electron-builder already uninstalls the old version inside the install section.
  - yt-dlp now goes to `%LOCALAPPDATA%\LyricStage\bin`. `$INSTDIR\bin` is wiped on every upgrade, so the installer used to re-ask and re-download each time.
  - PATH entries use exact matching, not substring. `$INSTDIR` itself is no longer added (only `bin` dirs); uninstall also cleans the legacy `$INSTDIR` entry. `nsExec` exit codes are popped (stack hygiene).
- `desktop/main.cjs` and `findYtDlpBinary()` also look in `%LOCALAPPDATA%\LyricStage\bin`. A missing yt-dlp is no longer cached, so installing it while the app runs works without a restart.
- `findFfmpegBinary()` no longer runs `python3` on Windows (Store stub, slow).
- `auth-service`: removed the dead `hasRealServerUrl`. `login_hint` is only sent when non-empty.
- `release.yml`: the legacy portable ZIP nested `client/dist/dist` (whole `client/` + `client/dist` copied again). Only `client/dist` is copied now.

## Not done / needs verification

- On-device check of the APK: notification Prev/Play/Next, lock screen, a call or voice note interrupting and then resuming, unplugging headphones, 20+ min of screen-off playback on Samsung.
- Installer smoke test on Windows: fresh install, install-over-v2.4.7 (library kept, yt-dlp not re-asked the second time), cancelling the wizard leaves the old app intact, portable self-update.
- Auth is optional, not removed: the server still has the auth/sync endpoints. Confirm with Dali that this is the intent.
- Personal literals still exist in `cloud/config.example.php`, `scripts/deploy-cloud.py` and test fixtures.

## Next

1. Commit this pass, bump to 2.4.8 (package.json, package-lock.json, mobile/pubspec.yaml `2.4.8+248`, client/index.html, extension manifest, cloud/api.php, updater_service fallback), tag `v2.4.8`.
2. Run the device and installer checks above.

## Environment

- Repo: `C:\Users\Dali\Projects\lyricstage` (main). Flutter at `C:\Users\Dali\Tools\flutter-sdk\flutter\bin\flutter.bat` (not on PATH).
