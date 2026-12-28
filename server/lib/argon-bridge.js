import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const ARGON_PROTOCOL_VERSION = '1.0';
export const ARGON_APP_ID = 'lyric-stage';
export const ARGON_DISPLAY_NAME = 'LyricStage';
export const ARGON_DESCRIPTION =
  'Mood-adaptive karaoke, synced lyrics, and musical notes studio for playing, importing (YouTube, Suno, local audio), searching, syncing, translating, and controlling every UI panel, audio DSP effect, and library action.';
export const ARGON_WINDOW_TITLE_HINT = 'LyricStage';
export const ARGON_CLI_ARGS = [
  '--argon-cmd',
  '{command}',
  '--argon-args',
  '{args_json}',
  '--argon-focus',
];

const PANEL_ENUM = [
  'settings',
  'add_song',
  'edit_song',
  'audio_studio',
  'queue',
  'insights',
  'poster',
  'record_studio',
  'video_export',
  'tv_cast',
  'stats',
  'command_palette',
  'mood_picker',
  'sidebar',
  'focus_mode',
  'all',
];

const SAFE_SETTINGS_KEYS = new Set([
  'model',
  'autoSyncOnImport',
  'lyricsEnginePolicy',
  'protectManualLyrics',
  'autoMoodWithAi',
  'autoPhoneticOnForeign',
  'defaultViewMode',
  'defaultStageDisplayMode',
  'defaultLyricTrack',
  'secondaryLyricTrack',
  'customLang',
  'autoTranslateOnImport',
  'autoTranslateLang',
  'subtitleBackdrop',
  'fontScale',
  'reducedMotion',
  'lowEndMode',
  'useCoverPalette',
  'autoMirrorMusicFolder',
]);

