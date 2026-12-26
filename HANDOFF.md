# HANDOFF - LyricStage

_Updated 2026-12-26_

## State

- Version bumped to `2.6.8` (`2.6.8+268` on Android) across all surfaces and tagged `v2.6.8` for GitHub Releases.
- **v2.6.8 Highlights (Android Karaoke Stage Overhaul, Middle-Screen Lyric Centering & PC/Mobile Queue Stability):**
  - **Bulletproof Middle-Screen Lyric Centering & Redesigned Mobile Stage (`mobile/lib/widgets/lyric_auto_scroller.dart`, `mobile/lib/widgets/karaoke_line.dart`, `mobile/lib/screens/home_screen.dart`, `mobile/lib/models/song.dart`):** Rewrote `LyricAutoScroller` to use exact `RenderAbstractViewport.getOffsetToReveal` optical centering (`alignment: 0.46`) with iterative variable-height off-screen convergence and manual finger-scroll lock + floating **"Sync to live line"** button; added real half-viewport (`44%`) top/bottom padding so even line 1 and the last line sit dead-center; reclaimed ~155dp of vertical screen height by giving Stage a dedicated sleek header + Stage Tools sheet, removing the cluttered chip ribbon and left timestamp column; added centered RTL-aware karaoke typography with spotlight highlight, depth opacity hierarchy, top/bottom soft edge fade (`ShaderMask`), inline section pills, vocal countdown dots, and true fullscreen Cinema mode with minimal floating controls; ported PC's 65ms lookahead + 420ms breath-gap bridge to `findActiveCueIndex`; decoupled 50fps playback clock updates onto `ValueNotifier`s (`positionNotifier` / `deckNowMsNotifier`) so the full app no longer rebuilds 50×/sec.
  - **Fixed Random Queue Reset & Song Order Scrambling (PC + Server + Android):**
    - Added `{ touchUpdatedAt: false }` to `server/lib/library-store.js` `updateSong` and wired it across all background housekeeping writes (`onLoadedMetadata` `durationSec` updates, local media/cover caching in `cloud-media-sync.js`, `sync-service.js`, and `server/index.js`) so playing or syncing audio never teleports tracks to index 0 or scrambles library order.
    - Built a pure, persisted snapshot `PlaybackQueue` for PC (`client/src/lib/playback-queue.js`) matching and upgrading Android's `PlaybackQueue`: snapshots the user's exact visible sorted/filtered list or playlist on Play, never resets or reorders when `songs` refreshes or while browsing other playlists, makes Shuffle pin the active track and walk every song once (with real Up Next order + Previous history + exact unshuffle restore), and persists queue + shuffle/repeat modes in `localStorage` / `SharedPreferences`.
    - Switched default Library sort on both PC and Android to stable **Date Added** (`createdAt DESC`, persisted across restarts) instead of volatile `updatedAt DESC`, guarded `ProcessingState.completed` against double-advance races, and fixed Mobile `ReorderableListView` keys in the Up Next sheet.
