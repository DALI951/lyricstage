# HANDOFF - LyricStage

_Updated 2026-12-13_

## State

- `v2.4.7` is tagged at `b6d0510`. `main` includes the media-session/installer review pass (`4984fb3`), Milestone 1 (`7b44b20`), Milestone 2 (`4f10719`), and Milestone 3 (auto-fetched synced LRCLIB & embedded ID3/FLAC lyrics on PC + Android, mobile A–B practice loop & ±6 semitone pitch/key shift, and clean first-run onboarding with personal defaults removed).
- `npm test`: 30/30 pass. `npm run build`: pass. `flutter analyze`: no issues. `flutter test`: 67/67 pass. `flutter build apk --release`: pass (2026-12-13).

## Done in Milestone 3 (2026-12-13)

- **Auto-Fetched Synced Lyrics for Local MP3s (PC + Android):**
  - Added dependency-free ID3v2.3/2.4 (`USLT`, `SYLT`, `TIT2`, `TPE1`, `TALB`) + FLAC Vorbis comment (`LYRICS`/`UNSYNCEDLYRICS`) parser and free **LRCLIB** API client (`https://lrclib.net/api/get` + `/api/search` scoring) on both server (`server/lib/local-lyrics.js`) and mobile (`mobile/lib/services/lyrics_fetcher.dart`).
  - Wired automatic embedded-tag + LRCLIB lookup into local audio imports on desktop (`POST /api/songs/import/paste`) and mobile (`MediaImporter.importLocalAudioFile`, covering Add Song and Scan Phone) when no lyrics are supplied — producing instant synced karaoke lines without spending Gemini quota.
  - Added `POST /api/songs/:id/fetch-lyrics` and one-tap **Fetch Synced Lyrics (LRCLIB / ID3)** buttons in desktop `KaraokeStage` (empty-lyrics state) & `EditSongModal`, and mobile `HomeScreen` Stage (empty-lyrics card & header chip) & `EditSongScreen`.
- **Mobile Practice Tools (A–B Loop & Pitch/Key Shift):**
  - Extended `PlayerController` (`mobile/lib/services/player_controller.dart`) with `pitchSemitones` (`-6..+6`, applied via `just_audio` `setPitch(pow(2, st / 12))`) and A–B loop points (`loopA`, `loopB`, `setLoopA`, `setLoopB`, `clearLoop`, enforced in the 55 ms clock tick & track-end handler and cleared on track change).
  - Upgraded Deck Controls (`_showVolumeSheet` in `home_screen.dart`) into a scrollable **Deck & Practice Controls** sheet with Key/Pitch Shift (`-`/`+`/`Reset`) and A–B Practice Loop (`Set A`, `Set B`, `Clear`), plus active indicator chips on the Stage header.
- **Clean First-Run Onboarding & Removed Personal Defaults:**
  - Removed hardcoded personal defaults (`DALI951/lyricstage-sync`, `https://modali.powerpme.com/lyricstage/api.php`, personal LAN IP & deploy script host/db defaults) from `SettingsModal.jsx`, `onboarding_pair_screen.dart`, `sync_settings_screen.dart`, `sync_manager.dart`, `sync-service.js`, and `scripts/deploy-cloud.py`, replacing them with empty defaults and generic placeholders (`https://your-server.example.com/lyricstage/api.php`, `username/lyricstage-sync`).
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
