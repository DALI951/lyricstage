# Graph Report - lyricstage  (2026-12-14)

## Corpus Check
- 153 files · ~225,646 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 23 file(s) not represented in the graph (top: .xml 8, (none) 5, .bat 3)

## Summary
- 2277 nodes · 3901 edges · 124 communities (89 shown, 35 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 46 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Mobile Player Controller
- Mobile Karaoke Timing Schedule
- Mobile Sync Manager
- Mobile Home Screen & Queue
- Mobile Song Record Model
- Mobile Lyric & LRC Parser
- Server HTTP & Media Core
- Local Lyrics & ID3 Extraction
- Mobile Library Repository
- GitHub Release Workflow
- Mobile Media & Audio Importer
- Mobile Add Song Sheet
- Android Media Bridge Channel
- Server Auth & Cloud Sync
- Client App & Add Song UI
- Mobile Sync Settings Screen
- Mobile Lyrics Fetcher
- Mobile Edit & Tap-Sync Screen
- Mobile App Updater Service
- Cloud PHP Sync API
- Server Library & Playlist Store
- Server Gemini AI Lyrics Service
- Mobile YouTube Clean Surface
- Mobile Pubspec Dependencies
- Mobile Pairing Onboarding Screen
- Cloud Media Sync & Inventory
- Mobile Phone Music Scanner
- Electron Builder Configuration
- Chrome Extension Manifest
- YouTube Audio & Subtitle Extractor
- Mobile Gemini AI Client
- Mobile App Bootstrap & Root
- Chrome Extension Popup Logic
- Android Update Download Service
- Mobile Playback Queue
- Audio Vocal-Cadence Analysis
- Mobile AudioService Media Session
- Mobile Sync & Language Tests
- Server Auth & Setup Tests
- Server Runtime Configuration
- AI Stem Separator & Exporter
- Cloud Server Paramiko Deployer
- Mobile Queue & Feature Tests
- Mobile Lyric Auto-Scroller
- Electron Main Window & Tray
- Mobile Karaoke Timing Tests
- Android Engine & Intent Bridge
- Mobile Karaoke Line & Cover UI
- Root NPM Package Metadata
- Client Karaoke Stage & Lines
- Vite & Dev Sync Scripts
- Mobile App & Screen States
- Extension Subtitle Parser
- Client Audio-Reactive Engine
- Client Poster & Video Export UI
- CRX3 Extension Packager
- Google OAuth & Account Bundle
- Client Sing & Record Studio
- Mobile Cover & Scroller Tests
- NPM Build & Packaging Scripts
- Android APK Install Receiver
- Client Audio DSP Studio Drawer
- Client Mood Canvas & TV Cast
- Subtitle Format Exporters
- QR Code Matrix Encoder
- Local Music Folder Matcher
- Extension Background Service
- Client Mood Preset Engine
- Bundled FFmpeg & Express Deps
- Mobile AES-GCM Crypto Vault
- Desktop Launcher Script
- Cover Color Mood Extractor
- Mobile Library Sort Modes
- Extension Word Karaoke Timing
- Extension YouTube Track Selector
- Extension YouTube Content Pill
- Dart Analyzer & Lint Rules
- Server Vocal-Cadence Refiner
- Client Non-Interactive YouTube Player
- Mobile Media Session Tests
- Encrypted Vault & Sync Architecture
- Web App SVG Icon
- Electron Preload IPC Bridge
- Android MDPI Launcher Icon
- Project Guides & Handoff Docs
- Extension Docs & Popup HTML
- Desktop App PNG Icon
- Extension 128px PNG Icon
- Extension 16px PNG Icon
- Extension 48px PNG Icon
- Adaptive Syllable & Cadence Timing
- Android Update Network Callback
- Android HDPI Launcher Icon
- Android XHDPI Launcher Icon
- Android XXHDPI Launcher Icon
- Android XXXHDPI Launcher Icon
- YT Audio & Pairing Specs
- Android On-Device YT Audio Mode
- Mobile Updater & Audio Ownership
- LyricStage 4-Surface Architecture
- PC Client HTML Entrypoint
- Pending Resync Queue Spec
- UDP LAN Discovery Spec
- Auto-Fetched Synced Lyrics Doc
- Sing & Record Studio Doc
- AI Stem Separation Doc
- Party & TV Cast Mode Doc
- Karaoke Video Exporter Doc
- Mobile Flutter README
- LyricStage v2.0 Overview
- Multi-Track Lyrics & Phonetics
- Subtitle Export Formats Doc
- Karaoke Audio Studio Doc

## God Nodes (most connected - your core abstractions)
1. `App()` - 34 edges
2. `readSettings()` - 32 edges
3. `react` - 26 edges
4. `runSunoImportPipeline()` - 24 edges
5. `syncWithCloudDb()` - 24 edges
6. `UpdateDownloadService` - 23 edges
7. `lucide-react` - 21 edges
8. `ensureSongAudioAsMp3AndMirror()` - 21 edges
9. `readDb()` - 20 edges
10. `formatTime()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Browser Extension Guide` --conceptually_related_to--> `Subtitle-First YouTube Lyrics Pipeline`  [INFERRED]
  extension/README.md → AI_HANDOFF_PROMPT.md
- `Encrypted Cloud Setup Code (ls-setup-v1)` --references--> `AES-256-GCM Encrypted Key Vault (ls-vault-v1)`  [INFERRED]
  docs/superpowers/specs/2026-12-06-yt-audio-sync-pairing-design.md → AI_HANDOFF_PROMPT.md
- `YouTube Audio-Only + Cover Photo Mode` --conceptually_related_to--> `On-Device Android yt-dlp Downloader`  [INFERRED]
  docs/superpowers/specs/2026-12-06-yt-audio-sync-pairing-design.md → HANDOFF.md
- `App()` --calls--> `AddSongModal()`  [EXTRACTED]
  client/src/App.jsx → client/src/components/AddSongModal.jsx
- `App()` --calls--> `AudioStudioDrawer()`  [EXTRACTED]
  client/src/App.jsx → client/src/components/AudioStudioDrawer.jsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **LyricStage Dual-Channel Sync & Security Architecture** — ai_handoff_prompt_dual_channel_sync, ai_handoff_prompt_lww_tombstone_merge, ai_handoff_prompt_crypto_vault [EXTRACTED 1.00]
- **YouTube Audio-Only, Sync Queue & Pairing Overhaul** — docs_superpowers_specs_2026_12_06_yt_audio_sync_pairing_design_yt_audio_only_mode, docs_superpowers_specs_2026_12_06_yt_audio_sync_pairing_design_sync_resync_queue, docs_superpowers_specs_2026_12_06_yt_audio_sync_pairing_design_encrypted_setup_code, docs_superpowers_specs_2026_12_06_yt_audio_sync_pairing_design_udp_lan_discovery [EXTRACTED 1.00]

## Communities (124 total, 35 thin omitted)

### Community 0 - "Mobile Player Controller"
Cohesion: 0.02
Nodes (118): addToQueue, _advanceNext, _advancePrevious, _advancing, _audio, _audioAnchorAt, _audioAnchorSec, _bindSession (+110 more)

### Community 1 - "Mobile Karaoke Timing Schedule"
Cohesion: 0.02
Nodes (99): _arabicLongVowelRe, _asciiAlnumRe, _asciiOnlyRe, availMs, baseLen, buildWordSchedule, _cjkRe, clampedP50 (+91 more)

### Community 2 - "Mobile Sync Manager"
Cohesion: 0.02
Nodes (95): apiKeyMasked, applyEncryptedSetupCode, _applyPcConfig, autoTranslateLang, autoTranslateOnImport, busy, cloudBranch, cloudDbEnabled (+87 more)

### Community 3 - "Mobile Home Screen & Queue"
Cohesion: 0.02
Nodes (74): _activePlaylistId, _attachLocalAudio, _batchAddToPlaylist, _batchDeleteSongs, _batchDownloadAudio, build, _buildAddTab, _buildLibraryTab (+66 more)

### Community 4 - "Mobile Song Record Model"
Cohesion: 0.02
Nodes (80): 0, accent, artist, audioMime, audioSource, BeatPoint, beats, beatsOrigin (+72 more)

### Community 5 - "Mobile Lyric & LRC Parser"
Cohesion: 0.03
Nodes (56): allLines, artist, barMs, beatMs, bpm, _bpmRe, buildBpmTimedCues, chars (+48 more)

### Community 6 - "Server HTTP & Media Core"
Cohesion: 0.07
Nodes (53): ALLOWED_AUDIO_EXTS, ALLOWED_IMAGE_EXTS, app, APP_VERSION, broadcastSse(), compareSemver(), detectWindowsRuntime(), execFileAsync (+45 more)

### Community 7 - "Local Lyrics & ID3 Extraction"
Cohesion: 0.07
Nodes (50): buildCuesFromSylt(), cleanTrackMetadataForLookup(), decodeId3Text(), decodeUtf16(), extractEmbeddedAudioLyrics(), fetchLyricsFromLrclib(), findNullTerminator(), formatLrclibMatch() (+42 more)

### Community 8 - "Mobile Library Repository"
Cohesion: 0.04
Nodes (48): added, addSongsToPlaylist, adjustSyncOffset, buildAudioInventory, buildPortableSnapshot, changed, createId, createPlaylist (+40 more)

### Community 9 - "GitHub Release Workflow"
Cohesion: 0.05
Nodes (47): name, runs-on, steps, name, runs-on, steps, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD (+39 more)

### Community 10 - "Mobile Media & Audio Importer"
Cohesion: 0.04
Nodes (38): attachAudioFileToSong, _browserHeaders, buildSimpleBpmCues, _clampOverlappingCues, curSection, _decodeEntities, _downloadStreamChunked, ensureCoverCached (+30 more)

### Community 11 - "Mobile Add Song Sheet"
Cohesion: 0.04
Nodes (43): _actionLabel, _autoSync, _autoTranslate, _autoTranslateLang, build, _busy, _consumeIncomingShare, createState (+35 more)

### Community 12 - "Android Media Bridge Channel"
Cohesion: 0.04
Nodes (42): addIgnoredItems, addUpdateDownloadListener, artist, canInstallPackages, _ch, _channelHandlerBound, clearAllIgnored, clearReadyUpdate (+34 more)

### Community 13 - "Server Auth & Cloud Sync"
Cohesion: 0.16
Nodes (38): publishAccountBundleToServer(), isCloudDbConfigured(), isDriveBackupConfigured(), syncWithDriveBackup(), readOwnerProfile(), readSettings(), resolveApiKey(), resolveCloudDbToken() (+30 more)

### Community 14 - "Client App & Add Song UI"
Cohesion: 0.15
Nodes (24): FALLBACK_MOOD, AddSongModal(), probeAudioDuration(), quickAnalyzeBlock(), CommandPalette(), EditSongModal(), InsightsModal(), FILTERS (+16 more)

### Community 15 - "Mobile Sync Settings Screen"
Cohesion: 0.06
Nodes (34): _banner, _bannerOk, build, _card, _checkingUpd, _codeCtrl, createState, _dbTokenCtrl (+26 more)

### Community 16 - "Mobile Lyrics Fetcher"
Cohesion: 0.06
Nodes (33): album, artist, cleanTrackMetadataForLookup, cues, _decodeId3Text, _decodeUtf16, durationSec, extractEmbeddedAudioLyrics (+25 more)

### Community 17 - "Mobile Edit & Tap-Sync Screen"
Cohesion: 0.06
Nodes (30): _artistCtrl, build, buildCuesFromTapStamps, _buildDetailsTab, _buildTapSyncTab, createState, dispose, _fetchingLyrics (+22 more)

### Community 18 - "Mobile App Updater Service"
Cohesion: 0.06
Nodes (32): apkName, apkPath, apkSizeBytes, apkUrl, AppUpdateInfo, bytesDownloaded, checkLatest, checksumUrl (+24 more)

### Community 19 - "Cloud PHP Sync API"
Cohesion: 0.13
Nodes (29): ls_account_key(), ls_build_media_inventory(), ls_cfg(), ls_cleanup_stale_tmp(), ls_db(), ls_delete_song_media(), ls_ensure_schema(), ls_google_oauth_cfg() (+21 more)

### Community 20 - "Server Library & Playlist Store"
Cohesion: 0.14
Nodes (33): ensureDataDirs(), analyzeLibraryHealth(), atomicWriteJson(), createPlaylist(), createSongId(), deletePlaylist(), deleteSong(), exportLibraryBackup() (+25 more)

### Community 21 - "Server Gemini AI Lyrics Service"
Cohesion: 0.15
Nodes (29): analyzeSongInsights(), callInteractionWithFallback(), classifyApiError(), deduplicateCues(), deleteGeminiFile(), designMoodTheme(), extractOutputText(), extractWordAnnotations() (+21 more)

### Community 22 - "Mobile YouTube Clean Surface"
Cohesion: 0.07
Nodes (23): _attachBridge, build, controller, createState, didUpdateWidget, initState, _loadedVideoId, _loadHtml (+15 more)

### Community 23 - "Mobile Pubspec Dependencies"
Cohesion: 0.07
Nodes (28): dependencies, audio_service, audio_session, cryptography, flutter, flutter_secure_storage, http, just_audio (+20 more)

### Community 24 - "Mobile Pairing Onboarding Screen"
Cohesion: 0.07
Nodes (24): build, _codeCtrl, createState, _discoveredPcs, dispose, _doApplySetupCode, _doCloudSetup, _doPairPc (+16 more)

### Community 25 - "Cloud Media Sync & Inventory"
Cohesion: 0.26
Nodes (27): buildLocalInventory(), buildPortableSnap(), COVER_MIME_BY_EXT, dbHeaders(), downloadMediaFromCloudDb(), ensureSongAudioAsMp3AndMirror(), exportAllSongsToMusicFolder(), linkMissingAudioFromMusicFolder() (+19 more)

### Community 26 - "Mobile Phone Music Scanner"
Cohesion: 0.07
Nodes (22): _allFound, _autoSyncAi, build, createState, _error, _fmtSize, _folderFilter, _ignored (+14 more)

### Community 27 - "Electron Builder Configuration"
Cohesion: 0.08
Nodes (26): build, appId, asar, asarUnpack, directories, extraResources, files, nsis (+18 more)

### Community 28 - "Chrome Extension Manifest"
Cohesion: 0.08
Nodes (24): action, default_icon, default_popup, default_title, background, service_worker, commands, send-current-tab (+16 more)

### Community 29 - "YouTube Audio & Subtitle Extractor"
Cohesion: 0.15
Nodes (23): alignSecondaryCuesToPrimary(), ALLOWED_YT_HOSTS, convertAudioToMp3(), downloadYouTubeAudio(), downloadYouTubeThumbnail(), execFileAsync, extractYouTubeId(), fetchCaptionTrack() (+15 more)

### Community 30 - "Mobile Gemini AI Client"
Cohesion: 0.08
Nodes (17): _base, _extractJson, GeminiClient, syncAudioLyrics, transformTrack, _uploadFile, body, _concat (+9 more)

### Community 31 - "Mobile App Bootstrap & Root"
Cohesion: 0.09
Nodes (15): audio, _boot, build, createState, didChangeAppLifecycleState, dispose, initState, main (+7 more)

### Community 32 - "Chrome Extension Popup Logic"
Cohesion: 0.10
Nodes (21): detectFromTabUrl(), feedback, init(), npBox, npNext, npPlay, npPrev, npTitle (+13 more)

### Community 34 - "Mobile Playback Queue"
Cohesion: 0.09
Nodes (19): clear, clearUpcoming, currentId, enqueue, _ids, _index, insertNext, isEmpty (+11 more)

### Community 35 - "Audio Vocal-Cadence Analysis"
Cohesion: 0.26
Nodes (19): analyzeAudioUrlCadence(), applyBiquadInPlace(), buildCueCadenceFromEnvelope(), buildSongCadenceMap(), computeVocalEnvelopeFromChannels(), _envelopeCache, makeBiquadCoeffs(), buildWordSchedule() (+11 more)

### Community 38 - "Mobile AudioService Media Session"
Cohesion: 0.10
Nodes (15): controlsFor, LyricStageAudioHandler, nowPlaying, onNotificationDeleted, onTaskRemoved, pause, play, player (+7 more)

### Community 39 - "Mobile Sync & Language Tests"
Cohesion: 0.13
Nodes (7): harness, main, repo, sync, main, main, main

### Community 40 - "Server Auth & Setup Tests"
Cohesion: 0.19
Nodes (5): tmpDir, ROOT_DIR, root, here, root

### Community 41 - "Server Runtime Configuration"
Cohesion: 0.10
Nodes (20): atomicWriteJson(), CLIENT_DIST_DIR, DATA_DIR, DEFAULT_PORT, DEFAULT_SETTINGS, __dirname, GEMINI_MODELS, getLanguageInfo() (+12 more)

### Community 42 - "AI Stem Separator & Exporter"
Cohesion: 0.21
Nodes (18): _activeJobs, candidateDemucsBinaries(), DEFAULT_STEM_MODEL, detectStemEngine(), findDemucsStemOutputs(), getStemJob(), parseDemucsProgress(), removeSongStemFiles() (+10 more)

### Community 43 - "Cloud Server Paramiko Deployer"
Cohesion: 0.18
Nodes (6): ensure_remote_dir(), load_creds_from_profile(), load_json_safe(), main(), php_str(), save_json_atomic()

### Community 44 - "Mobile Queue & Feature Tests"
Cohesion: 0.11
Nodes (11): artist, createdAt, cues, id, main, _makeSong, playCount, title (+3 more)

### Community 45 - "Mobile Lyric Auto-Scroller"
Cohesion: 0.11
Nodes (12): alignment, controller, focus, keyFor, _keys, _lastIndex, LyricAutoScroller, _move (+4 more)

### Community 46 - "Electron Main Window & Tray"
Cohesion: 0.20
Nodes (17): { app, BrowserWindow, Menu, Tray, nativeImage, shell, ipcMain, dialog, Notification }, createMainWindow(), createSystemTray(), ensureEmbeddedServer(), focusMainWindow(), fs, gotLock, isServerHealthy() (+9 more)

### Community 47 - "Mobile Karaoke Timing Tests"
Cohesion: 0.14
Nodes (7): main, schedule, cue, main, main, block, main

### Community 49 - "Mobile Karaoke Line & Cover UI"
Cohesion: 0.12
Nodes (13): KaraokeSchedule, build, fontSize, glowColor, isActive, isPast, KaraokeLine, litColor (+5 more)

### Community 50 - "Root NPM Package Metadata"
Cohesion: 0.15
Nodes (16): description, devDependencies, electron-builder@^26.18.0, lucide-react@^0.511.0, react@^19.1.0, react-dom@^19.1.0, vite@^6.3.5, @vitejs/plugin-react@^4.5.2 (+8 more)

### Community 51 - "Client Karaoke Stage & Lines"
Cohesion: 0.23
Nodes (11): KaraokeLine(), CountdownDots(), GenerativeCover(), KaraokeStage(), TimingBadge(), MoodPopover(), PARTICLE_MODES, VISUALIZER_STYLES (+3 more)

### Community 52 - "Vite & Dev Sync Scripts"
Cohesion: 0.13
Nodes (9): __dirname, client, __dirname, rootDir, server, viteBin, DIRECT_COPY, ROOT (+1 more)

### Community 53 - "Mobile App & Screen States"
Cohesion: 0.19
Nodes (12): LyricStageApp, _LyricStageAppState, AddSongSheet, _AddSongSheetState, EditSongScreen, _EditSongScreenState, HomeScreen, _HomeScreenState (+4 more)

### Community 54 - "Extension Subtitle Parser"
Cohesion: 0.29
Nodes (14): canonicalKey(), cleanSegmentText(), collapseKaraokeSteps(), decodeXmlEntities(), deduplicateShadowStacks(), detectPalette(), extractEventRuns(), hexLuminance() (+6 more)

### Community 55 - "Client Audio-Reactive Engine"
Cohesion: 0.26
Nodes (3): App(), AudioReactiveEngine, isTrackCached()

### Community 56 - "Client Poster & Video Export UI"
Cohesion: 0.25
Nodes (11): PosterModal(), ASPECT_OPTIONS, labelForTrack(), VideoExportModal(), resolveTrackText(), drawRoundedImage(), loadImage(), POSTER_FORMATS (+3 more)

### Community 57 - "CRX3 Extension Packager"
Cohesion: 0.22
Nodes (12): buildCrx3Buffer(), buildZipBuffer(), collectExtensionFiles(), computeExtensionIdFromPublicKeyDer(), crc32(), CRC32_TABLE, __dirname, encodePbBytes() (+4 more)

### Community 58 - "Google OAuth & Account Bundle"
Cohesion: 0.25
Nodes (13): applyAccountBundleToSettings(), base64Url(), cleanupExpiredOAuth(), completeGoogleAuthCallback(), createGoogleAuthStart(), fetchServerAuthConfig(), loginWithDirectToken(), loginWithPassword() (+5 more)

### Community 59 - "Client Sing & Record Studio"
Cohesion: 0.31
Nodes (11): RecordStudioModal(), findActiveCueIndex(), DEFAULT_MIC_LATENCY_MS, detectClapLatencyMs(), encodeWavArrayBuffer(), encodeWavFromAudioBuffer(), MIC_LATENCY_STORAGE_KEY, readStoredLatencyMs() (+3 more)

### Community 60 - "Mobile Cover & Scroller Tests"
Cohesion: 0.15
Nodes (8): SongRecord, build, radius, repo, size, song, harness, main

### Community 61 - "NPM Build & Packaging Scripts"
Cohesion: 0.15
Nodes (13): scripts, build, build:desktop, build:desktop:portable, build:extension, desktop, dev, dev:client (+5 more)

### Community 63 - "Client Audio DSP Studio Drawer"
Cohesion: 0.26
Nodes (7): AudioStudioDrawer(), autoCorrelate(), buildImpulseResponse(), EQ_BANDS, EQ_PRESETS, MicPitchMonitor, NOTE_NAMES

### Community 64 - "Client Mood Canvas & TV Cast"
Cohesion: 0.26
Nodes (8): createParticles(), hexToRgb(), MoodStageCanvas(), DEFAULT_MOOD, trackLabel(), TvCastStage(), pathname, searchMode

### Community 65 - "Subtitle Format Exporters"
Cohesion: 0.32
Nodes (11): exportSongAss(), exportSongEnhancedLrc(), exportSongVtt(), formatAssTime(), formatVttTime(), hexToAssBgr(), parseClockToMs(), parseLrcContent() (+3 more)

### Community 66 - "QR Code Matrix Encoder"
Cohesion: 0.31
Nodes (10): encodeQrMatrix(), formatBits(), GF_EXP, GF_LOG, gfMul(), maskCondition(), rsGenerator(), rsRemainder() (+2 more)

### Community 67 - "Local Music Folder Matcher"
Cohesion: 0.36
Nodes (10): AUDIO_EXT_PRIORITY, buildMusicFilename(), findMatchingAudioInMusicFolder(), getRootMusicDir(), listAllMusicFolderFiles(), listAudioFilesInDir(), MUSIC_MIME_BY_EXT, normalizeMatchText() (+2 more)

### Community 68 - "Extension Background Service"
Cohesion: 0.40
Nodes (9): checkServer(), focusOrOpenLyricStage(), getPrefs(), getRemoteState(), isValidAudioMagic(), sendRemoteCommand(), sendTrackToLyricStage(), setBadge() (+1 more)

### Community 69 - "Client Mood Preset Engine"
Cohesion: 0.36
Nodes (8): clonePreset(), hexToRgba(), inferMood(), isValidHex(), KEYWORD_WEIGHTS, listMoodPresets(), mergeAiMood(), MOOD_PRESETS

### Community 70 - "Bundled FFmpeg & Express Deps"
Cohesion: 0.25
Nodes (8): resolveBundledFfmpeg(), dependencies, express@^5.1.0, ffmpeg-static@^5.3.0, multer@^2.0.1, express, ffmpeg-static, multer

### Community 71 - "Mobile AES-GCM Crypto Vault"
Cohesion: 0.25
Nodes (5): CryptoVault, decryptEnvelope, defaultIterations, encryptEnvelope, _randomBytes

### Community 72 - "Desktop Launcher Script"
Cohesion: 0.36
Nodes (7): __dirname, distIndex, findDesktopBrowser(), isServerUp(), main(), rootDir, runBuildIfNeeded()

### Community 73 - "Cover Color Mood Extractor"
Cohesion: 0.43
Nodes (6): buildEffectiveMood(), cache, extractCoverColors(), hexToRgba(), hslToHex(), rgbToHsl()

### Community 74 - "Mobile Library Sort Modes"
Cohesion: 0.29
Nodes (4): label, LibrarySortMode, list, sortSongsView

### Community 75 - "Extension Word Karaoke Timing"
Cohesion: 0.43
Nodes (4): buildWordSchedule(), computeWordWeight(), interpolateBeatTime(), tokenizeLines()

### Community 76 - "Extension YouTube Track Selector"
Cohesion: 0.52
Nodes (5): getTrackName(), isAutoGeneratedTrack(), normalizeTrack(), pickPreferredFromPool(), selectSourceTrack()

### Community 77 - "Extension YouTube Content Pill"
Cohesion: 0.67
Nodes (5): detectTrack(), handleSendClick(), refresh(), removePill(), renderPill()

### Community 78 - "Dart Analyzer & Lint Rules"
Cohesion: 0.33
Nodes (5): analyzer, exclude, include, linter, rules

### Community 79 - "Server Vocal-Cadence Refiner"
Cohesion: 0.53
Nodes (4): estimateCueSyllables(), execFileAsync, extractAudioVocalEnvelope(), refineCuesWithAudioCadence()

### Community 80 - "Client Non-Interactive YouTube Player"
Cohesion: 0.70
Nodes (4): loadYouTubeApi(), lockIframeNonInteractive(), stripNativeYouTubeCaptions(), YouTubePlayer

### Community 83 - "Encrypted Vault & Sync Architecture"
Cohesion: 0.50
Nodes (4): AES-256-GCM Encrypted Key Vault (ls-vault-v1), Dual-Channel Bidirectional Sync Engine, Deterministic LWW + Tombstone Merge, Encrypted Cloud Setup Code (ls-setup-v1)

### Community 84 - "Web App SVG Icon"
Cohesion: 0.67
Nodes (4): LyricStage App Icon SVG (512x512), Four Rounded Equalizer Bars, Accent Linear Gradient (lacc: #ff6eb4 to #8b5cf6), Background Linear Gradient (lbg: #241029 to #0b0510)

### Community 85 - "Electron Preload IPC Bridge"
Cohesion: 0.50
Nodes (3): { contextBridge, ipcRenderer }, electron@^45.6.1, electron

### Community 86 - "Android MDPI Launcher Icon"
Cohesion: 0.67
Nodes (4): Five-Bar Symmetrical White Audio Waveform Motif, Rounded-Square Pink-to-Purple Gradient with Burnt-Orange Right Stripe, Android MDPI Launcher Icon (ic_launcher.png), LyricStage Audio App Visual Identity

### Community 87 - "Project Guides & Handoff Docs"
Cohesion: 0.67
Nodes (3): AGENTS Guide, LyricStage v2.6.3 Handoff State, LyricStage Rules & Conventions

### Community 89 - "Desktop App PNG Icon"
Cohesion: 0.67
Nodes (3): LyricStage Desktop App Icon (rounded square pink-to-purple gradient with 5 white vertical waveform bars), Pink-to-Purple Gradient Rounded-Square Background, Five White Vertical Audio Waveform / Equalizer Bars

### Community 90 - "Extension 128px PNG Icon"
Cohesion: 0.67
Nodes (3): LyricStage Extension Icon (128x128), Pink-to-Purple Rounded Square Gradient Background, Five-Bar Audio Waveform / Equalizer Motif

### Community 91 - "Extension 16px PNG Icon"
Cohesion: 0.67
Nodes (3): LyricStage Extension Icon (16x16), Pink-to-Purple Gradient Rounded Square, White Centered Stepped Sparkle Emblem

### Community 92 - "Extension 48px PNG Icon"
Cohesion: 0.67
Nodes (3): LyricStage Extension Icon (48x48), Audio Waveform Equalizer Motif, Pink-to-Purple Gradient Brand Palette

### Community 95 - "Android HDPI Launcher Icon"
Cohesion: 1.00
Nodes (3): Android HDPI App Launcher Icon, Audio Waveform Five-Bar Motif, Pink-Purple Gradient and Orange Split Background

### Community 96 - "Android XHDPI Launcher Icon"
Cohesion: 0.67
Nodes (3): LyricStage Android XHDPI Launcher Icon, Five-Bar Audio Waveform Motif, Pink-to-Purple Gradient with Burnt-Orange Stripe

### Community 97 - "Android XXHDPI Launcher Icon"
Cohesion: 0.67
Nodes (3): Audio Waveform Equalizer Bars, Android XXHDPI Launcher Icon (ic_launcher.png), Pink-to-Purple Gradient Background with Right Accent Stripe

### Community 98 - "Android XXXHDPI Launcher Icon"
Cohesion: 0.67
Nodes (3): LyricStage Android Launcher Icon (xxxhdpi), Pink-to-Purple Gradient with Orange Right Stripe, Five-Bar Audio Waveform Motif

## Knowledge Gaps
- **1046 isolated node(s):** `audio`, `_repo`, `_sync`, `_player`, `_ready` (+1041 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1392 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **35 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `LibraryRepository` connect `Mobile App Bootstrap & Root` to `Mobile Player Controller`, `Mobile Sync Manager`, `Mobile Home Screen & Queue`, `Mobile Sync & Language Tests`, `Mobile Library Repository`, `Mobile Add Song Sheet`, `Mobile Edit & Tap-Sync Screen`, `Mobile Phone Music Scanner`, `Mobile Cover & Scroller Tests`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **What connects `audio`, `_repo`, `_sync` to the rest of the system?**
  _1046 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Mobile Player Controller` be split into smaller, more focused modules?**
  _Cohesion score 0.016 - nodes in this community are weakly interconnected._
- **Why does `UpdateDownloadService` connect `Android Update Download Service` to `Android Update Network Transport`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Should `Mobile Karaoke Timing Schedule` be split into smaller, more focused modules?**
  _Cohesion score 0.0196078431372549 - nodes in this community are weakly interconnected._
- **Why does `SyncManager` connect `Mobile App Bootstrap & Root` to `Mobile Player Controller`, `Mobile Sync Manager`, `Mobile Home Screen & Queue`, `Mobile Sync & Language Tests`, `Mobile Add Song Sheet`, `Mobile Sync Settings Screen`, `Mobile Pairing Onboarding Screen`, `Mobile Phone Music Scanner`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **Should `Mobile Sync Manager` be split into smaller, more focused modules?**
  _Cohesion score 0.02 - nodes in this community are weakly interconnected._