export const ARGON_COMMANDS = [
  // ── 1. Utility & Window ──────────────────────────────────────────────────
  {
    name: 'focus_window',
    description: 'Restore, unminimize, and bring the LyricStage main window to the foreground.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_status',
    description:
      'Get full live LyricStage state: now-playing track, playback position, active lyric line, volume, DSP, library counts, and any active background tasks.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'cancel_task',
    description:
      'Immediately cancel any active background task (such as library lyrics rescan or an in-progress URL import) without corrupting existing songs.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'toggle_fullscreen',
    description: 'Enter, exit, or toggle fullscreen mode in LyricStage.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', description: 'True to enter fullscreen, false to exit; omit to toggle.' },
      },
    },
  },

  // ── 2. UI Navigation, Modals & Panels ────────────────────────────────────
  {
    name: 'set_panel',
    description:
      'Open, close, or toggle any modal, drawer, or UI panel in LyricStage (settings, add_song, edit_song, audio_studio, queue, insights, poster, record_studio, video_export, tv_cast, stats, command_palette, mood_picker, sidebar, focus_mode, or all to close every modal).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        panel: {
          type: 'string',
          enum: PANEL_ENUM,
          description: 'Which panel, modal, or drawer to control.',
        },
        action: {
          type: 'string',
          enum: ['open', 'close', 'toggle'],
          description: 'Action to perform (default "open").',
        },
      },
      required: ['panel'],
    },
  },
  {
    name: 'select_song',
    description: 'Select and view a song on the stage by songId or query (optionally starting playback).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title or artist query.' },
        play: { type: 'boolean', description: 'Whether to also start playing the song (default false).' },
      },
    },
  },
  {
    name: 'set_display_mode',
    description:
      'Switch LyricStage stage display mode (lyrics/notes/both), layout view (stage/subtitle), lyric language tracks, sheet music view (staff/bars), or instrument guide (sheet/piano/guitar/ukulele/bass/violin).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        stageMode: { type: 'string', enum: ['lyrics', 'notes', 'both'], description: 'Stage content display mode.' },
        viewMode: { type: 'string', enum: ['stage', 'subtitle'], description: 'Layout view mode.' },
        primaryTrack: { type: 'string', description: 'Primary lyric track (original, english, phonetic, or lang:<code>).' },
        secondaryTrack: { type: 'string', description: 'Secondary dual-line track (none, original, english, phonetic, or lang:<code>).' },
        notesView: { type: 'string', enum: ['staff', 'bars'], description: 'Musical notes renderer: 5-line sheet staff or pitch bars.' },
        instrument: {
          type: 'string',
          enum: ['sheet', 'piano', 'guitar', 'ukulele', 'bass', 'violin'],
          description: 'Instrument learning studio mode.',
        },
      },
    },
  },

  // ── 3. Playback, Queue & Practice Controls ───────────────────────────────
  {
    name: 'play_song',
    description: 'Play a song in LyricStage by its exact songId or by searching title/artist with query.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID from list_songs or search_lyrics.' },
        query: { type: 'string', description: 'Song title or artist search query if songId is not known.' },
        startSec: { type: 'number', description: 'Optional start position in seconds.' },
      },
    },
  },
  {
    name: 'playback_control',
    description: 'Control media playback in LyricStage (play, pause, toggle, next, prev).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['play', 'pause', 'toggle', 'next', 'prev'],
          description: 'Playback transport action to perform.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'seek',
    description: 'Seek the currently playing song to an absolute timestamp (seconds) or relative offset (deltaSec, e.g. +10 or -10).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        seconds: { type: 'number', description: 'Absolute playback position in seconds (>= 0).' },
        deltaSec: { type: 'number', description: 'Relative seek offset in seconds (e.g. 10 or -10).' },
      },
    },
  },
  {
    name: 'set_volume',
    description: 'Set playback volume (0-100 or 0.0-1.0) and/or mute state.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        volume: { type: 'number', description: 'Volume level (0 to 100, or 0.0 to 1.0).' },
        muted: { type: 'boolean', description: 'Whether to mute or unmute playback.' },
      },
    },
  },
  {
    name: 'set_playback_modes',
    description: 'Configure shuffle, repeat mode, Auto-DJ radio, playback speed (0.5x-2.0x), and pitch/key shift (-6 to +6 semitones).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        shuffle: { type: 'boolean', description: 'Enable or disable shuffle.' },
        repeatMode: { type: 'string', enum: ['off', 'all', 'one'], description: 'Repeat mode.' },
        autoDj: { type: 'boolean', description: 'Enable or disable Auto-DJ mood/BPM radio.' },
        playbackRate: { type: 'number', description: 'Playback speed multiplier (0.5 to 2.0, e.g. 0.75 for slow practice).' },
        pitchSemitones: { type: 'number', description: 'Key/pitch shift in semitones (-6 to +6).' },
      },
    },
  },
  {
    name: 'set_practice_loop',
    description: 'Set or clear an A-B practice loop on the current song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['set_a', 'set_b', 'set_range', 'clear'],
          description: 'Loop action: mark A at current time, mark B at current time, set exact startSec/endSec range, or clear.',
        },
        startSec: { type: 'number', description: 'Loop start in seconds (for set_range or set_a).' },
        endSec: { type: 'number', description: 'Loop end in seconds (for set_range or set_b).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_sleep_timer',
    description: 'Set or cancel the playback sleep timer (off, timed in minutes, or stop at end of current song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['off', 'timed', 'end'], description: 'Sleep timer mode.' },
        minutes: { type: 'number', description: 'Duration in minutes when mode is "timed" (e.g. 15, 30, 60).' },
      },
      required: ['mode'],
    },
  },
  {
    name: 'adjust_sync_offset',
    description: 'Nudge or set the lyric sync offset (in milliseconds) for the active song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        deltaMs: { type: 'number', description: 'Relative offset adjustment in milliseconds (e.g. -250 or +250).' },
        offsetMs: { type: 'number', description: 'Exact offset in milliseconds (-15000 to +15000).' },
      },
    },
  },
  {
    name: 'manage_queue',
    description: 'Add a song to Play Next, append to Up Next queue, or clear upcoming queue.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['play_next', 'add', 'clear'], description: 'Queue action.' },
        songId: { type: 'string', description: 'Song ID (for play_next or add).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
      required: ['action'],
    },
  },

  // ── 4. Audio Studio & DSP ────────────────────────────────────────────────
  {
    name: 'set_vocal_remover',
    description: 'Adjust the real-time karaoke vocal remover amount (0-100), AI stem mode (original/instrumental/vocals), or guide vocals blend (0-100).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Vocal removal intensity from 0 to 100 (or 0.0 to 1.0).' },
        stemMode: { type: 'string', enum: ['original', 'mix', 'instrumental', 'vocals'], description: 'AI stem playback mode.' },
        guideVocals: { type: 'number', description: 'Guide vocals blend level from 0 to 100 (when in instrumental stem mode).' },
      },
    },
  },
  {
    name: 'set_audio_dsp',
    description: 'Control Audio Studio DSP effects: EQ preset, reverb, stereo stage width, loudness normalizer, crossfade, and smart outro silence trim.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        eqPreset: { type: 'string', enum: ['flat', 'bass', 'vocal', 'warm', 'bright', 'club'], description: '5-band EQ preset.' },
        reverbMix: { type: 'number', description: 'Reverb mix (0 to 100 or 0.0 to 1.0).' },
        stereoWidth: { type: 'number', description: 'Stereo stage width percentage (0 to 160).' },
        loudnessNorm: { type: 'boolean', description: 'Enable/disable auto-level loudness normalizer.' },
        crossfadeSec: { type: 'number', description: 'Track transition crossfade duration in seconds (0, 2, 4, or 6).' },
        smartSilenceTrim: { type: 'boolean', description: 'Enable/disable smart trailing outro silence trim.' },
      },
    },
  },
  {
    name: 'separate_stems',
    description: 'Start local AI Demucs vocal/instrumental stem separation for a song (defaults to the currently playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },

  // ── 5. AI Lyrics, Languages, Notes, Mood & Insights ──────────────────────
  {
    name: 'translate_song',
    description:
      'Generate a new language translation (e.g. English, Arabic, French, Spanish, Japanese, Korean, German, etc.) or phonetic sing-along track for a song and display it live.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        mode: {
          type: 'string',
          enum: ['english', 'phonetic', 'translate'],
          description: 'Track mode: "english", "phonetic" (sounds-like), or "translate" (any language via targetLang).',
        },
        targetLang: {
          type: 'string',
          description: 'Target language code (e.g. en, ar, fr, es, de, ja, ko, pt, it, tr, ru, hi, zh-Hans).',
        },
        force: { type: 'boolean', description: 'Force regenerate even if cached (default false).' },
        display: { type: 'boolean', description: 'Immediately switch the stage to show the generated track (default true).' },
      },
    },
  },
  {
    name: 'sync_song_lyrics',
    description: 'Run Gemini AI lyric, word-level timing, and musical note sync on a song (defaults to the active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'generate_song_notes',
    description: 'Generate AI-synced musical notes, chords, key, and BPM for a song (defaults to the active/playing song) and optionally switch to Notes mode.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        showNotes: { type: 'boolean', description: 'Switch stage display to "both" or "notes" once generated (default true).' },
      },
    },
  },
  {
    name: 'auto_align_song',
    description: 'Run free variable-tempo acoustic timing lock on a song to align lyrics tightly to real vocals (defaults to active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'fetch_song_lyrics',
    description: 'Fetch synced lyrics from embedded tags or lyric databases for a song (defaults to active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'get_song_insights',
    description: 'Generate or retrieve AI song insights (meaning, story, themes, mood) for a song (defaults to active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        openModal: { type: 'boolean', description: 'Also open the Insights modal in the UI (default true).' },
      },
    },
  },
  {
    name: 'set_song_mood',
    description: 'Change a song’s visual mood backdrop by applying a preset (e.g. midnight, neon, sunset, cyber, velvet) or generating a custom AI mood theme.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        presetId: { type: 'string', description: 'Mood preset ID or name.' },
        useAi: { type: 'boolean', description: 'Generate a custom AI mood theme for this song.' },
      },
    },
  },

  // ── 6. Library, Search, Favorites & Playlists ────────────────────────────
  {
    name: 'list_songs',
    description: 'List songs in the LyricStage library, optionally filtered by query, playlistId, or favoritesOnly.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional filter matching title, artist, mood, or tags.' },
        playlistId: { type: 'string', description: 'Optional playlist ID to filter songs.' },
        favoritesOnly: { type: 'boolean', description: 'Return only favorited songs.' },
        limit: { type: 'number', description: 'Maximum songs to return (default 25, max 100).' },
      },
    },
  },
  {
    name: 'search_lyrics',
    description: 'Search across all songs for matching lyrics, titles, or artists.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Lyric phrase, title, or artist to search for.' },
        limit: { type: 'number', description: 'Maximum matching songs to return (default 15, max 50).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'toggle_favorite',
    description: 'Mark or unmark a song as a favorite (defaults to the active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        favorite: { type: 'boolean', description: 'Explicit true/false; omit to toggle.' },
      },
    },
  },
  {
    name: 'edit_song_metadata',
    description: 'Update a song’s title, artist, style tags, BPM, or musical key (defaults to the active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (optional — defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        title: { type: 'string', description: 'New song title.' },
        artist: { type: 'string', description: 'New artist name.' },
        styleTags: { type: 'string', description: 'Comma-separated style/genre tags.' },
        bpm: { type: 'number', description: 'Tempo in BPM.' },
        musicalKey: { type: 'string', description: 'Musical key (e.g. C minor, F# major).' },
      },
    },
  },
  {
    name: 'list_playlists',
    description: 'List all playlists in the LyricStage library with their song counts.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'play_playlist',
    description: 'Load and start playing a playlist by playlistId or playlist name.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        playlistId: { type: 'string', description: 'Exact playlist ID.' },
        name: { type: 'string', description: 'Playlist name (case-insensitive substring match).' },
        shuffle: { type: 'boolean', description: 'Whether to shuffle the playlist.' },
      },
    },
  },
  {
    name: 'manage_playlist',
    description: 'Create a playlist, rename a playlist, or add/remove a song from a playlist.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'rename', 'add_song', 'remove_song'], description: 'Playlist action.' },
        playlistId: { type: 'string', description: 'Existing playlist ID (for rename, add_song, remove_song).' },
        name: { type: 'string', description: 'Playlist name (new name for create/rename, or lookup name for add_song/remove_song).' },
        songId: { type: 'string', description: 'Song ID to add/remove (defaults to active/playing song).' },
        songQuery: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'delete_playlist',
    description: 'Permanently delete a playlist by playlistId or name (songs in the library are kept).',
    risk: 'confirm',
    parameters: {
      type: 'object',
      properties: {
        playlistId: { type: 'string', description: 'Exact playlist ID to delete.' },
        name: { type: 'string', description: 'Playlist name if playlistId is omitted.' },
      },
    },
  },

  // ── 7. Import, Rescan, Settings & Cloud Sync ─────────────────────────────
  {
    name: 'import_url',
    description: 'Import a song from a YouTube or Suno URL into LyricStage with duplicate checking and optional AI lyric sync.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'YouTube or Suno song URL to import.' },
        autoSync: { type: 'boolean', description: 'Whether to run AI lyric & note sync after import (default true).' },
        playAfterImport: { type: 'boolean', description: 'Whether to start playing immediately after import (default false).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'import_pasted_lyrics',
    description: 'Create a new song in LyricStage directly from pasted lyrics text.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Song title.' },
        artist: { type: 'string', description: 'Artist name (optional).' },
        rawLyrics: { type: 'string', description: 'Full lyrics text.' },
        bpm: { type: 'number', description: 'Optional tempo in BPM.' },
      },
      required: ['title', 'rawLyrics'],
    },
  },
  {
    name: 'start_library_rescan',
    description: 'Start a background library lyrics rescan across songs (cancellable via cancel_task).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['outdated', 'all', 'ai_asr', 'missing'], description: 'Which songs to include (default outdated).' },
        mode: { type: 'string', enum: ['ai_full', 'free_smart', 'realign_only'], description: 'Upgrade mode (default ai_full).' },
        protectManual: { type: 'boolean', description: 'Skip manually edited or tap-synced songs (default true).' },
      },
    },
  },
  {
    name: 'get_settings',
    description: 'Read current non-secret LyricStage settings (model, default view/stage mode, default language, low-end mode, font scale, auto-translate, etc.).',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'update_settings',
    description: 'Update LyricStage settings live (e.g. lowEndMode, fontScale, reducedMotion, defaultViewMode, defaultStageDisplayMode, defaultLyricTrack, secondaryLyricTrack, customLang, autoSyncOnImport, autoTranslateOnImport, autoTranslateLang, model, useCoverPalette, subtitleBackdrop).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        lowEndMode: { type: 'boolean', description: 'Enable or disable Low-End PC Mode.' },
        fontScale: { type: 'number', description: 'Lyric font scale multiplier (0.7 to 1.6).' },
        reducedMotion: { type: 'boolean', description: 'Reduce visual animations.' },
        useCoverPalette: { type: 'boolean', description: 'Adapt backdrop colors to song cover art.' },
        defaultViewMode: { type: 'string', enum: ['stage', 'subtitle'], description: 'Default layout view.' },
        defaultStageDisplayMode: { type: 'string', enum: ['lyrics', 'notes', 'both'], description: 'Default stage display mode.' },
        defaultLyricTrack: { type: 'string', description: 'Default lyric track (original, english, phonetic, or lang:<code>).' },
        secondaryLyricTrack: { type: 'string', description: 'Default secondary lyric track.' },
        customLang: { type: 'string', description: 'Default custom translation language code.' },
        autoSyncOnImport: { type: 'boolean', description: 'Auto-run AI sync on new imports.' },
        autoTranslateOnImport: { type: 'boolean', description: 'Auto-translate newly added songs.' },
        autoTranslateLang: { type: 'string', description: 'Target language code for auto-translate on import.' },
        model: { type: 'string', description: 'Preferred Gemini model ID.' },
        subtitleBackdrop: { type: 'string', enum: ['none', 'subtle', 'solid'], description: 'Subtitle backdrop style.' },
        lyricsEnginePolicy: { type: 'string', enum: ['new_only', 'auto_upgrade_outdated'], description: 'Lyrics engine upgrade policy.' },
        protectManualLyrics: { type: 'boolean', description: 'Protect manually edited/tap-synced lyrics during rescans.' },
      },
    },
  },
  {
    name: 'trigger_sync',
    description: 'Trigger cloud, database, or Google Drive sync now.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['all', 'cloud', 'db', 'drive'], description: 'Which sync backend to run (default "all").' },
      },
    },
  },
  {
    name: 'get_library_health',
    description: 'Get library listening statistics, health report, outdated lyric counts, mood distribution, and duplicate groups.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'delete_song',
    description: 'Permanently delete a song and its local media files from the LyricStage library.',
    risk: 'confirm',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID to delete.' },
      },
      required: ['songId'],
    },
  },
];