- **v2.6.7:** Toggleable Low-End PC Mode, vocal-gap skip recovery, smoother lyric follow, and bulletproof translation/detection fallbacks.
- **v2.6.3 Highlights (Adaptive Karaoke Lyric Speed & Dynamic Tempo Overhaul — PC & Android):**
  - **Song-Adaptive Syllable Timing & Breath Pauses (`client/src/lib/karaoke.js`, `mobile/lib/services/karaoke_schedule.dart`):** Replaced flat character-length scheduling with multi-script syllable counting (English/European/Arabic/Cyrillic/CJK), automatic per-song tempo estimation (`computeSongPace` distinguishing fast raps from slow ballads while ignoring `[Music]` tags), genuine breath pauses AFTER commas/periods/line breaks, overlap clamping (`nextCueStartMs`) so rolling captions never crawl at 40% speed, YouTube char-aligned beat lookup (eliminating 200–500ms short-word skew), YouTube ASR last-word tail-stretch capping, burst-collapsed 100ms STT line rejection, and clipped 100ms word-stub duration repair.
  - **Real-Time Offline Audio Vocal-Cadence Tracking (`client/src/lib/audio-cadence.js`, `server/lib/vocal-cadence.js`, `POST /api/songs/:id/audio-cadence`):** Analyzes each song's actual stereo vocal prominence (`Mid - 0.52 * Side` through a 320–3200 Hz bandpass + 20ms RMS & onset flux) with zero API cost to trim silent/instrumental heads & tails and speed up / slow down line-only captions as the singer accelerates, holds notes, or pauses.
  - **Fixed AI Word-Sync, YouTube Parser & Smooth 60 FPS Clocks (`server/lib/word-aligner.js`, `server/lib/gemini-service.js`, `server/lib/vendor/subtitle-parser.cjs`, `server/lib/youtube-extractor.js`, `mobile/lib/services/media_importer.dart`, `mobile/lib/services/gemini_client.dart`, `client/src/App.jsx`, `client/src/components/PlayerDock.jsx`, `mobile/lib/services/player_controller.dart`):** Fixed `"AI Word-Sync to Audio"` so YouTube songs with audio actually run Gemini word-level sync (with a separate `"Re-fetch YouTube Captions"` option), added soft time-window DP guidance (`trustGuideWindows`) so repeated choruses never jump, rejected collapsed 100ms STT output automatically with mid-line tempo anchors (`m`/`midMs`) + audio-cadence refinement, clamped overlapping rolling YouTube captions and capped ASR tails across PC & Android, and added sub-frame smooth clock interpolation on both desktop (60fps) and Android (~50fps).
- **v2.6.2 Highlights (10-Step Audit, Reliability, Background Playback & Resumable Auto-Updater):**
  - **Cleaned Up Redundant UI & Fixed Real Bugs:** Removed redundant `Download MP3` / `Save to Music` buttons from main Karaoke Stage (songs auto-download & mirror to `Music/LyricStage`; manual `.MP3` export moved cleanly into `Sync → Export Subtitles & Media` on PC and long-press song menu on Mobile), removed duplicate `Scan Phone` & `Fetch Synced Lyrics` chips on Mobile, fixed multi-chorus highlight bug, fixed dead `isYouTube` prompts, fixed `POST /api/library/batch-fetch-lyrics` HTTP 500 crash (`broadcastSse` / `scheduleAutoCloudSync` / `filePath`), fixed Browser Extension Now-Playing hidden bug (`/api/remote/state` `ok: true`), fixed TV Cast SSE `'library_changed'` event name, fixed duplicate `mediaSession` & global hotkey hijacking, fixed playlist-aware track-end & queue fill, fixed Record Studio take counter collisions, Video Export duplicate track guard, and Mobile edited-lyrics stale translation invalidation.
  - **True Background Playback (Survives Swiping App Out of Recents & PC Close-to-Tray):** Overrode `shouldDestroyEngineWithHost() = false` in Android `MainActivity`, set `android:stopWithTask="false"` on `AudioService`, and handled `onTaskRemoved()` / `onNotificationDeleted()` in `media_session.dart` so Android keeps music playing even after swiping LyricStage out of Recents. Desktop Electron now closes to System Tray instead of killing playback.
  - **Automatic Resumable Background Updater + Out-of-App "Install Update" Notifications (Android & PC):** Added native Android `UpdateDownloadService` (`foregroundServiceType="dataSync"`, `stopWithTask="false"`) + `UpdateInstallReceiver` and Node `server/lib/update-downloader.js` using HTTP `Range: bytes=<offset>-` (206 Partial Content) with persistent `.part` files and automatic network-reconnect resume so switching Wi-Fi or mobile data never restarts from 0%. Auto-detects & downloads updates in the background, verifies SHA-256, fires native OS/Android **"Install Update"** notifications outside the app, and shows instant **"Install Update"** buttons whenever a downloaded update is ready on disk.
