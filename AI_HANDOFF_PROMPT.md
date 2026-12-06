# LyricStage — Full Project Exploration & Handoff Prompt

> Copy everything below the horizontal rule and paste it as the **first message** when opening `C:\Users\Dali\Projects\lyricstage` as an active project workspace with an AI assistant. (Contains zero API keys, tokens, or unrelated projects.)

---

You are taking over active development of **LyricStage** (`v2.1.0`), a mood-adaptive karaoke & music-player ecosystem built by `@DALI951` (`https://github.com/DALI951/lyricstage`).

Before making any code edits, **explore the repository** by reading the key files listed in Section 3 so you verify the exact current state directly from disk.

---

## 1. What LyricStage Is (4 Surfaces in One Monorepo)

1. **PC Web App + Local Node Server** (`server/` + `client/`)
   - Local Express 5 + Vite/React 19 desktop-class karaoke & lyric studio served at `http://127.0.0.1:4785` (or `0.0.0.0:4785` when launched via `Launch LyricStage (Phone LAN).bat` with `LYRICSTAGE_LAN=1`).
   - Imports **Suno AI** links (multi-CDN MP3 auto-download + one-shot Gemini word-level vocal sync), **YouTube** videos (native subtitles first, zero overlay forced on video, pure chrome-free non-interactive frame), and **local MP3/M4A/WAV/FLAC/OGG/WebM** or pasted lyric blocks.
   - Real-time Web Audio DSP **Audio Studio** (Mid/Side vocal remover, 5-band EQ + presets, reverb, pitch shift in semitones, A–B practice loop, local mic pitch tuner).
   - Dynamic mood-adaptive background canvas (`MoodStageCanvas`) blended with album cover colors (`color-extract.js`) + AI bespoke mood designer.
   - Multi-track lyrics: **Original**, **English** translation, **Phonetic ("Sounds Like")** English pronunciation for any language, custom target language (`ar`, `fr`, `es`, `ja`, etc.), and dual-line subtitles (all cached locally once generated).
   - Playlists, Up-Next queue, Shuffle, Repeat (`off`/`all`/`one`), `Ctrl+K` universal lyric search & jump-to-timestamp, HD lyric quote poster PNG exporter, AI song insights, `.LRC`/`.eLRC`/`.SRT`/`.VTT`/`.ASS` (`\kf` karaoke wipes) export, subtitle importer, Tap-to-Sync manual mode, floating Document Picture-in-Picture mini-lyrics, live SSE push stream (`/api/remote/stream`), and GitHub Releases updater.

