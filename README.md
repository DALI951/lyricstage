# LyricStage v2.0

A **mood-adaptive karaoke & lyric studio** for **Suno AI** links (public & unlisted / Link Only), **YouTube** videos, local audio (`MP3`, `M4A`, `WAV`, `OGG`, `FLAC`), and pasted lyric sheets — **100% local-first & Bring-Your-Own-Key (BYOK)** using the Google Gemini API.

> Latest Portable Windows Release: **[GitHub Releases](https://github.com/DALI951/lyricstage/releases/latest)**

## What’s Inside

### Karaoke Audio Studio (Web Audio DSP)
- **Real-Time Mid/Side Vocal Remover (`V`):** Cancels center-panned lead vocals while preserving punchy mono bass below `160 Hz` (`0–100%` blend + quick presets).
- **5-Band Graphic Equalizer (`E`):** `60Hz`, `230Hz`, `910Hz`, `3.6kHz`, `12kHz` vertical sliders with 6 presets (`Flat`, `Studio`, `Bass Boost`, `Vocal Clear`, `Late Night`, `Concert`).
- **Procedural Concert Reverb:** Stereo `ConvolverNode` impulse-response hall ambience with live dry/wet mix.
- **Tape Key / Pitch Shift:** Quick `-3` to `+3` semitone key shift for singing in your range.
- **A–B Practice Loop (`A` / `B`):** Highlight & loop any chorus or foreign verse right on the progress scrubber.
- **Live Vocal Pitch Tuner:** Opt-in, 100% local microphone autocorrelation pitch detector showing note name (`A4`), `Hz`, and `−50¢ .. +50¢` tuning needle.

### Smart Import, Sync & Translation
- **Suno AI Unlisted / Public Link Importer:** Extracts cover art, streaming audio, creator avatar, model badge, BPM, style tags, and structured lyrics cached offline.
- **YouTube Karaoke & Subtitles:** Uses `yt-dlp` + `json3`/`SRV3` beat parser, falling back to Gemini multimodal audio transcription when captions are missing.
- **Instant `.LRC` / `.SRT` / `.VTT` Subtitle Importer:** Drag-and-drop or upload existing standard or word-level `<mm:ss.xx>` LRC/SRT/VTT files right onto the active track.
- **Original / English / `"Sounds Like"` Phonetic + Dual Tracks:** Plain-English sing-along respelling for *any* language (zero IPA symbols!) plus RTL cursive-safe Arabic rendering.
- **Word-Level AI Vocal Sync + Tap-to-Sync (`T`) + `±100ms` Live Offset (`[` / `]`).**

### Atmosphere, Export & Discovery
- **8 Dynamic Mood Atmospheres + Cover-Art Blending + AI Bespoke Theme Designer.**
- **6 Live Visualizers:** `Silk Ribbon`, `Oscilloscope`, `Neon Bars`, `Analog VU`, **`Aurora Halo`**, and **`Prism Mirror`** — plus live particle mode switcher (`bokeh`, `stars`, `rain`, `sparks`, `embers`, `grid`, `off`).
- **HD Lyric Quote Poster Studio:** Pick 1–4 lyric lines (+ optional dual translation/phonetic line) and download a `1080×1350` Portrait, `1080×1920` Story, or `1080×1080` Square PNG card styled with the song's real cover art & mood palette.
- **AI Song Meaning & Vocabulary Breakdown:** Cached Gemini liner notes covering story summary, themes, emotional arc, vocal delivery tips, and foreign phrase cards with plain-English pronunciation.
- **5 Export Formats:** `.LRC`, **Enhanced `.eLRC`** (inline `<mm:ss.xx>` word timestamps), `.SRT`, **`.VTT`**, and **`.ASS` karaoke** (true `\kf` progressive wipes matching the song's mood palette for VLC/ffmpeg).
- **Playlists, Up-Next Queue (`Q`), Shuffle (`R`), Repeat (`L`), Play Counts & OS Media Session Keys.**
- **Universal Command Palette (`Ctrl+K`):** Search songs, jump to **exact lyric line timestamps across your entire library**, and trigger studio actions.
- **Phone / Wi-Fi LAN Mode:** Launch with `Launch LyricStage (Phone LAN).bat` to open the synced PWA interface on your phone over Wi-Fi.
- **Privacy-Safe JSON Library Backup/Restore** (never exports API keys) + **Built-In GitHub Releases Update Checker**.

## Quick Start on Windows

1. Download **`lyricstage-windows-portable.zip`** from **[Releases](https://github.com/DALI951/lyricstage/releases/latest)** and extract it (requires [Node.js 20+](https://nodejs.org/)).
2. Double-click **`Launch LyricStage.bat`** (or **`Launch LyricStage (Phone LAN).bat`** for Wi-Fi phone access).
3. Open **Settings** (top-right gear), click **Paste** to save your free **[Gemini API key](https://aistudio.google.com/apikey)** (stored strictly in local gitignored `data/settings.json`), and hit **Save & Test Key**.

## Development & Tests

```powershell
npm install
npm test         # Run Node unit tests
npm run build    # Build production Vite frontend
npm run dev      # Watch backend (:4785) + Vite HMR (:5175)
npm run launch   # Open chromeless desktop window
```