const COMMAND_MAP = new Map(ARGON_COMMANDS.map((c) => [c.name, c]));

/**
 * Parse Argon cold-start CLI arguments from process.argv (or Electron second-instance argv).
 */
export function parseArgonCliArgs(argv = []) {
  const list = Array.isArray(argv) ? argv.map(String) : [];
  let command = '';
  let rawArgs = '';
  let focus = false;

  for (let i = 0; i < list.length; i++) {
    const tok = list[i];
    if (tok === '--argon-cmd' && i + 1 < list.length) {
      command = String(list[++i] || '').trim();
    } else if (tok.startsWith('--argon-cmd=')) {
      command = tok.slice('--argon-cmd='.length).trim();
    } else if (tok === '--argon-args' && i + 1 < list.length) {
      rawArgs = String(list[++i] || '');
    } else if (tok.startsWith('--argon-args=')) {
      rawArgs = tok.slice('--argon-args='.length);
    } else if (tok === '--argon-focus') {
      focus = true;
    } else if (tok.startsWith('--argon-focus=')) {
      const val = tok.slice('--argon-focus='.length).trim().toLowerCase();
      focus = val !== 'false' && val !== '0';
    }
  }

  if (!command) return null;

  let args = {};
  if (rawArgs.trim()) {
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        args = parsed;
      }
    } catch {
      const stripped = rawArgs.trim().replace(/^'+|'+$/g, '');
      try {
        const parsed2 = JSON.parse(stripped);
        if (parsed2 && typeof parsed2 === 'object' && !Array.isArray(parsed2)) {
          args = parsed2;
        }
      } catch {
        args = {};
      }
    }
  }

  return { command, args, focus };
}

export function resolveArgonAppsDir() {
  if (process.env.ARGON_APPS_DIR) {
    return path.resolve(process.env.ARGON_APPS_DIR);
  }
  const appData =
    process.env.APPDATA ||
    (process.platform === 'win32'
      ? path.join(os.homedir(), 'AppData', 'Roaming')
      : path.join(os.homedir(), '.config'));
  return path.join(appData, 'Argon', 'apps');
}

export function resolveArgonManifestPath() {
  return path.join(resolveArgonAppsDir(), `${ARGON_APP_ID}.json`);
}

function atomicWriteJson(filePath, data, { mode } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  const text = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, text, { encoding: 'utf8', ...(mode ? { mode } : {}) });
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

export function loadOrCreateArgonToken(dataDir) {
  const tokenPath = path.join(dataDir, 'argon-token.json');
  try {
    if (fs.existsSync(tokenPath)) {
      const parsed = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
      if (typeof parsed?.token === 'string' && /^[0-9a-f]{64}$/i.test(parsed.token)) {
        return parsed.token;
      }
    }
  } catch {
    // regenerate if corrupt
  }
  const token = crypto.randomBytes(32).toString('hex');
  atomicWriteJson(tokenPath, { token, createdAt: new Date().toISOString() }, { mode: 0o600 });
  return token;
}

