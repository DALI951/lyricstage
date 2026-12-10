# HANDOFF — LyricStage

_Updated 2026-12-10_

## State

- **v2.4.4 prepared but NOT tagged/released yet.** Version bumped everywhere (`package.json`, `package-lock.json`, `mobile/pubspec.yaml` = `2.4.4+244`, `extension/manifest.json`, `cloud/api.php` `LS_CLOUD_VERSION`, `client/index.html` title, `updater_service.dart` dev fallback).
- `npm test`: 23/23 pass. `flutter analyze`: clean. `flutter test`: 39/39 pass.
- Local release APK built: `mobile/build/app/outputs/flutter-apk/app-release.apk` (66 MB, `--dart-define=APP_VERSION=2.4.4`) — only install it after the tag ships so the updater sees a matching release.
- Last public release is still **v2.4.2**.

## Done this session

1. **Phone word-by-word karaoke (the actual bug).** The Android app only highlighted words when a cue carried Gemini `words` timestamps — 18 of 20 library songs showed a static line while the PC sang along. Ported the PC engine:
   - `mobile/lib/services/karaoke_schedule.dart` — `buildWordSchedule` / `getWordState` / `tokenizeLines` / `computeWordWeight` / `interpolateBeatTime` / `lineProgress`.
   - `LyricCue` now parses and keeps `vocalStartMs`, `vocalEndMs`, `beats` (new `BeatPoint`), so word timing follows the real vocal window and beat curve instead of a flat ramp over the whole cue.
   - `mobile/lib/widgets/karaoke_line.dart` — active line = per-word spans (dim → mid-sweep → lit + glow), past/upcoming = plain text; CJK lines are not space-joined.
   - `home_screen.dart` `_buildLyricLine` uses it and caches schedules per (song, track, cue count).
2. **Phone can add songs from links/text like the PC.** `AddSongSheet` is now Suno / YouTube / **Lyrics** / MP3; the Lyrics tab takes a full pasted block (`"Title" — style, 92 bpm` + `[Verse] …`) with optional audio + cover, title/artist/style overrides and optional AI sync.
   - `mobile/lib/services/lyric_parser.dart` — port of `server/lib/lyric-block-parser.js` (header detection, `Title:`/`Artist:`/`Style:` prefixes, section + intensity classification, BPM-aware line timing weighted by line length, duration fitting).
   - `MediaImporter.importPastedLyrics` creates the song, stores attached audio locally, and upgrades to `ai-line` cues when a Gemini key exists.
   - `detectSongLink` mirrors PC `handleSmartChange`: pasting a Suno/YouTube link into ANY field jumps to that tab with the URL filled in.
3. New tests: `mobile/test/karaoke_schedule_test.dart`, `mobile/test/karaoke_line_widget_test.dart`, `mobile/test/lyric_parser_test.dart` (monotonic left-to-right sweep, vocal-window respect, beat-curve honouring, translation/CJK/empty edge cases, JSON round-trip, link routing).

## Next

- Review the diff, then push `v2.4.4`: `git tag v2.4.4 && git push origin main v2.4.4` so CI builds the Windows installer + signed APK (versionCode 244).
- Install the 2.4.4 APK on the phone and confirm karaoke highlights on a plain `ai-line` song (e.g. most of the library) and on a `paste` imported song.
- Optional polish: PC's horizontal "silk" gradient sweep (`--kw-p`) vs the phone's per-word colour lerp — visually close, not identical.
- `AI_HANDOFF_PROMPT.md` still says v2.1.0 — refresh or delete.
- Playlist "play all" still doesn't call `PlayerController.setQueue` (queue falls back to library order).
- Old installers (2.4.0/2.4.1/2.4.2) can be deleted from `Downloads`.

## Environment

- Node 22+ on PATH; `gh` authenticated as DALI951; Android SDK at `%LOCALAPPDATA%\Android\Sdk`; adb present but **no phone connected** during this session (no on-device verification possible).
- Flutter 3.47.5 at `C:\Users\Dali\Tools\flutter-sdk\flutter\bin\flutter.bat` (not on PATH — pass the full path).