- **v2.6.0 / v2.6.1 Highlights (10-Step Studio Overhaul):**
  - **External Owner Profile & Zero-Credential Repo:** Moved personal credentials out of `data/settings.json` into `~/.lyricstage-owner/profile.json` (`LYRICSTAGE_OWNER_PROFILE`), tucked self-hosted PHP DB behind an optional collapsible section for normal users, removed dead `yt-karaoke-translator`/`streamhub` references & personal LAN IP fixtures, and added `scripts/sync-to-users.mjs` for one-command syncing to `lyricstageusers`.
  - **Desktop Media Keys, System Tray & Interactive Mini Lyrics:** Added Electron `Tray` with quick playback menu + global hardware media keys (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`), browser `navigator.mediaSession` OS flyout, playlist-aware Next/Prev navigation, modal Escape/hotkey leak fixes, and interactive Prev/Play/Next + progress bar inside the floating Mini Lyrics window.
  - **Pro Audio Engine & Mobile Controls:** Added Web Audio Auto-Level Loudness Normalizer (`DynamicsCompressorNode`), Mid/Side Stereo Stage Width (`0..160%`), Smooth Track Transition Crossfade (`Off/2s/4s/6s`), persisted DSP presets, Live Pitch Practice Score (stability %, streak, vocal range), plus Mobile quick speed chips & precision lyric offset nudger (`-500ms..+500ms`).
  - **Interactive Karaoke Stage (PC + Android):** Song Section Jump & One-Click/Long-Press Chorus Loop bar, inline in-song lyric search, lyric line bookmarks/pinning + one-click Copy, and Mobile Fullscreen Cinema Lyrics mode.
  - **Smart Library Filters, Listening Stats & Library Health:** Added `Synced` & `No Lyrics` smart filters, Mood dropdown filter, Playlist `Play All`, `GET /api/library/health` + `POST /api/library/batch-fetch-lyrics`, `StatsModal` (PC) & Stats Sheet (Android) with top tracks/artists, mood charts, duplicate detector, and one-click Edit metadata cleaner.
  - **Command Palette v2, Batch Links & Multi-MP3 Drop:** Full keyboard `↑↓`/Enter navigation + all studio actions in `Ctrl+K`, Batch Links import tab, multi-MP3 drag-drop album import, and Mobile clipboard paste buttons.
  - **QR Codes, Poster Pro, Multi-Take Recorder & Extension v2:** Zero-dependency ISO-18004 QR SVG generator (`qr-svg.js`) in Party TV Cast & Phone Pairing, TV stage live progress bar + Prev button, Poster Studio 3 themes + Copy PNG to Clipboard + Use Pinned Lines, Multi-Take history in Record Studio, and Browser Extension live Now-Playing remote + `Alt+Shift+L` hotkey.

## Previous State (v2.5.1)

- Version bumped to `2.5.1` (`2.5.1+251` on Android) across all surfaces and tagged `v2.5.1` for GitHub Releases (Setup EXE, Portable EXE, Extension ZIP + CRX3, Android APK). Includes the media-session/installer review pass (`4984fb3`), Milestones 1–4 (`7b44b20`, `4f10719`, `e7accf4`, `84e6bbe`), and IDM-style direct Browser Extension Setup (`scripts/pack-extension-crx.mjs`, `desktop/install-extension.ps1`, `desktop/installer.nsh`, `SettingsModal.jsx`).
- `npm test`: 37/37 pass (including real end-to-end 9:16 MP4 FFmpeg smoke render). `npm run build`: pass. `flutter analyze`: no issues. `flutter test`: 67/67 pass. `flutter build apk --release`: pass (2026-12-13).

## Done in Milestone 4 (2026-12-13)

- **Optional Local AI Vocal / Instrumental Stem Separation (Desktop):**
  - Added `server/lib/stem-separator.js` with non-cached Demucs auto-detection (`DEMUCS_PATH`, PATH/Python Scripts, `python -m demucs`), 2-stem `--two-stems=vocals` (`htdemucs`) execution, tqdm progress parsing over SSE (`stems_progress` / `stems_ready`), MP3 stem encoding via `convertAudioToMp3`, and local disk cache management (`stem_vocals.mp3`, `stem_instrumental.mp3`).
  - Added `GET /api/stems/status`, `GET /api/songs/:id/stems`, `POST /api/songs/:id/stems/separate`, and `DELETE /api/songs/:id/stems` in `server/index.js`; preserved local stems across cloud/LAN merges in `server/lib/library-store.js`.
  - Upgraded `AudioStudioDrawer.jsx` and `App.jsx` with seamless **Full Mix / AI Instrumental / AI Vocals** switching (preserving exact playback position & DSP chain), a **Guide Vocals Blend** slider synced to the main deck, live progress bar, and graceful `pip install demucs` setup instructions when Demucs isn't installed.
- **Sing & Record Studio with Mic Latency Calibration:**
  - Added `client/src/lib/recorder.js` (pure 16-bit PCM WAV encoder, 4-click transient peak detector `detectClapLatencyMs` + `runAutoLatencyCalibration`, and `OfflineAudioContext` aligned mixdown with peak normalization).
  - Added `client/src/components/RecordStudioModal.jsx` with live synced karaoke teleprompter, 3-2-1 countdown, live mic level meter, AI Instrumental or Original backing selection, persistent latency calibration (`-300..+500 ms` + Auto-Calibrate), real-time aligned preview with vocal/backing gain sliders, and local `.WAV` download (Mixed Cover or Vocals Only).
- **Karaoke Lyric Video Export (9:16 Reels/TikTok, 16:9 YouTube, 1:1 Square):**
  - Added `ffmpeg-static` direct fallback in `findFfmpegBinary()` (`server/lib/youtube-extractor.js`) so video export works out of the box in both Electron and Node dev/start mode.
  - Extended `exportSongAss` (`server/lib/subtitle-io.js`) with custom `PlayResX`/`PlayResY`, optional Title/Artist header overlay, and clip trim shifting.
  - Added `server/lib/video-exporter.js` + `GET /api/export-video/status` & `POST /api/songs/:id/export-video` rendering blurred cover backdrop + centered cover card + progressive `\kf` karaoke wipe subtitles muxed with Original or AI Instrumental audio into H.264/AAC MP4.
  - Added `client/src/components/VideoExportModal.jsx` with live aspect preview, track/dual-line selectors, full-song or custom clip / A–B loop trim, and live SSE render progress.
- **Party / TV Cast Mode (Full-Screen LAN Lyric Stage):**
  - Added `GET /api/remote/state` and TV LAN URL metadata (`tvLanUrls`, `tvLocalUrl`, `sseClients`) in `/api/network-info`.
  - Wired live deck state broadcasting (`POST /api/remote/state` + 1.5s playing heartbeat) and remote command handling (`togglePlay`, `next`, `prev`, `seek`) in `client/src/App.jsx`.
  - Added `client/src/components/TvCastStage.jsx` (routed at `/tv`, `/party`, or `?mode=tv` in `client/src/main.jsx`) featuring 60fps local clock interpolation, full-bleed `MoodStageCanvas`, cinema-scale `KaraokeLine` word sweep, dual-track translations, countdown ring, and auto-hiding hover controls, plus `client/src/components/TvCastModal.jsx` in the top bar for one-click LAN URL copy or second-monitor/Chromecast window launch.

## Done in Milestone 3 (2026-12-13)

- **Auto-Fetched Synced Lyrics for Local MP3s (PC + Android):**
  - Added dependency-free ID3v2.3/2.4 (`USLT`, `SYLT`, `TIT2`, `TPE1`, `TALB`) + FLAC Vorbis comment (`LYRICS`/`UNSYNCEDLYRICS`) parser and free **LRCLIB** API client (`https://lrclib.net/api/get` + `/api/search` scoring) on both server (`server/lib/local-lyrics.js`) and mobile (`mobile/lib/services/lyrics_fetcher.dart`).
  - Wired automatic embedded-tag + LRCLIB lookup into local audio imports on desktop (`POST /api/songs/import/paste`) and mobile (`MediaImporter.importLocalAudioFile`, covering Add Song and Scan Phone) when no lyrics are supplied — producing instant synced karaoke lines without spending Gemini quota.
  - Added `POST /api/songs/:id/fetch-lyrics` and one-tap **Fetch Synced Lyrics (LRCLIB / ID3)** buttons in desktop `KaraokeStage` (empty-lyrics state) & `EditSongModal`, and mobile `HomeScreen` Stage (empty-lyrics card & header chip) & `EditSongScreen`.
- **Mobile Practice Tools (A–B Loop & Pitch/Key Shift):**
  - Extended `PlayerController` (`mobile/lib/services/player_controller.dart`) with `pitchSemitones` (`-6..+6`, applied via `just_audio` `setPitch(pow(2, st / 12))`) and A–B loop points (`loopA`, `loopB`, `setLoopA`, `setLoopB`, `clearLoop`, enforced in the 55 ms clock tick & track-end handler and cleared on track change).
  - Upgraded Deck Controls (`_showVolumeSheet` in `home_screen.dart`) into a scrollable **Deck & Practice Controls** sheet with Key/Pitch Shift (`-`/`+`/`Reset`) and A–B Practice Loop (`Set A`, `Set B`, `Clear`), plus active indicator chips on the Stage header.
- **Clean First-Run Onboarding & Removed Personal Defaults:**
  - Removed hardcoded personal defaults (personal email, private sync repo, private PHP server URL, personal LAN IP & deploy host/db defaults) across client, server, cloud, mobile, scripts, and test fixtures, replacing them with empty defaults and generic placeholders (`https://your-server.example.com/lyricstage/api.php`, `username/lyricstage-sync`, `you@example.com`).
  - Improved mobile first-run onboarding (`onboarding_pair_screen.dart`) with a prominent **Start Offline (Local Only)** quick-start card at the top and `ChoiceChip` sync tabs below; improved desktop `LoginGate.jsx` (auto-showing Server URL when unconfigured + clear offline button) and empty-library `welcome-hero` in `App.jsx`.

## Done in Milestone 2 (2026-12-13)

- **Android Share-Sheet (`ACTION_SEND`, `text/plain`) & Stage Wakelock:**
  - Added `ACTION_SEND` intent filter in `mobile/android/app/src/main/AndroidManifest.xml` and handled `onCreate`/`onNewIntent` in `MainActivity.kt` (`consumeInitialSharedText` + live `onSharedText` callback) + `setKeepScreenOn` (`FLAG_KEEP_SCREEN_ON`) + native `pickImageFile`.
  - `HomeScreen` + `AddSongSheet` automatically switch to the Add tab and pre-fill/route shared YouTube/Suno links or lyric blocks, and keep the screen awake while actively playing on the Stage tab (toggleable in Deck Controls).
- **Remember Last Playback Position & Sleep Timer (PC + Android):**
  - Mobile (`player_controller.dart`, `main.dart`, `home_screen.dart`): persists last playing track & position in `SharedPreferences` (throttled + on pause/lifecycle) and restores paused on launch; added Sleep Timer (`Off`, `15m`, `30m`, `60m`, `End of song`) in Deck Controls with countdown badge in Player Dock.
  - Desktop (`client/src/App.jsx`, `client/src/components/PlayerDock.jsx`): persists & restores `lyricstage_last_pos` paused on launch; added Sleep Timer popover + live countdown pill in Player Dock.
- **Mobile Dual-Track Lyrics & Up Next Queue Drawer:**
  - `HomeScreen` Stage now supports a secondary lyric line (`Off`, `Original`, `English`, `Sounds Like`, or any `lang:<code>`) rendered underneath each primary karaoke line, configurable in the language sheet & Stage `2nd Line` chip.
  - Extended `PlaybackQueue` & `PlayerController` (`playNextInQueue`, `addToQueue`, `reorderQueue`, `removeFromQueueAt`, `playQueueIndex`, `clearUpcomingQueue`); added interactive **Up Next Queue** bottom sheet (`ReorderableListView` + swipe-to-remove + tap-to-jump) and Library long-press **Play Next** / **Add to Queue**.
- **Mobile Song/Lyric Editor & Tap-to-Sync:**
  - Created `mobile/lib/screens/edit_song_screen.dart` to edit title, artist, style tags, custom cover photo, and raw lyrics (preserving existing timestamps when line count matches), plus live **Tap-to-Sync** mode to stamp each line's timing as audio plays.
- **Library Sorting, Playlist Drag-to-Reorder & Multi-Select Batch Actions (PC + Android):**
  - Added view-level sorting (`Recent`, `A–Z`, `Artist`, `Most Played`, `Newest`) without mutating canonical `LibraryRepository` order (`mobile/lib/services/library_sort.dart`, `home_screen.dart`, `LibrarySidebar.jsx`).
  - Added drag-to-reorder inside playlists on both mobile (`ReorderableListView` + `LibraryRepository.reorderPlaylistSongs`) and desktop (HTML5 drag-and-drop + `PATCH /api/playlists/:pid`).
  - Added multi-select batch mode on mobile (Add to Playlist, Download Audio, Delete) and desktop (Add to Playlist, Queue, Delete).

## Done in Milestone 1 (2026-12-13)

- **Android song downloading fixed (YouTube & Suno):**
  - Bundled on-device `yt-dlp` via `io.github.junkfood02.youtubedl-android:library:0.18.1` (`mobile/android/app/build.gradle.kts` with `useLegacyPackaging = true`, `MainActivity.kt` methods `ytDlpDownloadAudio`, `ytDlpUpdate`, `ytDlpVersion`). Muxed MP4 fallback streams are automatically remuxed to `.m4a` via native `MediaExtractor`/`MediaMuxer`. Auto-updates `yt-dlp` once on retry if YouTube breaks extractors.
  - Added `POST /api/sync/fetch-audio` on the Node server (`server/index.js`) and `SyncManager.tryDownloadAudioFromPcLan` so paired Android devices can fall back to the PC's `yt-dlp`/Suno extractor over LAN.
  - Upgraded `MediaImporter` download chains: YouTube tries Cloud DB → on-device `yt-dlp` → paired PC LAN → `youtube_explode_dart`; Suno tries Cloud DB → paired PC LAN → unencoded clip JSON / `cdn1`/`cdn2`/`audiopipe.suno.ai` → on-device `yt-dlp`.
  - Added an **On-Device Downloader Engine (yt-dlp)** card with one-tap Update in the mobile Sync tab.
- **Default song display language & optional auto-translate on import (PC + Android):**
  - `server/lib/config.js`: added `autoTranslateOnImport: false` (optional, off by default) and `autoTranslateLang: 'en'`; wired `maybeAutoTranslateSong` into Suno, YouTube, and Paste/Local import endpoints (`server/index.js`).
  - Desktop (`client/src/App.jsx`, `client/src/components/SettingsModal.jsx`): respects `defaultLyricTrack` on song load/switch instead of hard-resetting to `original`; stage track menu now lets you pick any language directly and set it as default; Settings exposes Default Display Language + optional Auto-Translate toggle & target language.
  - Mobile (`sync_manager.dart`, `player_controller.dart`, `home_screen.dart`, `add_song_sheet.dart`, `sync_settings_screen.dart`, `media_importer.dart`): fixed custom `lang:<code>` generation via Gemini, added Stage "More Languages" picker with default-star toggle, added optional "Auto-translate on import" toggle + language dropdown on Add Song & Sync settings.

## Done in the review pass (2026-12-13, committed at `4984fb3`)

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
- Personal literals still exist only in `cloud/config.example.php` and unit test fixtures (`tests/auth.test.js`, `tests/v2.test.js`, `mobile/test/sync_and_vault_test.dart`, `mobile/test/lyric_parser_test.dart`).

## Next

1. Commit this pass, bump to 2.4.8 (package.json, package-lock.json, mobile/pubspec.yaml `2.4.8+248`, client/index.html, extension manifest, cloud/api.php, updater_service fallback), tag `v2.4.8`.
2. Run the device and installer checks above.

## Environment

- Repo: `C:\Users\Dali\Projects\lyricstage` (main). Flutter at `C:\Users\Dali\Tools\flutter-sdk\flutter\bin\flutter.bat` (not on PATH).
