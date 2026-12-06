# LyricStage YT Audio-Only, Sync Queue & Pairing Implementation Plan

**Goal:** Convert YouTube tracks on PC & Android to audio-only + cover photo downloads, fix Android audio/Suno feedback & blocking `play()`, permanently cache translations with non-dropping instant GitHub sync, and make PC ↔ Phone pairing work reliably on Wi-Fi and over cloud setup codes.

**Tech Stack:** Node.js (Express 5, `yt-dlp`, `dgram`, `node:crypto`), React 19 + Vite, Flutter 3 / Dart 3 (`just_audio`, `just_audio_background`, `youtube_explode_dart`, `cryptography`), Windows PowerShell / `.bat`.

**Spec:** `docs/superpowers/specs/2026-12-06-yt-audio-sync-pairing-design.md`

## Tasks
- [ ] **Task 1 — PC YouTube audio-only & cover pipeline** (`server/lib/youtube-extractor.js`, `server/index.js`, `server/lib/sync-service.js`)
  - Add `downloadYouTubeAudio(videoId, mediaDir, { preferMp3 })` using `yt-dlp` (MP3 if `ffmpeg` found via `FFMPEG_PATH`/`PATH`, else best `m4a`/`webm`).
  - Auto-download audio + cover thumbnail during `/api/songs/import/youtube` and `/api/extension/send`, and add `POST /api/songs/:id/download-audio` (and `POST /api/songs/hydrate-media`) for existing YouTube tracks.
  - Preserve subtitle-first caption extraction (`manual -> asr`, Gemini fallback only when 0 native captions).
  - Update `hydrateMissingRemoteMedia()` to download Suno cover images even when CDN audio returns `403`, and hydrate missing YouTube thumbnails + audio cleanly.
  - Mark any Suno or YouTube song with a local `audioFile` as eligible for LAN transfer (never pushed to Git).
- [ ] **Task 2 — Translation caching & non-dropping immediate GitHub sync** (`server/index.js`, `server/lib/sync-service.js`, `server/lib/library-store.js`)
  - Add `isTrackCached(cues, trackMap)` helper: caches once generated (counts meaningful lines / non-empty entries, avoids regenerating when Gemini skips `♪`/symbol lines; backfills un-translated lines with original text on save or marks complete).
  - Add `_pendingResync` queue to `syncWithGitHubCloud` / `scheduleAutoCloudSync` (`1500ms` default debounce, `300ms` immediate for AI transform/sync/insights/mood/import/delete), plus graceful flush on `SIGINT`/`SIGTERM`.
- [ ] **Task 3 — PC LAN listening, Wi-Fi IP ranking, UDP discovery, Firewall script & Encrypted Cloud Setup Code** (`server/index.js`, `server/lib/sync-service.js`, `Allow Windows Firewall (LAN Sync).bat`)
  - Bind `0.0.0.0:4785` by default (opt-out `LYRICSTAGE_LAN=0`), keeping `requireLocalOnly` on admin/settings write routes and `requireSyncAuth` on sync routes.
  - Rank network interfaces (Wi-Fi/private LAN first, ignore virtual/APIPA/WSL bridges), include labeled `lanInterfaces`, include `urls` in `lyricstage://pair`, add UDP discovery responder on port `4786`.
  - Add `createEncryptedSetupCode(pin)` / `POST /api/sync/setup-code` (`ls-setup-v1:` + base64url of `ls-vault-v1` envelope containing repo, branch, cloud token, Gemini key, model, customLang, and candidate LAN URLs).
  - Add `Allow Windows Firewall (LAN Sync).bat` (requests UAC to allow TCP `4785` + UDP `4786` inbound for Private & Public profiles).