function timingSafeBearerMatch(authHeader, expectedToken) {
  if (typeof authHeader !== 'string' || !expectedToken) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return false;
  const provided = match[1].trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function validateCommandArgs(cmdDef, rawArgs) {
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  if (typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, error: 'Field "args" must be a JSON object.' };
  }
  const schema = cmdDef?.parameters || {};
  const props = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const reqKey of required) {
    const val = args[reqKey];
    if (val === undefined || val === null || (typeof val === 'string' && !val.trim())) {
      return { ok: false, error: `Missing required argument "${reqKey}".` };
    }
  }

  for (const [key, val] of Object.entries(args)) {
    if (val === undefined || val === null) continue;
    const def = props[key];
    if (!def) continue;
    if (def.type === 'string' && typeof val !== 'string') {
      return { ok: false, error: `Argument "${key}" must be a string.` };
    }
    if (def.type === 'number' && (typeof val !== 'number' || !Number.isFinite(val))) {
      return { ok: false, error: `Argument "${key}" must be a finite number.` };
    }
    if (def.type === 'boolean' && typeof val !== 'boolean') {
      return { ok: false, error: `Argument "${key}" must be a boolean.` };
    }
    if (Array.isArray(def.enum) && !def.enum.includes(val)) {
      return {
        ok: false,
        error: `Argument "${key}" must be one of: ${def.enum.join(', ')}.`,
      };
    }
  }

  return { ok: true, args };
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('JSON body must be an object.'), { statusCode: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body.'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function findBestSongMatch(songs, { songId, query, fallbackSongId } = {}) {
  const idToUse = songId || (!query ? fallbackSongId : '');
  if (idToUse) {
    const exact = songs.find((s) => s.id === idToUse);
    if (exact) return exact;
    if (songId) return null;
  }
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;

  let match = songs.find((s) => String(s.title || '').trim().toLowerCase() === q);
  if (match) return match;

  match = songs.find((s) => String(s.title || '').trim().toLowerCase().startsWith(q));
  if (match) return match;

  match = songs.find((s) => `${s.title || ''} ${s.artist || ''}`.toLowerCase().includes(q));
  if (match) return match;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    match = songs.find((s) => {
      const hay = `${s.title || ''} ${s.artist || ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    if (match) return match;
  }
  return null;
}

function findPlaylistMatch(playlists, { playlistId, name }) {
  if (playlistId) {
    return playlists.find((p) => p.id === playlistId) || null;
  }
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  return (
    playlists.find((p) => String(p.name || '').trim().toLowerCase() === q) ||
    playlists.find((p) => String(p.name || '').trim().toLowerCase().includes(q)) ||
    null
  );
}

function summarizeSong(s) {
  return {
    id: s.id,
    title: s.title || 'Untitled',
    artist: s.artist || '',
    kind: s.kind || 'local',
    favorite: Boolean(s.favorite),
    durationSec: Number(s.durationSec) || 0,
    bpm: Number(s.bpm) || 0,
    musicalKey: s.musicalKey || '',
    mood: s.mood?.id || s.mood?.name || '',
    hasLyrics: Array.isArray(s.cues) && s.cues.length > 0,
    hasNotes: Array.isArray(s.noteCues) && s.noteCues.length > 0,
    isInstrumental: Boolean(s.isInstrumental),
    tracks: Object.keys(s.tracks || {}),
  };
}

export async function startArgonBridge(options = {}) {
  const {
    version = '0.0.0',
    dataDir,
    executablePath = process.execPath,
    focusWindow = () => false,
    getAppState = () => null,
    getAppPort = () => 4785,
    broadcastCommand = () => {},
    broadcastEvent = () => {},
    getSongs = () => [],
    getPlaylists = () => [],
    searchLyrics = () => [],
    getRescanStatus = () => ({ running: false }),
    cancelRescan = () => ({ running: false }),
    getActiveAiJobs = () => [],
    getSseClientCount = () => 0,
  } = options;

  if (!dataDir) {
    throw new Error('startArgonBridge requires dataDir');
  }

  const token = loadOrCreateArgonToken(dataDir);
  const manifestPath = resolveArgonManifestPath();
  const activeLocks = new Set();
  let activeImportController = null;
  let activeImportUrl = '';
  let lastManifest = null;
  let closed = false;

  const callLocalAppApi = async (apiPath, { method = 'POST', body = null, signal } = {}) => {
    const port = getAppPort();
    const url = `http://127.0.0.1:${port}${apiPath}`;
    const init = {
      method,
      headers: body !== null ? { 'Content-Type': 'application/json' } : {},
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    };
    const resp = await fetch(url, init);
    const data = await resp.json().catch(() => ({}));
    return { status: resp.status, ok: resp.ok, data };
  };

  const resolveTargetSong = (args) => {
    const songs = getSongs() || [];
    const activeId = getAppState()?.songId || '';
    return findBestSongMatch(songs, {
      songId: args.songId,
      query: args.query,
      fallbackSongId: activeId,
    });
  };

  async function executeCommand(commandName, rawArgs = {}, { focus = false } = {}) {
    const cmdDef = COMMAND_MAP.get(commandName);
    if (!cmdDef) {
      return {
        statusCode: 400,
        body: { ok: false, error: `Unknown command "${commandName}".` },
      };
    }

    const validated = validateCommandArgs(cmdDef, rawArgs);
    if (!validated.ok) {
      return {
        statusCode: 400,
        body: { ok: false, error: validated.error },
      };
    }
    const args = validated.args;

    if (focus) {
      try {
        await focusWindow();
      } catch {
        // non-fatal on headless/CLI runs
      }
    }

    try {
      switch (commandName) {
        // ── 1. Utility & Window ───────────────────────────────────────────
        case 'focus_window': {
          await focusWindow();
          return {
            statusCode: 200,
            body: { ok: true, message: 'Brought LyricStage to the foreground.', data: { focused: true } },
          };
        }

        case 'get_status': {
          const state = getAppState() || {};
          const songs = getSongs() || [];
          const playlists = getPlaylists() || [];
          const rescan = getRescanStatus() || { running: false };
          const aiJobs = Array.from(getActiveAiJobs() || []);
          const activeTasks = [];
          if (rescan.running) {
            activeTasks.push({
              type: 'library_rescan',
              processed: rescan.processed || 0,
              total: rescan.total || 0,
              currentTitle: rescan.currentTitle || '',
            });
          }
          if (activeImportController) {
            activeTasks.push({ type: 'import_url', url: activeImportUrl });
          }
          for (const songId of aiJobs) {
            activeTasks.push({ type: 'ai_sync', songId });
          }

          const nowPlaying = state.songId
            ? {
                songId: state.songId,
                title: state.title || '',
                artist: state.artist || '',
                isPlaying: Boolean(state.isPlaying),
                currentSec: Number(state.currentSec) || 0,
                durationSec: Number(state.durationSec) || 0,
                activeLine: state.activeLine || '',
                nextLine: state.nextLine || '',
                volume: typeof state.volume === 'number' ? state.volume : null,
                muted: Boolean(state.muted),
                vocalRemoval: typeof state.vocalRemoval === 'number' ? state.vocalRemoval : 0,
                stemMode: state.stemMode || 'original',
                shuffle: Boolean(state.shuffle),
                repeatMode: state.repeatMode || 'off',
              }
            : null;

          const summary = nowPlaying
            ? `${nowPlaying.isPlaying ? 'Playing' : 'Paused'} "${nowPlaying.title}"${nowPlaying.artist ? ` by ${nowPlaying.artist}` : ''}. Library has ${songs.length} songs.`
            : `LyricStage is idle with ${songs.length} songs and ${playlists.length} playlists.`;

          return {
            statusCode: 200,
            body: {
              ok: true,
              message: summary,
              data: {
                version,
                uiConnected: getSseClientCount() > 0,
                nowPlaying,
                library: { songCount: songs.length, playlistCount: playlists.length },
                activeTasks,
              },
            },
          };
        }

        case 'cancel_task': {
          const cancelled = [];
          const rescan = getRescanStatus() || { running: false };
          if (rescan.running) {
            cancelRescan();
            cancelled.push('library_rescan');
          }
          if (activeImportController) {
            try {
              activeImportController.abort();
            } catch {}
            activeImportController = null;
            activeImportUrl = '';
            activeLocks.delete('import_url');
            cancelled.push('import_url');
          }
          if (cancelled.length === 0) {
            return {
              statusCode: 200,
              body: { ok: true, message: 'No active background task is currently running.', data: { cancelled: [] } },
            };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: `Cancelled active task(s): ${cancelled.join(', ')}.`, data: { cancelled } },
          };
        }

        case 'toggle_fullscreen': {
          broadcastCommand({
            command: 'toggleFullscreen',
            enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                typeof args.enabled === 'boolean'
                  ? args.enabled
                    ? 'Entered fullscreen mode.'
                    : 'Exited fullscreen mode.'
                  : 'Toggled fullscreen mode.',
              data: { enabled: args.enabled ?? 'toggle' },
            },
          };
        }

        // ── 2. UI Navigation, Modals & Panels ─────────────────────────────
        case 'set_panel': {
          const action = args.action || 'open';
          broadcastCommand({ command: 'setPanel', panel: args.panel, action });
          const label = args.panel.replace(/_/g, ' ');
          const verb = action === 'close' ? 'Closed' : action === 'toggle' ? 'Toggled' : 'Opened';
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: args.panel === 'all' ? 'Closed all open panels and modals.' : `${verb} ${label}.`,
              data: { panel: args.panel, action },
            },
          };
        }

        case 'select_song': {
          const songs = getSongs() || [];
          if (!args.songId && !args.query) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "songId" or "query".' } };
          }
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'Song not found in library.' } };
          }
          if (args.play) {
            broadcastCommand({ command: 'playSong', songId: song.id, startSec: 0 });
          } else {
            broadcastCommand({ command: 'selectSong', songId: song.id });
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `${args.play ? 'Playing' : 'Opened'} "${song.title}".`,
              data: { song: summarizeSong(song), playing: Boolean(args.play) },
            },
          };
        }

        case 'set_display_mode': {
          const { stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument } = args;
          if (!stageMode && !viewMode && !primaryTrack && !secondaryTrack && !notesView && !instrument) {
            return {
              statusCode: 400,
              body: {
                ok: false,
                error: 'Provide at least one of: stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument.',
              },
            };
          }
          if (primaryTrack || secondaryTrack) {
            broadcastCommand({ command: 'setTrack', primary: primaryTrack, secondary: secondaryTrack });
          }
          if (stageMode || viewMode || notesView || instrument) {
            broadcastCommand({ command: 'setDisplayMode', stageMode, viewMode, notesView, instrument });
          }
          const parts = [];
          if (stageMode) parts.push(`stage mode: ${stageMode}`);
          if (viewMode) parts.push(`view: ${viewMode}`);
          if (primaryTrack) parts.push(`lyrics: ${primaryTrack}`);
          if (secondaryTrack) parts.push(`2nd line: ${secondaryTrack}`);
          if (notesView) parts.push(`notes view: ${notesView}`);
          if (instrument) parts.push(`instrument: ${instrument}`);
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Updated display (${parts.join(', ')}).`,
              data: { stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument },
            },
          };
        }

        // ── 3. Playback, Queue & Practice Controls ────────────────────────
        case 'play_song': {
          const songs = getSongs() || [];
          if (!args.songId && !args.query) {
            return { statusCode: 400, body: { ok: false, error: 'Provide either "songId" or "query" to play a song.' } };
          }
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) {
            return {
              statusCode: 404,
              body: {
                ok: false,
                error: args.songId
                  ? `Song with ID "${args.songId}" was not found.`
                  : `No song matching "${args.query}" was found in the library.`,
              },
            };
          }
          const startSec = Math.max(0, Number(args.startSec) || 0);
          broadcastCommand({ command: 'playSong', songId: song.id, startSec });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Playing "${song.title}"${song.artist ? ` by ${song.artist}` : ''}.`,
              data: { song: summarizeSong(song), startSec },
            },
          };
        }

        case 'playback_control': {
          const map = { play: 'play', pause: 'pause', toggle: 'togglePlay', next: 'next', prev: 'prev' };
          broadcastCommand({ command: map[args.action] });
          const labels = {
            play: 'Resumed playback.',
            pause: 'Paused playback.',
            toggle: 'Toggled playback.',
            next: 'Skipped to the next song.',
            prev: 'Returned to the previous song.',
          };
          return {
            statusCode: 200,
            body: { ok: true, message: labels[args.action], data: { action: args.action } },
          };
        }

        case 'seek': {
          if (args.seconds === undefined && args.deltaSec === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "seconds" or "deltaSec".' } };
          }
          let targetSec;
          if (typeof args.seconds === 'number') {
            targetSec = Math.max(0, args.seconds);
          } else {
            const cur = Number(getAppState()?.currentSec) || 0;
            targetSec = Math.max(0, cur + args.deltaSec);
          }
          broadcastCommand({ command: 'seek', sec: targetSec });
          return {
            statusCode: 200,
            body: { ok: true, message: `Seeked to ${Math.round(targetSec)} seconds.`, data: { seconds: targetSec } },
          };
        }

        case 'set_volume': {
          if (args.volume === undefined && args.muted === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "volume" and/or "muted".' } };
          }
          const changes = {};
          if (typeof args.volume === 'number') {
            const normalized =
              args.volume > 1 ? Math.min(100, Math.max(0, args.volume)) / 100 : Math.min(1, Math.max(0, args.volume));
            broadcastCommand({ command: 'setVolume', volume: normalized });
            changes.volume = Math.round(normalized * 100);
          }
          if (typeof args.muted === 'boolean') {
            broadcastCommand({ command: 'setMuted', muted: args.muted });
            changes.muted = args.muted;
          }
          const parts = [];
          if (changes.volume !== undefined) parts.push(`volume to ${changes.volume}%`);
          if (changes.muted !== undefined) parts.push(changes.muted ? 'muted' : 'unmuted');
          return {
            statusCode: 200,
            body: { ok: true, message: `Updated ${parts.join(' and ')}.`, data: changes },
          };
        }

        case 'set_playback_modes': {
          const { shuffle, repeatMode, autoDj, playbackRate, pitchSemitones } = args;
          if (
            shuffle === undefined &&
            repeatMode === undefined &&
            autoDj === undefined &&
            playbackRate === undefined &&
            pitchSemitones === undefined
          ) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide at least one of: shuffle, repeatMode, autoDj, playbackRate, pitchSemitones.' },
            };
          }
          const payload = { command: 'setPlaybackModes' };
          if (typeof shuffle === 'boolean') payload.shuffle = shuffle;
          if (typeof repeatMode === 'string') payload.repeatMode = repeatMode;
          if (typeof autoDj === 'boolean') payload.autoDj = autoDj;
          if (typeof playbackRate === 'number') payload.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate));
          if (typeof pitchSemitones === 'number') payload.pitchSemitones = Math.max(-6, Math.min(6, Math.round(pitchSemitones)));
          broadcastCommand(payload);
          return {
            statusCode: 200,
            body: { ok: true, message: 'Updated playback modes.', data: payload },
          };
        }

        case 'set_practice_loop': {
          broadcastCommand({
            command: 'setPracticeLoop',
            action: args.action,
            startSec: args.startSec,
            endSec: args.endSec,
          });
          const msg =
            args.action === 'clear'
              ? 'Cleared A-B practice loop.'
              : args.action === 'set_a'
                ? 'Set practice loop point A.'
                : args.action === 'set_b'
                  ? 'Set practice loop point B.'
                  : `Set practice loop from ${args.startSec ?? 0}s to ${args.endSec ?? 0}s.`;
          return {
            statusCode: 200,
            body: { ok: true, message: msg, data: args },
          };
        }

        case 'set_sleep_timer': {
          const minutes = args.mode === 'timed' ? Math.max(1, Math.min(240, Number(args.minutes) || 30)) : 0;
          broadcastCommand({ command: 'setSleepTimer', mode: args.mode, minutes });
          const msg =
            args.mode === 'off'
              ? 'Turned off sleep timer.'
              : args.mode === 'end'
                ? 'Sleep timer set to pause at the end of this song.'
                : `Sleep timer set for ${minutes} minutes.`;
          return {
            statusCode: 200,
            body: { ok: true, message: msg, data: { mode: args.mode, minutes } },
          };
        }

        case 'adjust_sync_offset': {
          if (args.deltaMs === undefined && args.offsetMs === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "deltaMs" or "offsetMs".' } };
          }
          if (typeof args.offsetMs === 'number') {
            broadcastCommand({ command: 'setOffset', offsetMs: Math.max(-15000, Math.min(15000, Math.round(args.offsetMs))) });
            return {
              statusCode: 200,
              body: { ok: true, message: `Set lyric sync offset to ${Math.round(args.offsetMs)}ms.`, data: { offsetMs: Math.round(args.offsetMs) } },
            };
          }
          broadcastCommand({ command: 'adjustOffset', delta: Math.round(args.deltaMs) });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Adjusted lyric sync offset by ${args.deltaMs >= 0 ? '+' : ''}${Math.round(args.deltaMs)}ms.`,
              data: { deltaMs: Math.round(args.deltaMs) },
            },
          };
        }

        case 'manage_queue': {
          if (args.action === 'clear') {
            broadcastCommand({ command: 'manageQueue', action: 'clear' });
            return { statusCode: 200, body: { ok: true, message: 'Cleared upcoming queue.', data: { action: 'clear' } } };
          }
          const songs = getSongs() || [];
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'Song not found to add to queue.' } };
          }
          broadcastCommand({ command: 'manageQueue', action: args.action, songId: song.id });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: args.action === 'play_next' ? `Queued "${song.title}" to play next.` : `Added "${song.title}" to the queue.`,
              data: { action: args.action, song: summarizeSong(song) },
            },
          };
        }

        // ── 4. Audio Studio & DSP ─────────────────────────────────────────
        case 'set_vocal_remover': {
          if (args.amount === undefined && args.stemMode === undefined && args.guideVocals === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "amount", "stemMode", and/or "guideVocals".' } };
          }
          const data = {};
          if (typeof args.amount === 'number') {
            const val = args.amount > 1 ? Math.min(100, Math.max(0, args.amount)) / 100 : Math.min(1, Math.max(0, args.amount));
            broadcastCommand({ command: 'setVocalRemoval', value: val });
            data.amount = Math.round(val * 100);
          }
          if (typeof args.stemMode === 'string') {
            const normalizedMode = args.stemMode === 'mix' ? 'original' : args.stemMode;
            broadcastCommand({ command: 'setStemMode', mode: normalizedMode });
            data.stemMode = normalizedMode;
          }
          if (typeof args.guideVocals === 'number') {
            const g = args.guideVocals > 1 ? Math.min(100, Math.max(0, args.guideVocals)) / 100 : Math.min(1, Math.max(0, args.guideVocals));
            broadcastCommand({ command: 'setAudioDsp', stemGuideLevel: g });
            data.guideVocals = Math.round(g * 100);
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: data.stemMode
                ? `Switched stem mode to ${data.stemMode}.`
                : `Updated vocal remover (${data.amount !== undefined ? `${data.amount}%` : `guide ${data.guideVocals}%`}).`,
              data,
            },
          };
        }

        case 'set_audio_dsp': {
          const { eqPreset, reverbMix, stereoWidth, loudnessNorm, crossfadeSec, smartSilenceTrim } = args;
          if (
            eqPreset === undefined &&
            reverbMix === undefined &&
            stereoWidth === undefined &&
            loudnessNorm === undefined &&
            crossfadeSec === undefined &&
            smartSilenceTrim === undefined
          ) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one DSP setting.' } };
          }
          const payload = { command: 'setAudioDsp' };
          if (typeof eqPreset === 'string') payload.eqPreset = eqPreset;
          if (typeof reverbMix === 'number') {
            payload.reverbMix = reverbMix > 1 ? Math.min(100, Math.max(0, reverbMix)) / 100 : Math.min(1, Math.max(0, reverbMix));
          }
          if (typeof stereoWidth === 'number') {
            payload.stereoWidth = stereoWidth > 2 ? Math.min(160, Math.max(0, stereoWidth)) / 100 : Math.min(1.6, Math.max(0, stereoWidth));
          }
          if (typeof loudnessNorm === 'boolean') payload.loudnessNorm = loudnessNorm;
          if (typeof crossfadeSec === 'number') payload.crossfadeSec = Math.max(0, Math.min(10, Math.round(crossfadeSec)));
          if (typeof smartSilenceTrim === 'boolean') payload.smartSilenceTrim = smartSilenceTrim;
          broadcastCommand(payload);
          return {
            statusCode: 200,
            body: { ok: true, message: 'Updated Audio Studio DSP settings.', data: payload },
          };
        }

        case 'separate_stems': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found for stem separation.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/stems/separate`, {
            method: 'POST',
            body: {},
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Could not start stem separation.' },
            };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: `Started AI stem separation for "${song.title}".`, data: resp.data },
          };
        }

        // ── 5. AI Lyrics, Languages, Notes, Mood & Insights ───────────────
        case 'translate_song': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found to translate.' } };
          }
          let mode = args.mode || '';
          const targetLang = String(args.targetLang || '').trim();
          if (!mode) {
            if (!targetLang || targetLang.toLowerCase() === 'en') mode = 'english';
            else mode = 'translate';
          }
          const lockKey = `transform:${song.id}:${mode}:${targetLang}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `Translation is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/transform`, {
              method: 'POST',
              body: {
                mode,
                targetLang: targetLang || (mode === 'english' ? 'en' : 'ar'),
                force: Boolean(args.force),
              },
            });
            if (!resp.ok || resp.data?.error) {
              return {
                statusCode: resp.status >= 400 ? resp.status : 500,
                body: { ok: false, error: resp.data?.error || 'Failed to generate language track.' },
              };
            }
            const trackKey = resp.data?.trackKey || (mode === 'phonetic' ? 'phonetic' : mode === 'english' ? 'english' : `lang:${targetLang || 'ar'}`);
            broadcastEvent('library_changed', { reason: 'argon_transform', songId: song.id, ts: Date.now() });
            if (args.display !== false) {
              broadcastCommand({ command: 'setTrack', primary: trackKey });
            }
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: `Generated ${trackKey} lyrics for "${song.title}"${args.display !== false ? ' and displayed them on stage' : ''}.`,
                data: {
                  songId: song.id,
                  title: song.title,
                  trackKey,
                  fromCache: Boolean(resp.data?.fromCache),
                },
              },
            };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'sync_song_lyrics': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'Song not found for AI lyric sync.' } };
          }
          const lockKey = `sync:${song.id}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `AI lyric sync is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/sync`, {
              method: 'POST',
              body: {},
            });
            if (!resp.ok || resp.data?.error) {
              return {
                statusCode: resp.status >= 400 ? resp.status : 500,
                body: { ok: false, error: resp.data?.error || 'AI lyric sync failed.' },
              };
            }
            broadcastEvent('library_changed', { reason: 'argon_sync', songId: song.id, ts: Date.now() });
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: `Synced lyrics and notes for "${song.title}".`,
                data: { song: resp.data?.song ? summarizeSong(resp.data.song) : summarizeSong(song) },
              },
            };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'generate_song_notes': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found to generate notes.' } };
          }
          const lockKey = `notes:${song.id}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `Note generation is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/generate-notes`, {
              method: 'POST',
              body: {},
            });
            if (!resp.ok || resp.data?.error) {
              return {
                statusCode: resp.status >= 400 ? resp.status : 500,
                body: { ok: false, error: resp.data?.error || 'Failed to generate musical notes.' },
              };
            }
            broadcastEvent('library_changed', { reason: 'argon_notes', songId: song.id, ts: Date.now() });
            if (args.showNotes !== false) {
              const hasLyrics = Array.isArray(song.cues) && song.cues.length > 0;
              broadcastCommand({ command: 'setDisplayMode', stageMode: hasLyrics ? 'both' : 'notes' });
            }
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: `Generated musical notes for "${song.title}".`,
                data: { song: resp.data?.song ? summarizeSong(resp.data.song) : summarizeSong(song) },
              },
            };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'auto_align_song': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found to auto-align.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/auto-align`, {
            method: 'POST',
            body: {},
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Auto-align failed.' },
            };
          }
          broadcastEvent('library_changed', { reason: 'argon_align', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `Auto-aligned lyric timing for "${song.title}".`, data: resp.data },
          };
        }

        case 'fetch_song_lyrics': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found to fetch lyrics.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/fetch-lyrics`, {
            method: 'POST',
            body: {},
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Could not fetch synced lyrics.' },
            };
          }
          broadcastEvent('library_changed', { reason: 'argon_fetch_lyrics', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `Fetched lyrics for "${song.title}".`, data: resp.data },
          };
        }

        case 'get_song_insights': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found for insights.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/insights`, {
            method: 'POST',
            body: {},
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Failed to generate song insights.' },
            };
          }
          broadcastEvent('library_changed', { reason: 'argon_insights', songId: song.id, ts: Date.now() });
          if (args.openModal !== false) {
            broadcastCommand({ command: 'setPanel', panel: 'insights', action: 'open' });
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Loaded AI insights for "${song.title}".`,
              data: { songId: song.id, insights: resp.data?.insights || resp.data?.song?.insights || null },
            },
          };
        }

        case 'set_song_mood': {
          const song = resolveTargetSong(args);
          if (!song) {
            return { statusCode: 404, body: { ok: false, error: 'No target song found to update mood.' } };
          }
          if (args.useAi) {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/mood/ai`, {
              method: 'POST',
              body: {},
            });
            if (!resp.ok || resp.data?.error) {
              return {
                statusCode: resp.status >= 400 ? resp.status : 500,
                body: { ok: false, error: resp.data?.error || 'AI mood generation failed.' },
              };
            }
            broadcastEvent('library_changed', { reason: 'argon_mood_ai', songId: song.id, ts: Date.now() });
            return {
              statusCode: 200,
              body: { ok: true, message: `Generated custom AI mood theme for "${song.title}".`, data: { mood: resp.data?.song?.mood } },
            };
          }
          if (!args.presetId) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "presetId" or set "useAi": true.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'PATCH',
            body: { moodPresetId: args.presetId },
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Failed to apply mood preset.' },
            };
          }
          broadcastEvent('library_changed', { reason: 'argon_mood_preset', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `Applied mood preset "${args.presetId}" to "${song.title}".`, data: { presetId: args.presetId } },
          };
        }

        // ── 6. Library, Search, Favorites & Playlists ─────────────────────
        case 'list_songs': {
          let songs = getSongs() || [];
          if (args.playlistId) {
            const pl = (getPlaylists() || []).find((p) => p.id === args.playlistId);
            if (!pl) return { statusCode: 404, body: { ok: false, error: `Playlist "${args.playlistId}" not found.` } };
            const idSet = new Set(pl.songIds || []);
            songs = songs.filter((s) => idSet.has(s.id));
          }
          if (args.favoritesOnly) {
            songs = songs.filter((s) => Boolean(s.favorite));
          }
          if (args.query) {
            const q = args.query.trim().toLowerCase();
            songs = songs.filter((s) =>
              `${s.title || ''} ${s.artist || ''} ${s.mood?.name || ''} ${(s.tags || []).join(' ')}`.toLowerCase().includes(q)
            );
          }
          const limit = Math.max(1, Math.min(100, Math.round(Number(args.limit) || 25)));
          const items = songs.slice(0, limit).map(summarizeSong);
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Found ${songs.length} song${songs.length === 1 ? '' : 's'}${args.query ? ` matching "${args.query}"` : ''}.`,
              data: { total: songs.length, songs: items },
            },
          };
        }

        case 'search_lyrics': {
          const limit = Math.max(1, Math.min(50, Math.round(Number(args.limit) || 15)));
          const matches = (searchLyrics(args.query) || []).slice(0, limit);
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Found ${matches.length} lyric match${matches.length === 1 ? '' : 'es'} for "${args.query}".`,
              data: { query: args.query, matches },
            },
          };
        }

        case 'toggle_favorite': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const nextFav = typeof args.favorite === 'boolean' ? args.favorite : !Boolean(song.favorite);
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'PATCH',
            body: { favorite: nextFav },
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update favorite.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_favorite', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `${nextFav ? 'Favorited' : 'Removed favorite from'} "${song.title}".`,
              data: { songId: song.id, favorite: nextFav },
            },
          };
        }

        case 'edit_song_metadata': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const patch = {};
          if (typeof args.title === 'string' && args.title.trim()) patch.title = args.title.trim();
          if (typeof args.artist === 'string') patch.artist = args.artist.trim();
          if (typeof args.styleTags === 'string') patch.styleTags = args.styleTags.trim();
          if (typeof args.bpm === 'number') patch.bpm = Math.round(args.bpm);
          if (typeof args.musicalKey === 'string') patch.musicalKey = args.musicalKey.trim();
          if (Object.keys(patch).length === 0) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one metadata field to update.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'PATCH',
            body: patch,
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update song metadata.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_edit_song', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `Updated metadata for "${patch.title || song.title}".`, data: { songId: song.id, patch } },
          };
        }

        case 'list_playlists': {
          const playlists = (getPlaylists() || []).map((p) => ({
            id: p.id,
            name: p.name,
            songCount: Array.isArray(p.songIds) ? p.songIds.length : 0,
          }));
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Found ${playlists.length} playlist${playlists.length === 1 ? '' : 's'}.`,
              data: { playlists },
            },
          };
        }

        case 'play_playlist': {
          const playlists = getPlaylists() || [];
          if (!args.playlistId && !args.name) {
            return { statusCode: 400, body: { ok: false, error: 'Provide either "playlistId" or "name".' } };
          }
          const pl = findPlaylistMatch(playlists, { playlistId: args.playlistId, name: args.name });
          if (!pl) return { statusCode: 404, body: { ok: false, error: 'Playlist not found.' } };
          if (!Array.isArray(pl.songIds) || pl.songIds.length === 0) {
            return { statusCode: 400, body: { ok: false, error: `Playlist "${pl.name}" is empty.` } };
          }
          broadcastCommand({
            command: 'playPlaylist',
            playlistId: pl.id,
            songIds: pl.songIds,
            shuffle: Boolean(args.shuffle),
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Playing playlist "${pl.name}" (${pl.songIds.length} songs).`,
              data: { playlistId: pl.id, name: pl.name, songCount: pl.songIds.length, shuffle: Boolean(args.shuffle) },
            },
          };
        }

        case 'manage_playlist': {
          const playlists = getPlaylists() || [];
          if (args.action === 'create') {
            if (!args.name || !args.name.trim()) {
              return { statusCode: 400, body: { ok: false, error: 'Provide "name" to create a playlist.' } };
            }
            const resp = await callLocalAppApi('/api/playlists', { method: 'POST', body: { name: args.name.trim() } });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not create playlist.' } };
            }
            broadcastEvent('library_changed', { reason: 'argon_playlist_create', ts: Date.now() });
            return { statusCode: 200, body: { ok: true, message: `Created playlist "${args.name.trim()}".`, data: resp.data } };
          }

          const pl = findPlaylistMatch(playlists, { playlistId: args.playlistId, name: args.action === 'rename' ? '' : args.name });
          if (!pl) {
            return { statusCode: 404, body: { ok: false, error: 'Target playlist not found.' } };
          }

          if (args.action === 'rename') {
            if (!args.name || !args.name.trim()) {
              return { statusCode: 400, body: { ok: false, error: 'Provide new "name" to rename playlist.' } };
            }
            const resp = await callLocalAppApi(`/api/playlists/${encodeURIComponent(pl.id)}`, {
              method: 'PATCH',
              body: { name: args.name.trim() },
            });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not rename playlist.' } };
            }
            broadcastEvent('library_changed', { reason: 'argon_playlist_rename', ts: Date.now() });
            return { statusCode: 200, body: { ok: true, message: `Renamed playlist to "${args.name.trim()}".`, data: resp.data } };
          }

          const song = resolveTargetSong({ songId: args.songId, query: args.songQuery });
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const hasSong = Array.isArray(pl.songIds) && pl.songIds.includes(song.id);
          if ((args.action === 'add_song' && hasSong) || (args.action === 'remove_song' && !hasSong)) {
            return {
              statusCode: 200,
              body: {
                ok: true,
                message:
                  args.action === 'add_song'
                    ? `"${song.title}" is already in "${pl.name}".`
                    : `"${song.title}" is not in "${pl.name}".`,
                data: { playlistId: pl.id, songId: song.id },
              },
            };
          }
          const resp = await callLocalAppApi(
            `/api/playlists/${encodeURIComponent(pl.id)}/songs/${encodeURIComponent(song.id)}`,
            { method: 'POST', body: {} }
          );
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update playlist.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_playlist_song', ts: Date.now() });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                args.action === 'add_song'
                  ? `Added "${song.title}" to "${pl.name}".`
                  : `Removed "${song.title}" from "${pl.name}".`,
              data: { playlistId: pl.id, songId: song.id },
            },
          };
        }

        case 'delete_playlist': {
          const playlists = getPlaylists() || [];
          const pl = findPlaylistMatch(playlists, { playlistId: args.playlistId, name: args.name });
          if (!pl) return { statusCode: 404, body: { ok: false, error: 'Playlist not found.' } };
          const resp = await callLocalAppApi(`/api/playlists/${encodeURIComponent(pl.id)}`, { method: 'DELETE' });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to delete playlist.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_playlist_delete', ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `Deleted playlist "${pl.name}".`, data: { deletedPlaylistId: pl.id, name: pl.name } },
          };
        }

        // ── 7. Import, Rescan, Settings & Cloud Sync ──────────────────────
        case 'import_url': {
          if (activeLocks.has('import_url')) {
            return {
              statusCode: 409,
              body: { ok: false, error: 'Another URL import is already in progress. Wait for it to finish or call cancel_task.' },
            };
          }
          const url = args.url.trim();
          if (!/^https?:\/\//i.test(url)) {
            return { statusCode: 400, body: { ok: false, error: 'Argument "url" must be a valid http(s) URL.' } };
          }
          activeLocks.add('import_url');
          const ac = new AbortController();
          activeImportController = ac;
          activeImportUrl = url;
          try {
            const resp = await callLocalAppApi('/api/extension/send', {
              method: 'POST',
              body: {
                url,
                autoSync: args.autoSync !== false,
                skipDuplicate: true,
                focusApp: Boolean(focus),
              },
              signal: ac.signal,
            });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to import URL.' } };
            }
            const song = resp.data?.song;
            if (args.playAfterImport && song?.id) {
              broadcastCommand({ command: 'playSong', songId: song.id, startSec: 0 });
            }
            const msg = resp.data?.skippedDuplicate
              ? `Already in library as "${song?.title || 'song'}".`
              : `Imported "${song?.title || url}" into LyricStage.`;
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: msg,
                data: { skippedDuplicate: Boolean(resp.data?.skippedDuplicate), song: song ? summarizeSong(song) : null },
              },
            };
          } catch (err) {
            if (err?.name === 'AbortError') {
              return { statusCode: 499, body: { ok: false, error: 'URL import was cancelled.' } };
            }
            throw err;
          } finally {
            activeLocks.delete('import_url');
            if (activeImportController === ac) {
              activeImportController = null;
              activeImportUrl = '';
            }
          }
        }

        case 'import_pasted_lyrics': {
          const resp = await callLocalAppApi('/api/songs/import/paste', {
            method: 'POST',
            body: {
              title: args.title.trim(),
              artist: (args.artist || '').trim(),
              rawLyrics: args.rawLyrics,
              ...(typeof args.bpm === 'number' ? { bpm: Math.round(args.bpm) } : {}),
            },
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to import pasted lyrics.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_paste_import', songId: resp.data?.song?.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Added "${resp.data?.song?.title || args.title}" from pasted lyrics.`,
              data: { song: resp.data?.song ? summarizeSong(resp.data.song) : null },
            },
          };
        }

        case 'start_library_rescan': {
          const resp = await callLocalAppApi('/api/library/rescan-lyrics', {
            method: 'POST',
            body: {
              scope: args.scope || 'outdated',
              mode: args.mode || 'ai_full',
              protectManual: args.protectManual !== false,
            },
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not start library rescan.' } };
          }
          const total = Number(resp.data?.total) || 0;
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: resp.data?.started ? `Started library lyrics rescan for ${total} songs.` : resp.data?.message || 'No songs needed rescanning.',
              data: resp.data,
            },
          };
        }

        case 'get_settings': {
          const resp = await callLocalAppApi('/api/settings', { method: 'GET' });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Failed to read settings.' } };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: 'Retrieved LyricStage settings.', data: resp.data },
          };
        }

        case 'update_settings': {
          const patch = {};
          for (const [k, v] of Object.entries(args)) {
            if (SAFE_SETTINGS_KEYS.has(k) && v !== undefined) {
              patch[k] = v;
            }
          }
          if (Object.keys(patch).length === 0) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one valid setting to update.' } };
          }
          const resp = await callLocalAppApi('/api/settings', { method: 'PUT', body: patch });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update settings.' } };
          }
          broadcastCommand({ command: 'settingsUpdated', patch });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Updated settings (${Object.keys(patch).join(', ')}).`,
              data: { updated: patch },
            },
          };
        }

        case 'trigger_sync': {
          const target = args.target || 'all';
          const pathMap = {
            all: '/api/sync/all',
            cloud: '/api/sync/cloud/now',
            db: '/api/sync/db/now',
            drive: '/api/sync/drive/now',
          };
          const resp = await callLocalAppApi(pathMap[target], { method: 'POST', body: {} });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Sync failed.' } };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: `Completed ${target} sync.`, data: resp.data },
          };
        }

        case 'get_library_health': {
          const resp = await callLocalAppApi('/api/library/health', { method: 'GET' });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Failed to read library health.' } };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: 'Retrieved library health and listening stats.', data: resp.data },
          };
        }

        case 'delete_song': {
          const songs = getSongs() || [];
          const song = songs.find((s) => s.id === args.songId);
          if (!song) return { statusCode: 404, body: { ok: false, error: `Song "${args.songId}" not found.` } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, { method: 'DELETE' });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to delete song.' } };
          }
          return {
            statusCode: 200,
            body: { ok: true, message: `Deleted "${song.title}" from LyricStage.`, data: { deletedSongId: song.id, title: song.title } },
          };
        }

        default:
          return { statusCode: 400, body: { ok: false, error: `Command "${commandName}" is not implemented.` } };
      }
    } catch (err) {
      return {
        statusCode: 500,
        body: { ok: false, error: err?.message || 'Internal error executing Argon command.' },
      };
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && pathname === '/argon/health') {
        return sendJson(res, 200, {
          ok: true,
          protocolVersion: ARGON_PROTOCOL_VERSION,
          appId: ARGON_APP_ID,
          displayName: ARGON_DISPLAY_NAME,
          version,
          pid: process.pid,
        });
      }

      if (pathname === '/argon/commands' || pathname === '/argon/execute') {
        if (!timingSafeBearerMatch(req.headers.authorization, token)) {
          return sendJson(res, 401, { ok: false, error: 'Unauthorized: missing or invalid Bearer token.' });
        }
      }

      if (method === 'GET' && pathname === '/argon/commands') {
        return sendJson(res, 200, { ok: true, commands: ARGON_COMMANDS });
      }

      if (method === 'POST' && pathname === '/argon/execute') {
        let payload;
        try {
          payload = await readJsonBody(req);
        } catch (err) {
          return sendJson(res, err?.statusCode || 400, {
            ok: false,
            error: err?.message || 'Invalid JSON body.',
          });
        }
        const command = typeof payload.command === 'string' ? payload.command.trim() : '';
        if (!command) {
          return sendJson(res, 400, { ok: false, error: 'Field "command" is required.' });
        }
        const result = await executeCommand(command, payload.args, {
          focus: Boolean(payload.focus),
        });
        return sendJson(res, result.statusCode, result.body);
      }

      return sendJson(res, 404, { ok: false, error: 'Not found.' });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.message || 'Unexpected bridge error.' });
    }
  });

  // Bind strictly to 127.0.0.1 on OS-assigned ephemeral port 0 (zero collisions)
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  lastManifest = {
    protocolVersion: ARGON_PROTOCOL_VERSION,
    appId: ARGON_APP_ID,
    displayName: ARGON_DISPLAY_NAME,
    description: ARGON_DESCRIPTION,
    executablePath,
    windowTitleHint: ARGON_WINDOW_TITLE_HINT,
    pid: process.pid,
    running: true,
    transport: {
      type: 'http',
      baseUrl,
      token,
      cliArgs: ARGON_CLI_ARGS,
    },
    commands: ARGON_COMMANDS,
    updatedAt: new Date().toISOString(),
  };

  try {
    atomicWriteJson(manifestPath, lastManifest);
  } catch (err) {
    console.warn(`[Argon] Failed to write manifest at ${manifestPath}: ${err?.message || err}`);
  }

  const shutdown = async () => {
    if (closed) return;
    closed = true;
    try {
      if (lastManifest) {
        const stoppedManifest = {
          ...lastManifest,
          running: false,
          updatedAt: new Date().toISOString(),
        };
        atomicWriteJson(manifestPath, stoppedManifest);
      }
    } catch {
      // ignore manifest errors during shutdown
    }
    try {
      server.closeAllConnections?.();
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 400).unref();
    });
  };

  return {
    port,
    baseUrl,
    token,
    manifestPath,
    server,
    executeCommand,
    shutdown,
  };
}
