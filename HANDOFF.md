# HANDOFF - LyricStage

_Updated 2026-12-11_

## State

- Local working tree has **uncommitted** edits for the "optional auth / clean installer / dependency-aware setup" request (NOT released/tagged).
- Version on disk is still **2.4.6** (no version bump done in this pass).
- `npm test`: **23/23 pass** (2026-12-11, after auth-default fix).
- Not built: no new desktop installer/portable built in this pass (only code + installer hook added).

## Done this session (local, unpushed)

- **Auth is now optional & no personal defaults exposed in UI:**
  - `client/src/App.jsx` no longer auto-opens the login gate on fresh install; it probes auth status in background only.
  - `client/src/components/LoginGate.jsx` now presents sign-in as optional ("Continue without account" primary skip action) and removed hardcoded email/server placeholders (minod9349 / modali.powerpme.com).
  - `server/lib/config.js` removed personal defaults: `DEFAULT_OWNER_EMAIL=''`, `DEFAULT_CLOUD_DB_URL=''`, `cloudSyncRepo=''`.
  - `server/lib/auth-service.js` / `server/index.js` guard: auth endpoints return a clear "No cloud server configured / optional" error when no real server URL is set (no example.com fallback).
- **Settings cleaned of exposed personal email:** `client/src/components/SettingsModal.jsx` no longer pre-fills/shows minod9349; shows "No account connected" / neutral placeholder.
- **YouTube/ffmpeg robustness:** `server/lib/youtube-extractor.js` now resolves `yt-dlp` via `findYtDlpBinary()` (PATH + common Windows locations incl. `%APPDATA%\Python\Python314\Scripts\yt-dlp.exe`) and gives a clear install hint; also honors `YTDLP_PATH`. (ffmpeg-static remains bundled; desktop also exposes bundled ffmpeg shim.)
- **Installer (NSIS) rework for real setup behavior:** new `desktop/installer.nsh` + `package.json` build.nsis.include.
  - Detects existing install and uninstalls old version silently before install (keeps user data; data lives in `%APPDATA%\LyricStage`, not `$INSTDIR`).
  - Adds `$INSTDIR` and `$INSTDIR\bin` to USER PATH (and WinGet Links); removes only those entries on uninstall.
  - Copies bundled `ffmpeg-static` ffmpeg.exe to `$INSTDIR\bin` shim when present.
  - Attempts to download official `yt-dlp.exe` into `$INSTDIR\bin` ONLY if yt-dlp is not already present (does not touch/delete existing yt-dlp/ffmpeg installs). Non-fatal if offline.
  - Uninstall keeps `%APPDATA%\LyricStage` (library/settings/media) ? never deletes user data or unrelated tools.
- **Desktop runtime PATH help:** `desktop/main.cjs` prepends bundled/bin/common tool locations to PATH for the embedded server.
- **Tests adjusted:** `tests/auth.test.js` no longer expects a forced personal login_hint.

## Not done / needs verification (important)

- **No installer built/tested on this machine in this pass.** The NSIS hook is authored but not compile-verified by running electron-builder here. Must run `npm run build:desktop` and then test install-over-existing on a Windows machine.
- **"Install everything needed" is partially addressed:** ffmpeg is bundled (ffmpeg-static) + shimmed; yt-dlp auto-download is best-effort at install time and the app now finds common locations. True offline-all-deps would require bundling yt-dlp in the repo/release (license/size) ? not done.
- **Existing-install removal** relies on NSIS uninstall + taskkill; preserves %APPDATA%\LyricStage data by design, but this must be manually verified (install old -> install new -> confirm library intact).
- **Auth removal in UI is "optional" not "deleted":** server still has auth/sync endpoints (needed for users who DO use cloud sync). UI no longer forces it and no personal email is exposed. Confirm this matches Dali's intent ("remove auth / make it optional").
- **Personal literals still exist in cloud/ and some scripts/tests** (e.g. `cloud/config.example.php`, `scripts/deploy-cloud.py`, `tests/auth.test.js` fixtures) ? these are server-template/test fixtures, not shown in the desktop UI; decide if they should be scrubbed too.
- Mobile/Desktop version not bumped (still 2.4.6) and no tag/release created.

## Next

1. Confirm intent with Dali: "optional sign-in (skip button) + no exposed email" vs fully delete auth code paths.
2. Build installer: `npm run build` then `npm run build:desktop` (needs Windows + NSIS/electron-builder env) and smoke-test: fresh install, install-over-existing (library preserved), YouTube import (yt-dlp), ffmpeg present.
3. Bump versions (package.json / package-lock.json / mobile/pubspec.yaml / client/index.html / extension manifest / cloud/api.php) + tag when ready to release.
4. Consider bundling a pinned yt-dlp binary in releases for fully-offline setup.

## Environment

- Repo: `C:UsersDaliProjectslyricstage` (main). No Flutter on PATH in this shell; node/npm available.
- `npm test` last: 23 pass / 0 fail (2026-12-11).
