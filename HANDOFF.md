# HANDOFF — LyricStage

_Updated 2026-12-10_

## State

- **v2.4.5 shipped on top of v2.4.4** — adds the auto-scroll fix (sung line centred, not pinned to the top) and makes all four Add-Song import modes visible as chips (the fourth one could scroll out of view).
- **RELEASED: v2.4.4** — https://github.com/DALI951/lyricstage/releases/tag/v2.4.4 (CI run `48656263685`, all jobs green; main CI `48655217607` green too).
  - Assets: `lyricstage-android-v2.4.4.apk` (66.7 MB, sha256 `543dc69a…3695`, versionCode 244), `LyricStage-Setup-2.4.4.exe`, `LyricStage-Portable-2.4.4.exe`, `lyricstage-extension.zip`, `SHA256SUMS.txt`.
- `npm test`: 23/23 pass. `flutter analyze`: clean. `flutter test`: 40/40 pass.
- Local pre-release APK also at `mobile/build/app/outputs/flutter-apk/app-release.apk` (63.6 MB) — install the release asset instead so the updater matches.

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

- Install `lyricstage-android-v2.4.5.apk` on the phone (v2.4.2 has NO Lyrics tab and the old top-pinned scroll — nothing to see until the new APK is installed).
- Optional polish: PC's horizontal "silk" gradient sweep (`--kw-p`) vs the phone's per-word colour lerp — visually close, not identical.
- `AI_HANDOFF_PROMPT.md` still says v2.1.0 — refresh or delete.
- Playlist "play all" still doesn't call `PlayerController.setQueue` (queue falls back to library order).
- Old installers (2.4.0/2.4.1/2.4.2) can be deleted from `Downloads`.

## Environment

- Node 22+ on PATH; `gh` authenticated as DALI951; Android SDK at `%LOCALAPPDATA%\Android\Sdk`; adb present but **no phone connected** during this session (no on-device verification possible).
- Flutter 3.47.5 at `C:\Users\Dali\Tools\flutter-sdk\flutter\bin\flutter.bat` (not on PATH — pass the full path).