- [ ] **Task 4 — PC Client UI & audio-only YouTube stage** (`client/src/App.jsx`, `client/src/components/KaraokeStage.jsx`, `client/src/components/YouTubePlayer.jsx`, `client/src/components/SettingsModal.jsx`, `client/src/components/AddSongModal.jsx`, `client/src/lib/api.js`)
  - Play YouTube tracks via `<audio>` + Web Audio Studio DSP + cover artwork (never embed video when audio-only mode / local audio exists; show one-click **Download Audio** if missing).
  - Fix stale `cancelled` closure & sticky rejected `ytApiPromise` in `YouTubePlayer.jsx`.
  - Show cached indicators on English / Phonetic / custom language buttons and match `isTrackCached` logic so cached tracks never regenerate unless user clicks Regenerate.
  - Upgrade PC Settings pairing box: show all labeled LAN IPs, Wi-Fi status, inline pure-JS SVG QR code for `lyricstage://pair`, firewall hint, and **Encrypted Cloud Setup Code** generator with 6-digit PIN.
- [ ] **Task 5 — Android audio engine, YouTube audio-only downloader, Suno attach & sync queue** (`mobile/pubspec.yaml`, `mobile/lib/services/media_importer.dart`, `mobile/lib/services/player_controller.dart`, `mobile/lib/services/sync_manager.dart`, `mobile/lib/services/library_repo.dart`)
  - Upgrade `youtube_explode_dart` to `^3.1.0` and add multi-client fallback (incl. Innertube direct audio stream probe + timeout) saving `.m4a` + cover thumbnail to app storage & `Music/LyricStage/`.
  - Auto-download YouTube audio + cover by default on import and remove embedded video WebView from stage (render cover photo + lyrics; play via `just_audio_background`).
  - Fix `PlayerController`: stop blocking on `await _audio.play()`, attach `playbackEventStream` error listener, fix silent fake-play when audio file is missing (report clear status notice + `needsAudioAction` so user sees **Attach MP3** / **Download Audio** / **Sync from PC** buttons), add explicit `attachAudioToSong` in `MediaImporter`.
  - Fix LAN sync MIME mapping for `.m4a`/`.webm`/`.wav`/`.flac`/`.ogg`, enable bidirectional YouTube audio sync over LAN, always hydrate Suno cover photos.
  - Add queued `_pendingResync` (~1.5s debounce, immediate after AI transforms, flush on `AppLifecycleState.paused`).
- [ ] **Task 6 — Android pairing, UDP auto-discovery, Cloud Setup Code & UI polish** (`mobile/lib/services/sync_manager.dart`, `mobile/lib/screens/onboarding_pair_screen.dart`, `mobile/lib/screens/sync_settings_screen.dart`, `mobile/lib/screens/home_screen.dart`, `mobile/lib/screens/add_song_sheet.dart`)
  - Parse multi-URL `lyricstage://pair?url=...&urls=...&code=...` and try all candidate PC IPs automatically.
  - Add UDP discovery scan (`Find PC on Wi-Fi`) over port `4786`.
  - Add `applyEncryptedSetupCode(code, pin)` to configure Cloud Sync + Gemini key in 1 paste even behind strict firewalls.
  - Update `home_screen.dart`: audio-only cover photo card for YouTube songs, **Download Audio** chip when YT audio missing, **Attach MP3** chip for Suno/local songs missing MP3, cached track checkmarks, relaxed `isTrackCached` check, and `WidgetsBindingObserver` sync flush on pause.
- [ ] **Task 7 — Unit tests, builds, live hydration & verification**
  - Add Node unit tests (`tests/v2.test.js`) and Flutter unit tests (`mobile/test/sync_and_vault_test.dart`) for track caching, sync resync queue, multi-URL pair links, LAN interface ranking, and encrypted setup codes.
  - Run `npm test`, `npm run build`, `flutter analyze --no-fatal-infos`, `flutter test`, and `flutter build apk --release`.
  - Restart background dev server (`npm run dev` with LAN enabled), verify live YouTube audio-only hydration for existing tracks, and run secret scan (`git ls-files data/`).