2. **Chrome / Edge / Brave Browser Extension** (`extension/`)
   - Manifest V3, zero build step (`Load unpacked` → `extension/`).
   - Works on `youtube.com` (`/watch`, `/shorts`), `music.youtube.com`, and `suno.com` / `suno.ai` (`/song/...`, `/s/...`).
   - Injects a floating dark-cinema **"Send to LyricStage"** pill + toolbar popup.
   - Calls `POST /api/extension/send` on local PC (`http://127.0.0.1:4785` default, configurable).
   - On Suno, captures any active `<audio>` progressive stream URL (and validated audio blob if accessible inside the user's open session) so even unlisted tracks download, save MP3 locally, auto-run Gemini vocal sync, and stream live progress to the open PC tab over SSE!

3. **Native Android Music Player APK** (`mobile/` — Flutter 3.47.5, Dart 3, Kotlin `minSdk 24`)
   - Dark-cinema mood-adaptive music player matching the PC app's aesthetic and data schema field-for-field.
   - **True background screen-off playback** via `just_audio` + `just_audio_background` (`AudioServiceActivity`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, lock-screen & earbud media controls).
   - **YouTube audio download to public `Music/LyricStage/` folder** via `youtube_explode_dart` + native Kotlin Android `MediaStore` `MethodChannel` (`dev.dali951.lyricstage/media_store`). Downloaded YouTube tracks play via `just_audio_background` offline with the screen closed; un-downloaded YouTube tracks play via a pure chrome-free, non-interactive `WebViewWidget` (`YouTubeCleanSurface`).
   - **Opt-in Phone Music Scanner** (`ScanPhoneScreen`): **never** auto-imports random MP3s or voice notes on the phone. User clicks **Scan Phone**, filters by folder/search, selects exact tracks with checkboxes to import (optional one-shot Gemini AI sync), or marks unwanted tracks as **"Do not scan again"** (persistent ignore list + collapsible **Manage Ignored** restore sheet).
   - **On-device Add Song** (Suno URL auto-download + Gemini sync, YouTube URL native subtitles + optional `Music/LyricStage/` download, or single-file picker).
   - **First-Run Onboarding Wizard** (`OnboardingPairScreen`): syncs from PC over Wi-Fi on first launch (pulls Gemini API key, model, private cloud sync config, library JSON, and local MP3s in one step!), or connects directly to Private GitHub Cloud without a PC.
   - Built-in **GitHub Releases self-updater** (`UpdaterService`).

4. **Dual-Channel Bidirectional Sync Engine** (`server/lib/sync-service.js` + `mobile/lib/services/sync_manager.dart`)
   - **Channel A — Private GitHub Repo Cloud Sync (Always-On, No PC Needed):**
     - Syncs `lyricstage-sync.json` via GitHub Contents API (`GET`/`PUT` with `sha` 409 conflict retry, debounced 6s after every mutation + every 5 min periodic timer + startup sync).
     - **HARD INVARIANT:** Refuses to read/write any non-private repository (`repo.private !== true` throws `REPO_NOT_PRIVATE`). Auto-creates the repo as `private: true` if 404.
     - **ZERO MP3 / audio binaries ever committed to Git!** Only tiny JSON metadata, treated word-level cues, cached translation tracks, insights, playlists, and `deletedSongs`/`deletedPlaylists` tombstones (180-day TTL).
     - Suno tracks carry `remoteAudioUrl` and auto-download/cache MP3s directly from Suno CDN on whichever device opens/syncs them.
     - Optional **AES-256-GCM + PBKDF2-HMAC-SHA256 (120,000 iters)** encrypted key backup (`vault.enc.json`, format `ls-vault-v1` — byte-for-byte identical between Node `node:crypto` and Dart `package:cryptography`) so the Gemini API key can be restored away from PC with zero plaintext secrets in Git.
   - **Channel B — Direct PC ↔ Phone Wi-Fi LAN Sync (`/api/sync/*`):**
     - One-time **6-digit pairing code** (10-min TTL, localhost-only generation via `POST /api/sync/pair/start`, `lyricstage://pair?url=...&code=...` deep link) redeemed via `POST /api/sync/pair/redeem` for a permanent `lsync_...` device token (stored SHA-256 hashed in `data/sync-devices.json` on PC, and in Android Keystore via `flutter_secure_storage` on phone).
     - Transfers Gemini API key, model, cloud sync token/repo, merged JSON state, **AND missing local/Suno MP3s + cover images bidirectionally (PC → Phone AND Phone → PC)**.
   - **Deterministic LWW + Tombstone Merge Rules** (shared between PC `mergeSyncState` and Android `mergeRemoteSnapshot`):
     - Deduplicates songs by canonical `id` OR `(source, externalId)` so importing the same YouTube/Suno URL on both devices never creates duplicates.
     - Newer `updatedAt` wins metadata, `playCount` takes `max(local, remote)`, cached `tracks` maps merge without losing translations from the other device.
     - **Never downgrades treated cues** (`ai-word > manual/yt-karaoke > yt-cc > ai-line/yt-asr > ai-youtube > bpm > none`) when the other device only bumped `favorite` or `playCount`.
     - **Always preserves local disk `audioFile`/`coverFile` pointers** so cloud JSON never wipes cached local MP3s.

---

## 2. Hard User Preferences & Non-Negotiable Invariants

1. **YouTube videos are pure, chrome-free, and non-interactive:**
   - No native YouTube CC/captions (`cc_load_policy: 0`, `unloadModule('captions')`, `unloadModule('cc')`), no YouTube play/pause button, no title bar, no logo/watermark, no "More videos" pause shelf, no hover UI when gliding over the video, not clickable (`pointer-events: none` + `.yt-glass-shield` / `IgnorePointer` + vertical letterbox overscan + borderless cover veil while unstarted/paused/ended).
   - Importing YouTube defaults to `'stage'` (Karaoke side-panel) mode — **never** force subtitle overlay directly onto the video; `autoEnglish` and `autoPhonetic` default to `false` on YouTube import.
2. **YouTube lyrics detection is ALWAYS subtitle-first:**
   - Extract real native YouTube subtitles first (`manual` → `asr`, retrying formats `json3 → srv3 → srv2 → srv1 → vtt → srt → ttml` and all tracks).
   - Invoke Gemini multimodal audio scanning (`transcribeYouTubeAudio`, 105s clips with 6s overlap + dedupe) **ONLY** when a video genuinely has 0 subtitles (or `forceAi: true`).
   - Historical bug to never reintroduce: `server/lib/vendor/subtitle-parser.cjs` exports `parseJson3`, `parseXml`, `parseTimedText` (NOT `parseSubtitleResponse`). Regression-tested in `tests/v2.test.js`. Reference test track: `Daarui - Não Tenho Inimigos (Thorfinn)` (`6COk1VYyIlY`, 100 `pt-BR` manual cues, zero gaps > 12s, `1:26.2` = `"Larguei minha Alma"`).
3. **Single sound control surface:**
   - Playback/volume/mute/seek/speed live **exclusively** in the bottom `PlayerDock` (no duplicate Suno `<iframe>` mini-player, no interactive YouTube player controls).
4. **Continuous playback while browsing:**
   - `activeSong` (viewed on stage) is strictly separated from `playingSong` / `deckSong` (loaded in audio/YouTube deck).
   - Single-clicking another song in the library while one is playing views it **without stopping the playing song**. Playback stops **only** when the user explicitly pauses/stops it or explicitly starts another song (double-click, play icon, `"Play This Track"`, clicking a lyric line on the viewed song, or Queue).
   - Because Chromium reloads an `<iframe>` if reparented (even via React `createPortal`), `<YouTubePlayer />` (PC) and `YouTubeCleanSurface` (Android) MUST stay mounted in **one persistent top-level layer** aligned to the stage video slot's rect when visible and parked off-screen when browsing other songs.
5. **AI treatment runs once and caches locally** (never burn Gemini tokens re-syncing/re-translating already-cached songs unless user forces regeneration).
6. **Zero raw audio in Git & Zero secrets in Git:**
   - Never commit `data/` (`settings.json`, `library.json`, `sync-devices.json`, `media/`), API keys (`AIza...`, `AQ.A...`), GitHub PATs (`ghp_...`, `github_pat_...`), or Android `key.properties` / `*.jks`.
   - Always enforce `repo.private === true` in cloud sync.
7. **Phone audio scanner is strictly opt-in:** Never auto-scan/auto-add all MP3s on Android; always respect the persistent ignore list.
8. **Installed Windows portable copy:** When updating the user's PC build, mirror updated code (`server/`, `client/dist/`, `extension/`, `scripts/`, `package.json`, `package-lock.json`) into `C:\Users\Dali\Documents\lyricstage-windows-portable` while **strictly preserving its `data/` folder** (check for running `node.exe` processes first).

---

## 3. Repository File Map (Start Exploring Here)

Read/skim these files first to build an exact mental model:

- **Root & CI**
  - `package.json` — scripts (`dev`, `build`, `start`, `start:lan`, `test`), zero bloat prod deps (`express`, `multer`)
  - `.github/workflows/release.yml` — tag `v*` pipeline producing `lyricstage-windows-portable.zip`, `lyricstage-extension.zip`, signed `lyricstage-android.apk`, and `SHA256SUMS.txt`
  - `Launch LyricStage.bat` / `Launch LyricStage (Phone LAN).bat` / `scripts/launch.mjs`
- **PC Server (`server/`)**
  - `server/index.js` — Express routes, restricted CORS (localhost + extensions), SSE `/api/remote/stream`, `runSunoImportPipeline`, `POST /api/extension/send`, `POST /api/songs/:id/sync` (subtitle-first), `/api/sync/*` endpoints, automatic debounced cloud-sync middleware
  - `server/lib/config.js` — `DATA_DIR`, `GEMINI_MODELS`, `DEFAULT_SETTINGS` (incl. cloud sync fields), secret masking (`sanitizeSettingsForClient`)
  - `server/lib/library-store.js` — atomic JSON persistence, tombstones (`deletedSongs`/`deletedPlaylists`), `mergeSyncState`, playlists, full-library lyric search, backup/restore
  - `server/lib/sync-service.js` — AES-256-GCM vault (`ls-vault-v1`), 6-digit LAN pairing + SHA-256 hashed device tokens, portable JSON snapshot, Private GitHub Repo Contents API driver, background Suno media hydration
  - `server/lib/youtube-extractor.js` — `yt-dlp` caption inspector + `parseCaptionPayload` (`json3`/`vtt`/`srv3` XML) + format/track fallback
  - `server/lib/suno-extractor.js` — Next.js RSC flight parser + multi-CDN audio candidate downloader + `isValidRawAudioBuffer` magic-byte verifier
  - `server/lib/gemini-service.js` — Gemini vocal word-sync, chunked `transcribeYouTubeAudio` (105s clips), translations/phonetics, AI mood designer, song insights
  - `server/lib/subtitle-io.js`, `server/lib/lyric-block-parser.js`, `server/lib/word-aligner.js`, `server/lib/mood-engine.js`
- **PC Frontend (`client/src/`)**
  - `client/src/App.jsx` — `activeSong` vs `playingSong`, persistent `.yt-persist-frame` `ResizeObserver` + `rAF` rect sync, live SSE listener (`import_progress`, `library_changed`), 60fps clock loop, keyboard shortcuts
  - `client/src/components/YouTubePlayer.jsx` — pure chrome-free non-interactive YouTube IFrame wrapper with race-free `videoId` switching, `.yt-clean-veil`, `.yt-glass-shield`
  - `client/src/components/KaraokeStage.jsx` — stage & subtitle mode (portals subtitle pill into `.yt-persist-overlay` above video), no Suno iframe, `"Play This Track"` when browsing
  - `client/src/components/PlayerDock.jsx` — single global sound & transport deck (clickable track info with `Playing` badge to return when browsing)
  - `client/src/components/LibrarySidebar.jsx` — playlists, filters, single-click browse, double-click / hover `▶` play, EQ bars on `playingSongId`
  - `client/src/components/AddSongModal.jsx` — Suno, YouTube (`preferStageMode: true`, auto-en/phonetic default `false`), Paste/Local audio
  - `client/src/components/SettingsModal.jsx` — Gemini API key, 6-digit Phone Pairing UI, Private GitHub Cloud Sync setup, encrypted key vault, extension instructions, GitHub updater
  - `client/src/components/AudioStudioDrawer.jsx`, `QueuePanel.jsx`, `CommandPalette.jsx`, `PosterModal.jsx`, `InsightsModal.jsx`, `EditSongModal.jsx`, `MoodPopover.jsx`, `MoodStageCanvas.jsx`, `VisualizerCanvas.jsx`, `KaraokeLine.jsx`
  - `client/src/lib/api.js`, `audio-engine.js`, `karaoke.js`, `color-extract.js`
  - `client/src/styles.css` — dark-cinema theme + z-index stack (`.workspace-body: 10`, `.yt-persist-frame: 15`, `.yt-persist-overlay: 20`, `.library-sidebar: 25`, `.top-bar` & `.player-dock: 30`, `.studio-drawer: 65`, `.modal-backdrop: 80`, `.toast: 99`)
- **Browser Extension (`extension/`)**
  - `manifest.json`, `background.js`, `content.js`, `content.css`, `popup.html`, `popup.css`, `popup.js`, `icons/icon{16,48,128}.png`, `README.md`
- **Android APK (`mobile/`)**
  - `mobile/pubspec.yaml` — Flutter/Dart dependencies (`just_audio`, `just_audio_background`, `youtube_explode_dart`, `webview_flutter`, `flutter_secure_storage`, `permission_handler`, `cryptography`, `http`)
  - `mobile/android/app/src/main/AndroidManifest.xml` — foreground playback service, deep link `lyricstage://pair`, opt-in audio permissions
  - `mobile/android/app/src/main/kotlin/dev/dali951/lyricstage_mobile/MainActivity.kt` — `AudioServiceActivity` + `MethodChannel('dev.dali951.lyricstage/media_store')` (`scanAudioFiles`, `saveToMusicFolder`, `copyContentUriToFile`)
  - `mobile/android/app/build.gradle.kts` — optional `key.properties` release signing
  - `mobile/lib/main.dart` — `JustAudioBackground.init` + onboarding route
  - `mobile/lib/models/song.dart` — JSON schema compatible with PC server
  - `mobile/lib/services/library_repo.dart`, `sync_manager.dart`, `crypto_vault.dart`, `media_importer.dart`, `gemini_client.dart`, `player_controller.dart`, `phone_media_bridge.dart`, `updater_service.dart`
  - `mobile/lib/screens/home_screen.dart`, `onboarding_pair_screen.dart`, `add_song_sheet.dart`, `scan_phone_screen.dart`, `sync_settings_screen.dart`
  - `mobile/lib/widgets/youtube_clean_surface.dart`, `song_cover.dart`
- **Tests**
  - `tests/core.test.js`, `tests/v2.test.js` (Node `node:test`)
  - `mobile/test/sync_and_vault_test.dart` (Flutter unit tests)

---

## 4. Environment, Build & Test Commands (Windows PowerShell 5.1)

- Use `;` instead of `&&` in Windows PowerShell 5.1.
- **PC tests:** `npm test`
- **PC production build:** `npm run build`
- **PC dev server:** `npm run dev` (or LAN mode: `$env:LYRICSTAGE_LAN='1'; node server/index.js`)
- **Flutter SDK path:** `C:\Users\Dali\Tools\flutter-sdk\flutter\bin` (`ANDROID_HOME=C:\Users\Dali\Projects\Android\Sdk`)
- **Android analyze & tests:** `Set-Location mobile; flutter analyze --no-fatal-infos; flutter test`
- **Android release APK:** `Set-Location mobile; flutter build apk --release`
- **Secret scan before pushing:** Verify `git ls-files data/` is empty and no `ghp_`, `github_pat_`, `AIza`, `AQ.A`, `key.properties`, or `*.jks` are tracked.
- **Publish new release:** Bump version in `package.json`, `server/index.js` (`APP_VERSION`), `extension/manifest.json`, `mobile/pubspec.yaml`, and `mobile/lib/services/updater_service.dart`, commit, push `main`, tag `vX.Y.Z`, push tag → `.github/workflows/release.yml` publishes all assets automatically.

---

## 5. Known Tradeoffs & Good Next Enhancements

- **Suno protected/unlisted streams:** Public & unencoded Suno tracks auto-download straight from Suno CDN (`cdn1`/`cdn2`/media URLs). Strictly custom-encoded streams require either sending from an open authenticated tab via the browser extension or attaching the downloaded MP3 once (cached forever after).
- **Custom local MP3s away from PC:** Private GitHub sync intentionally stores **JSON only** (no MP3 binaries). Custom local MP3s sync bidirectionally when PC & phone share Wi-Fi. If off-LAN custom MP3 streaming is ever wanted later, add an optional pluggable S3/Cloudflare R2/Firebase Storage blob backend keeping GitHub for JSON metadata.
- **Android APK signing:** Release APKs in GitHub Actions are signed via repository secrets (`ANDROID_KEYSTORE_B64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) so updates install seamlessly in-place.
- **Ideas to propose when asked:** Android QR camera scanner for `lyricstage://pair`, real-time Android Audio Studio EQ, Android home-screen widget, LAN mDNS/UDP automatic PC IP discovery, batch YouTube playlist importer, in-app automatic APK installer, and PC tray launcher.

---

## 6. Your First Action Right Now

1. Explore the repo structure and inspect `git status`, `git log -n 5`, `package.json`, `server/index.js`, `server/lib/sync-service.js`, `client/src/App.jsx`, `extension/manifest.json`, and `mobile/lib/main.dart`.
2. Summarize in 5–8 concise bullets that you've verified the codebase & its invariants.
3. Ask me what feature, bugfix, or polish I want to tackle first!
