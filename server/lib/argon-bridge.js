import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const ARGON_PROTOCOL_VERSION = '1.0';
export const ARGON_APP_ID = 'lyric-stage';
export const ARGON_DISPLAY_NAME = 'LyricStage';
export const ARGON_DESCRIPTION =
  'Mood-adaptive karaoke, synced lyrics, and musical notes studio with Total Control (v2.0) over playback, queue, playlists, Audio Studio EQ/DSP/stems, moods, modals, translations, subtitle/video export, recording, TV cast, and settings.';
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

const MODAL_ENUM = [
  'add_song',
  'edit_song',
  'audio_studio',
  'insights',
  'poster',
  'video_export',
  'record_studio',
  'tv_cast',
  'stats',
  'settings',
  'command_palette',
  'none',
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

const SETTINGS_PROPERTIES = {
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
  autoMirrorMusicFolder: { type: 'boolean', description: 'Auto-mirror imported MP3s to the Music folder.' },
};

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
      'Get full live LyricStage state: now-playing track, playback position, active lyric line, volume, DSP, queue summary, library counts, and any active background tasks.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'cancel_task',
    description:
      'Immediately cancel any active background task (library lyrics rescan, URL import, karaoke video export, or stem separation) and clean up partial temp files safely.',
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

  // ── 2. Playback, Queue & Auto-DJ ─────────────────────────────────────────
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
        action: { type: 'string', enum: ['play', 'pause', 'toggle', 'next', 'prev'], description: 'Playback transport action.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'seek',
    description: 'Seek the currently playing song to an absolute timestamp (seconds) or relative offset (deltaSec).',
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
    name: 'get_queue',
    description: 'Get the current playback queue, active index, upcoming tracks, and shuffle/repeat/Auto-DJ modes.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'queue_add',
    description: 'Add a song to the Up Next playback queue (at the end or right after the current song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
        position: { type: 'string', enum: ['end', 'next'], description: 'Where to insert the song (default "end").' },
      },
    },
  },
  {
    name: 'queue_remove',
    description: 'Remove a song from the playback queue by its 0-based index or songId.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        index: { type: 'number', description: '0-based index in the playback queue.' },
        songId: { type: 'string', description: 'Song ID to remove if index is omitted.' },
      },
    },
  },
  {
    name: 'queue_reorder',
    description: 'Move a queued track from fromIndex to toIndex in the playback queue.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        fromIndex: { type: 'number', description: 'Current 0-based queue index.' },
        toIndex: { type: 'number', description: 'Target 0-based queue index.' },
      },
      required: ['fromIndex', 'toIndex'],
    },
  },
  {
    name: 'queue_clear',
    description: 'Clear all upcoming tracks from the playback queue (keeps the currently playing song).',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'manage_queue',
    description: 'Manage the Up Next queue (play_next, add, or clear).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['play_next', 'add', 'clear'], description: 'Queue action.' },
        songId: { type: 'string', description: 'Song ID.' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_playback_modes',
    description: 'Configure shuffle, repeat ("off" | "all" | "one"), Auto-DJ radio, playback speed, and pitch shift.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        shuffle: { type: 'boolean', description: 'Enable or disable shuffle.' },
        repeat: { type: 'string', enum: ['off', 'all', 'one'], description: 'Repeat mode.' },
        repeatMode: { type: 'string', enum: ['off', 'all', 'one'], description: 'Alias for repeat.' },
        autoDj: { type: 'boolean', description: 'Enable or disable Auto-DJ mood/BPM radio.' },
        playbackRate: { type: 'number', description: 'Playback speed multiplier (0.5 to 2.0).' },
        pitchSemitones: { type: 'number', description: 'Key/pitch shift in semitones (-6 to +6).' },
      },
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
        minutes: { type: 'number', description: 'Duration in minutes when mode is "timed".' },
      },
      required: ['mode'],
    },
  },

  // ── 3. Playlist Management ───────────────────────────────────────────────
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
    name: 'create_playlist',
    description: 'Create a new playlist in LyricStage.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name of the new playlist.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'rename_playlist',
    description: 'Rename an existing playlist by playlistId or currentName.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        playlistId: { type: 'string', description: 'Exact playlist ID.' },
        currentName: { type: 'string', description: 'Current playlist name if playlistId is omitted.' },
        name: { type: 'string', description: 'New playlist name.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'add_song_to_playlist',
    description: 'Add a song (defaults to currently playing song) to a playlist.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        playlistId: { type: 'string', description: 'Target playlist ID.' },
        playlistName: { type: 'string', description: 'Target playlist name if playlistId is omitted.' },
        songId: { type: 'string', description: 'Song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'remove_song_from_playlist',
    description: 'Remove a song (defaults to currently playing song) from a playlist.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        playlistId: { type: 'string', description: 'Target playlist ID.' },
        playlistName: { type: 'string', description: 'Target playlist name if playlistId is omitted.' },
        songId: { type: 'string', description: 'Song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'manage_playlist',
    description: 'Create, rename, or add/remove a song from a playlist.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'rename', 'add_song', 'remove_song'], description: 'Playlist action.' },
        playlistId: { type: 'string', description: 'Existing playlist ID.' },
        name: { type: 'string', description: 'Playlist name.' },
        songId: { type: 'string', description: 'Song ID.' },
        songQuery: { type: 'string', description: 'Song title/artist query.' },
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

  // ── 4. Audio Studio, 5-Band EQ, Tempo/Pitch, Loops & AI Stems ────────────
  {
    name: 'get_audio_studio_state',
    description: 'Get current Audio Studio state: volume, vocal remover, stem mode, 5-band EQ preset/gains, reverb, stereo width, loudness normalizer, crossfade, tempo/pitch, and A-B loop.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'set_equalizer',
    description: 'Apply a 5-band EQ preset ("flat" | "bass" | "vocal" | "warm" | "bright" | "club") and/or custom 5-band dB gains ([-12..+12] for 60Hz, 230Hz, 910Hz, 3.6kHz, 12kHz).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['flat', 'bass', 'vocal', 'warm', 'bright', 'club'], description: '5-band EQ preset name.' },
        gains: { type: 'array', description: 'Custom array of 5 numbers (dB gains from -12 to +12).' },
      },
    },
  },
  {
    name: 'set_tempo_pitch',
    description: 'Set playback tempo speed (rate: 0.5-2.0) and/or musical key pitch shift (semitones: -6 to +6).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        rate: { type: 'number', description: 'Playback speed multiplier (0.5 to 2.0, e.g. 0.75).' },
        semitones: { type: 'number', description: 'Pitch shift in semitones (-6 to +6).' },
      },
    },
  },
  {
    name: 'set_ab_loop',
    description: 'Enable, configure, or disable the A-B practice loop (startSec, endSec, enabled).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        startSec: { type: 'number', description: 'Loop start point A in seconds.' },
        endSec: { type: 'number', description: 'Loop end point B in seconds.' },
        enabled: { type: 'boolean', description: 'Set false to clear/disable the loop (default true).' },
      },
    },
  },
  {
    name: 'set_practice_loop',
    description: 'Set or clear an A-B practice loop on the current song (set_a, set_b, set_range, clear).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['set_a', 'set_b', 'set_range', 'clear'], description: 'Loop action.' },
        startSec: { type: 'number', description: 'Loop start in seconds.' },
        endSec: { type: 'number', description: 'Loop end in seconds.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_vocal_remover',
    description: 'Adjust real-time karaoke vocal remover (0-100), AI stem mode (original/instrumental/vocals), or guide vocals blend (0-100).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Vocal removal intensity (0-100 or 0.0-1.0).' },
        stemMode: { type: 'string', enum: ['original', 'mix', 'instrumental', 'vocals'], description: 'AI stem playback mode.' },
        guideVocals: { type: 'number', description: 'Guide vocals blend (0-100).' },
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
        crossfadeSec: { type: 'number', description: 'Track transition crossfade in seconds (0, 2, 4, or 6).' },
        smartSilenceTrim: { type: 'boolean', description: 'Enable/disable smart trailing outro silence trim.' },
      },
    },
  },
  {
    name: 'separate_song_stems',
    description: 'Run GPU-first local AI Demucs vocal/instrumental stem separation for a song (cancellable via cancel_task; defaults to active song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'separate_stems',
    description: 'Alias for separate_song_stems: run local AI Demucs vocal/instrumental stem separation.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
    },
  },

  // ── 5. Moods, Visual Stage, Modals & Navigation ──────────────────────────
  {
    name: 'set_mood',
    description: 'Set a song’s visual mood preset (e.g. midnight, neon, sunset, cyber, velvet) or generate a custom AI mood theme.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        presetId: { type: 'string', description: 'Mood preset ID or name.' },
        useAi: { type: 'boolean', description: 'Generate a custom AI mood theme.' },
      },
    },
  },
  {
    name: 'set_song_mood',
    description: 'Alias for set_mood: apply a mood preset or generate a custom AI mood theme for a song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title/artist query.' },
        presetId: { type: 'string', description: 'Mood preset ID.' },
        useAi: { type: 'boolean', description: 'Generate a custom AI mood theme.' },
      },
    },
  },
  {
    name: 'set_visualizer',
    description: 'Switch the live audio-reactive visualizer style on the active song backdrop (ribbon, bars, pulse, rings, particles, off).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        style: {
          type: 'string',
          enum: ['ribbon', 'bars', 'pulse', 'rings', 'particles', 'off'],
          description: 'Visualizer style.',
        },
        songId: { type: 'string', description: 'Optional song ID (defaults to active/playing song).' },
      },
      required: ['style'],
    },
  },
  {
    name: 'toggle_instrument_guide',
    description: 'Show/hide the multi-instrument learning guide and optionally select an instrument (sheet, piano, guitar, ukulele, bass, violin).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', description: 'True to show Notes/Both with instrument guide, false to return to Lyrics-only.' },
        instrument: { type: 'string', enum: ['sheet', 'piano', 'guitar', 'ukulele', 'bass', 'violin'], description: 'Instrument mode to activate.' },
        stageMode: { type: 'string', enum: ['notes', 'both', 'lyrics'], description: 'Optional explicit stage mode.' },
      },
    },
  },
  {
    name: 'set_ui_layout',
    description: 'Control LyricStage UI layout: fullscreen, sidebarOpen, queueOpen, audioStudioOpen, and karaokeFontSize (0.7 to 1.6).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        fullscreen: { type: 'boolean', description: 'Enter or exit fullscreen mode.' },
        sidebarOpen: { type: 'boolean', description: 'Show or hide the library sidebar.' },
        queueOpen: { type: 'boolean', description: 'Open or close the Up Next queue panel.' },
        audioStudioOpen: { type: 'boolean', description: 'Open or close the Audio Studio drawer.' },
        karaokeFontSize: { type: 'number', description: 'Lyric font scale multiplier (0.7 to 1.6).' },
      },
    },
  },
  {
    name: 'open_modal',
    description: 'Open a specific LyricStage modal/drawer (or pass "none" to close all modals).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        modal: { type: 'string', enum: MODAL_ENUM, description: 'Modal to open, or "none" to close all.' },
      },
      required: ['modal'],
    },
  },
  {
    name: 'set_panel',
    description: 'Open, close, or toggle any modal, drawer, or UI panel in LyricStage (or "all" to close every modal).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        panel: { type: 'string', enum: PANEL_ENUM, description: 'Panel, modal, or drawer name.' },
        action: { type: 'string', enum: ['open', 'close', 'toggle'], description: 'Action (default "open").' },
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
    description: 'Switch stage display mode (lyrics/notes/both), layout view (stage/subtitle), lyric language tracks, sheet music view (staff/bars), or instrument guide.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        stageMode: { type: 'string', enum: ['lyrics', 'notes', 'both'], description: 'Stage content display mode.' },
        viewMode: { type: 'string', enum: ['stage', 'subtitle'], description: 'Layout view mode.' },
        primaryTrack: { type: 'string', description: 'Primary lyric track (original, english, phonetic, or lang:<code>).' },
        secondaryTrack: { type: 'string', description: 'Secondary dual-line track.' },
        notesView: { type: 'string', enum: ['staff', 'bars'], description: '5-line sheet staff or pitch bars.' },
        instrument: { type: 'string', enum: ['sheet', 'piano', 'guitar', 'ukulele', 'bass', 'violin'], description: 'Instrument studio mode.' },
      },
    },
  },
  {
    name: 'navigate_to_lyric_line',
    description: 'Jump playback directly to a specific lyric line by 0-based lineIndex or by matching a lyric phrase in the current song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        lineIndex: { type: 'number', description: '0-based lyric cue index.' },
        phrase: { type: 'string', description: 'Lyric phrase substring to locate and jump to.' },
        songId: { type: 'string', description: 'Optional song ID (defaults to active/playing song).' },
      },
    },
  },

  // ── 6. Song Editing, Lyrics, Translations, Imports & Subtitles ───────────
  {
    name: 'list_songs',
    description: 'List songs in the LyricStage library, optionally filtered by query, playlistId, or favoritesOnly.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filter matching title, artist, mood, or tags.' },
        playlistId: { type: 'string', description: 'Filter by playlist ID.' },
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
        query: { type: 'string', description: 'Lyric phrase, title, or artist.' },
        limit: { type: 'number', description: 'Max results (default 15, max 50).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_song_details',
    description: 'Get complete details for a song (metadata, lyrics line count, musical notes count, available translation tracks, mood, stems, sync info).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        includeLyrics: { type: 'boolean', description: 'Include full lyric cues in response (default false).' },
      },
    },
  },
  {
    name: 'update_song_metadata',
    description: 'Update a song’s metadata (title, artist, mood preset, tags, language, favorite, bpm, musicalKey, notes).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        title: { type: 'string', description: 'New song title.' },
        artist: { type: 'string', description: 'New artist name.' },
        mood: { type: 'string', description: 'Mood preset ID.' },
        tags: { type: 'string', description: 'Comma-separated style/genre tags.' },
        styleTags: { type: 'string', description: 'Alias for tags.' },
        language: { type: 'string', description: 'Source language code (e.g. en, ar, ja).' },
        favorite: { type: 'boolean', description: 'Favorite flag.' },
        notes: { type: 'string', description: 'Optional user notes.' },
        bpm: { type: 'number', description: 'Tempo in BPM.' },
        musicalKey: { type: 'string', description: 'Musical key (e.g. C minor).' },
      },
    },
  },
  {
    name: 'edit_song_metadata',
    description: 'Alias for update_song_metadata: update title, artist, styleTags, bpm, or musicalKey.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title/artist query.' },
        title: { type: 'string', description: 'New title.' },
        artist: { type: 'string', description: 'New artist.' },
        styleTags: { type: 'string', description: 'Comma-separated style tags.' },
        bpm: { type: 'number', description: 'Tempo in BPM.' },
        musicalKey: { type: 'string', description: 'Musical key.' },
      },
    },
  },
  {
    name: 'toggle_favorite',
    description: 'Mark or unmark a song as a favorite (defaults to active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title/artist query.' },
        favorite: { type: 'boolean', description: 'Explicit true/false; omit to toggle.' },
      },
    },
  },
  {
    name: 'shift_lyric_timing',
    description: 'Shift or set a song’s lyric sync timing offset in milliseconds (offsetMs or deltaMs).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        offsetMs: { type: 'number', description: 'Exact sync offset in ms (-15000 to +15000).' },
        deltaMs: { type: 'number', description: 'Relative shift in ms (e.g. -200 or +200).' },
      },
    },
  },
  {
    name: 'adjust_sync_offset',
    description: 'Alias for shift_lyric_timing: nudge or set lyric timing offset in milliseconds.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        deltaMs: { type: 'number', description: 'Relative adjustment in ms.' },
        offsetMs: { type: 'number', description: 'Exact offset in ms.' },
      },
    },
  },
  {
    name: 'translate_song_lyrics',
    description: 'Translate a song’s lyrics into any targetLanguage (e.g. en, ar, fr, es, ja, ko, de, or "phonetic") and display live.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        targetLanguage: { type: 'string', description: 'Target language code (en, ar, fr, es, de, ja, ko, tr, ru, hi, pt, it, zh-Hans, or "phonetic").' },
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        force: { type: 'boolean', description: 'Regenerate even if cached.' },
        display: { type: 'boolean', description: 'Switch stage to show the translated track (default true).' },
      },
      required: ['targetLanguage'],
    },
  },
  {
    name: 'translate_song',
    description: 'Generate a new language translation or phonetic sing-along track for a song and display it live.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        mode: { type: 'string', enum: ['english', 'phonetic', 'translate'], description: 'Track mode.' },
        targetLang: { type: 'string', description: 'Target language code.' },
        force: { type: 'boolean', description: 'Force regenerate.' },
        display: { type: 'boolean', description: 'Switch stage to show generated track (default true).' },
      },
    },
  },
  {
    name: 'update_song_lyrics',
    description: 'Overwrite a song’s raw lyrics text (requires confirmation because it replaces existing lyrics).',
    risk: 'confirm',
    parameters: {
      type: 'object',
      properties: {
        rawLyrics: { type: 'string', description: 'Full replacement lyrics text.' },
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
      required: ['rawLyrics'],
    },
  },
  {
    name: 'export_subtitles',
    description: 'Export a song’s synced lyrics as LRC, SRT, VTT, or ASS subtitles and save to disk.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['lrc', 'srt', 'vtt', 'ass', 'elrc'], description: 'Subtitle format (default "lrc").' },
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        track: { type: 'string', description: 'Lyric track (default "original").' },
        secondary: { type: 'string', description: 'Optional secondary dual-line track (default "none").' },
        outputPath: { type: 'string', description: 'Optional absolute destination file path.' },
      },
    },
  },
  {
    name: 'import_local_audio',
    description: 'Import a local audio file (.mp3, .wav, .m4a, .flac, .ogg) from disk into LyricStage with automatic tag & lyric lookup.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the local audio file on disk.' },
        title: { type: 'string', description: 'Optional title override.' },
        artist: { type: 'string', description: 'Optional artist override.' },
        playAfterImport: { type: 'boolean', description: 'Start playing immediately after import (default false).' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'import_url',
    description: 'Import a song from a YouTube or Suno URL into LyricStage with duplicate checking and optional AI lyric sync.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'YouTube or Suno song URL.' },
        autoSync: { type: 'boolean', description: 'Run AI lyric & note sync after import (default true).' },
        playAfterImport: { type: 'boolean', description: 'Start playing immediately after import (default false).' },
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
        artist: { type: 'string', description: 'Artist name.' },
        rawLyrics: { type: 'string', description: 'Full lyrics text.' },
        bpm: { type: 'number', description: 'Optional tempo in BPM.' },
      },
      required: ['title', 'rawLyrics'],
    },
  },

  // ── 7. AI Sync, Notes, Insights, Posters, Video, Record, TV Cast & Stats ─
  {
    name: 'sync_song_lyrics',
    description: 'Run Gemini AI lyric, word-level timing, and musical note sync on a song (defaults to active/playing song).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID.' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
    },
  },
  {
    name: 'generate_song_notes',
    description: 'Generate AI-synced musical notes, chords, key, and BPM for a song and optionally switch to Notes mode.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        showNotes: { type: 'boolean', description: 'Switch stage display to notes/both once generated (default true).' },
      },
    },
  },
  {
    name: 'get_musical_notes',
    description: 'Retrieve synced musical notes, chords, key, and BPM for a song (optionally generating them via AI if missing).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        generateIfMissing: { type: 'boolean', description: 'Generate notes with AI if the song has none yet (default false).' },
      },
    },
  },
  {
    name: 'auto_align_song',
    description: 'Run free variable-tempo acoustic timing lock on a song to align lyrics tightly to real vocals.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
    },
  },
  {
    name: 'fetch_song_lyrics',
    description: 'Fetch synced lyrics from embedded tags or lyric databases for a song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
      },
    },
  },
  {
    name: 'get_song_insights',
    description: 'Generate or retrieve AI song insights (meaning, story, themes, mood) for a song.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        openModal: { type: 'boolean', description: 'Also open the Insights modal in the UI (default true).' },
      },
    },
  },
  {
    name: 'export_lyric_poster',
    description: 'Open the HD Lyric Poster Studio for a song (optionally targeting specific lyric lines).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Optional song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Optional song title/artist query.' },
        lineIndices: { type: 'array', description: 'Optional array of 0-based lyric line indices to highlight.' },
      },
    },
  },
  {
    name: 'export_karaoke_video',
    description: 'Render a GPU-first H.264 MP4 karaoke lyric video (9:16, 16:9, or 1:1) to disk (cancellable via cancel_task).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID (defaults to active/playing song).' },
        query: { type: 'string', description: 'Song title/artist query.' },
        aspect: { type: 'string', enum: ['9:16', '16:9', '1:1'], description: 'Video aspect ratio (default "9:16").' },
        track: { type: 'string', description: 'Primary lyric track (default "original").' },
        secondary: { type: 'string', description: 'Optional secondary track (default "none").' },
        audioSource: { type: 'string', enum: ['original', 'instrumental'], description: 'Audio backing source (default "original").' },
        trimStartSec: { type: 'number', description: 'Optional clip start in seconds.' },
        trimEndSec: { type: 'number', description: 'Optional clip end in seconds.' },
        outputPath: { type: 'string', description: 'Optional destination .mp4 path.' },
      },
    },
  },
  {
    name: 'record_studio_control',
    description: 'Control the Sing & Record Studio (open, start recording, stop recording, save cover, or close).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['open', 'start', 'stop', 'save', 'close'], description: 'Record Studio action.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'tv_cast_control',
    description: 'Open or close the Party / TV Cast modal, or query live LAN TV Cast URLs and connected viewers ("status").',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['open', 'close', 'status'], description: 'TV Cast action.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_listening_stats',
    description: 'Get listening statistics, top songs/artists, mood distribution, lyric engine health, and duplicate groups.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_library_health',
    description: 'Alias for get_listening_stats: get library health report and listening stats.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },

  // ── 8. Music Folder, Rescan, Sync, Settings & Destructive ────────────────
  {
    name: 'scan_music_folder',
    description: 'Scan the configured Music/LyricStage folder to link missing local MP3 audio files automatically.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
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
        protectManual: { type: 'boolean', description: 'Skip manually edited/tap-synced songs (default true).' },
      },
    },
  },
  {
    name: 'trigger_sync',
    description: 'Trigger cloud, database, or Google Drive sync (supports target: all/cloud/db/drive and direction: both/pull/push).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['all', 'cloud', 'db', 'drive'], description: 'Sync backend (default "all").' },
        direction: { type: 'string', enum: ['both', 'pull', 'push'], description: 'Sync direction (default "both").' },
      },
    },
  },
  {
    name: 'get_app_settings',
    description: 'Read current non-secret LyricStage settings (model, default modes, language, low-end mode, font scale, auto-translate, etc.).',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_settings',
    description: 'Alias for get_app_settings: read current non-secret LyricStage settings.',
    risk: 'safe',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'update_app_settings',
    description: 'Update non-secret LyricStage settings live.',
    risk: 'safe',
    parameters: { type: 'object', properties: SETTINGS_PROPERTIES },
  },
  {
    name: 'update_settings',
    description: 'Alias for update_app_settings: update non-secret LyricStage settings live.',
    risk: 'safe',
    parameters: { type: 'object', properties: SETTINGS_PROPERTIES },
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
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed;
    } catch {
      const stripped = rawArgs.trim().replace(/^'+|'+$/g, '');
      try {
        const parsed2 = JSON.parse(stripped);
        if (parsed2 && typeof parsed2 === 'object' && !Array.isArray(parsed2)) args = parsed2;
      } catch {
        args = {};
      }
    }
  }

  return { command, args, focus };
}

export function resolveArgonAppsDir() {
  if (process.env.ARGON_APPS_DIR) return path.resolve(process.env.ARGON_APPS_DIR);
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
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', ...(mode ? { mode } : {}) });
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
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
  } catch {}
  const token = crypto.randomBytes(32).toString('hex');
  atomicWriteJson(tokenPath, { token, createdAt: new Date().toISOString() }, { mode: 0o600 });
  return token;
}

function timingSafeBearerMatch(authHeader, expectedToken) {
  if (typeof authHeader !== 'string' || !expectedToken) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return false;
  const a = Buffer.from(match[1].trim(), 'utf8');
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
    if (def.type === 'array' && !Array.isArray(val)) {
      return { ok: false, error: `Argument "${key}" must be an array.` };
    }
    if (Array.isArray(def.enum) && !def.enum.includes(val)) {
      return { ok: false, error: `Argument "${key}" must be one of: ${def.enum.join(', ')}.` };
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
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Object.assign(new Error('JSON body must be an object.'), { statusCode: 400 }));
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
  if (playlistId) return playlists.find((p) => p.id === playlistId) || null;
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  return (
    playlists.find((p) => String(p.name || '').trim().toLowerCase() === q) ||
    playlists.find((p) => String(p.name || '').trim().toLowerCase().includes(q)) ||
    null
  );
}

function safeFileBase(str, fallback = 'lyricstage') {
  return String(str || fallback)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || fallback;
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

  if (!dataDir) throw new Error('startArgonBridge requires dataDir');

  const token = loadOrCreateArgonToken(dataDir);
  const manifestPath = resolveArgonManifestPath();
  const activeLocks = new Set();
  const activeAbortTasks = new Map(); // taskName -> { controller, detail }
  let lastManifest = null;
  let closed = false;

  const callLocalAppApi = async (apiPath, { method = 'POST', body = null, signal, rawResponse = false } = {}) => {
    const port = getAppPort();
    const url = `http://127.0.0.1:${port}${apiPath}`;
    const init = {
      method,
      headers: body !== null ? { 'Content-Type': 'application/json' } : {},
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    };
    const resp = await fetch(url, init);
    if (rawResponse) {
      const buf = Buffer.from(await resp.arrayBuffer());
      return { status: resp.status, ok: resp.ok, buffer: buf, headers: resp.headers };
    }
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
      return { statusCode: 400, body: { ok: false, error: `Unknown command "${commandName}".` } };
    }

    const validated = validateCommandArgs(cmdDef, rawArgs);
    if (!validated.ok) {
      return { statusCode: 400, body: { ok: false, error: validated.error } };
    }
    const args = validated.args;

    if (focus) {
      try {
        await focusWindow();
      } catch {}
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
          for (const [taskName, entry] of activeAbortTasks.entries()) {
            activeTasks.push({ type: taskName, detail: entry.detail || '' });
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
                activeLine: state.activeCueText || state.activeLine || '',
                nextLine: state.nextCueText || state.nextLine || '',
                volume: typeof state.volume === 'number' ? state.volume : null,
                muted: Boolean(state.muted),
                vocalRemoval: typeof state.vocalRemoval === 'number' ? state.vocalRemoval : 0,
                stemMode: state.stemMode || 'original',
                shuffle: Boolean(state.shuffle),
                repeatMode: state.repeatMode || 'off',
                autoDj: Boolean(state.autoDj),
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
          for (const [taskName, entry] of Array.from(activeAbortTasks.entries())) {
            try {
              entry.controller.abort();
            } catch {}
            activeAbortTasks.delete(taskName);
            activeLocks.delete(taskName);
            cancelled.push(taskName);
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

        // ── 2. Playback, Queue & Auto-DJ ──────────────────────────────────
        case 'play_song': {
          const songs = getSongs() || [];
          if (!args.songId && !args.query) {
            return { statusCode: 400, body: { ok: false, error: 'Provide either "songId" or "query".' } };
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
          const targetSec =
            typeof args.seconds === 'number'
              ? Math.max(0, args.seconds)
              : Math.max(0, (Number(getAppState()?.currentSec) || 0) + args.deltaSec);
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
          return { statusCode: 200, body: { ok: true, message: `Updated ${parts.join(' and ')}.`, data: changes } };
        }

        case 'get_queue': {
          const state = getAppState() || {};
          const songsById = new Map((getSongs() || []).map((s) => [s.id, s]));
          const queueIds = Array.isArray(state.queueIds) ? state.queueIds : [];
          const queueIndex = Number.isInteger(state.queueIndex) ? state.queueIndex : -1;
          const items = queueIds.map((id, idx) => {
            const s = songsById.get(id);
            return {
              index: idx,
              id,
              title: s?.title || id,
              artist: s?.artist || '',
              isCurrent: idx === queueIndex,
            };
          });
          const upcoming = queueIndex >= 0 ? items.slice(queueIndex + 1) : items;
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Queue has ${items.length} tracks (${upcoming.length} upcoming).`,
              data: {
                total: items.length,
                currentIndex: queueIndex,
                shuffle: Boolean(state.shuffle),
                repeatMode: state.repeatMode || 'off',
                autoDj: Boolean(state.autoDj),
                items,
                upcoming,
              },
            },
          };
        }

        case 'queue_add': {
          const songs = getSongs() || [];
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found to add to queue.' } };
          const pos = args.position === 'next' ? 'play_next' : 'add';
          broadcastCommand({ command: 'manageQueue', action: pos, songId: song.id });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: pos === 'play_next' ? `Queued "${song.title}" to play next.` : `Added "${song.title}" to the end of the queue.`,
              data: { position: args.position || 'end', song: summarizeSong(song) },
            },
          };
        }

        case 'queue_remove': {
          if (args.index === undefined && !args.songId) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "index" or "songId".' } };
          }
          broadcastCommand({
            command: 'manageQueue',
            action: 'remove',
            index: typeof args.index === 'number' ? Math.round(args.index) : undefined,
            songId: args.songId,
          });
          return {
            statusCode: 200,
            body: { ok: true, message: 'Removed track from playback queue.', data: args },
          };
        }

        case 'queue_reorder': {
          broadcastCommand({
            command: 'manageQueue',
            action: 'reorder',
            fromIndex: Math.round(args.fromIndex),
            toIndex: Math.round(args.toIndex),
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Moved queue track from position ${Math.round(args.fromIndex)} to ${Math.round(args.toIndex)}.`,
              data: { fromIndex: Math.round(args.fromIndex), toIndex: Math.round(args.toIndex) },
            },
          };
        }

        case 'queue_clear': {
          broadcastCommand({ command: 'manageQueue', action: 'clear' });
          return { statusCode: 200, body: { ok: true, message: 'Cleared upcoming queue.', data: { cleared: true } } };
        }

        case 'manage_queue': {
          if (args.action === 'clear') {
            broadcastCommand({ command: 'manageQueue', action: 'clear' });
            return { statusCode: 200, body: { ok: true, message: 'Cleared upcoming queue.', data: { action: 'clear' } } };
          }
          const songs = getSongs() || [];
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found to add to queue.' } };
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

        case 'set_playback_modes': {
          const repeatMode = args.repeatMode || args.repeat;
          const { shuffle, autoDj, playbackRate, pitchSemitones } = args;
          if (
            shuffle === undefined &&
            repeatMode === undefined &&
            autoDj === undefined &&
            playbackRate === undefined &&
            pitchSemitones === undefined
          ) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide at least one of: shuffle, repeat/repeatMode, autoDj, playbackRate, pitchSemitones.' },
            };
          }
          const payload = { command: 'setPlaybackModes' };
          if (typeof shuffle === 'boolean') payload.shuffle = shuffle;
          if (typeof repeatMode === 'string') payload.repeatMode = repeatMode;
          if (typeof autoDj === 'boolean') payload.autoDj = autoDj;
          if (typeof playbackRate === 'number') payload.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate));
          if (typeof pitchSemitones === 'number') payload.pitchSemitones = Math.max(-6, Math.min(6, Math.round(pitchSemitones)));
          broadcastCommand(payload);
          return { statusCode: 200, body: { ok: true, message: 'Updated playback modes.', data: payload } };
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
          return { statusCode: 200, body: { ok: true, message: msg, data: { mode: args.mode, minutes } } };
        }

        // ── 3. Playlist Management ────────────────────────────────────────
        case 'list_playlists': {
          const playlists = (getPlaylists() || []).map((p) => ({
            id: p.id,
            name: p.name,
            songCount: Array.isArray(p.songIds) ? p.songIds.length : 0,
          }));
          return {
            statusCode: 200,
            body: { ok: true, message: `Found ${playlists.length} playlist${playlists.length === 1 ? '' : 's'}.`, data: { playlists } },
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

        case 'create_playlist': {
          const resp = await callLocalAppApi('/api/playlists', { method: 'POST', body: { name: args.name.trim() } });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not create playlist.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_playlist_create', ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Created playlist "${args.name.trim()}".`, data: resp.data } };
        }

        case 'rename_playlist': {
          const pl = findPlaylistMatch(getPlaylists() || [], { playlistId: args.playlistId, name: args.currentName });
          if (!pl) return { statusCode: 404, body: { ok: false, error: 'Target playlist not found.' } };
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

        case 'add_song_to_playlist':
        case 'remove_song_from_playlist': {
          const isAdd = commandName === 'add_song_to_playlist';
          const pl = findPlaylistMatch(getPlaylists() || [], { playlistId: args.playlistId, name: args.playlistName });
          if (!pl) return { statusCode: 404, body: { ok: false, error: 'Target playlist not found.' } };
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const hasSong = Array.isArray(pl.songIds) && pl.songIds.includes(song.id);
          if ((isAdd && hasSong) || (!isAdd && !hasSong)) {
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: isAdd ? `"${song.title}" is already in "${pl.name}".` : `"${song.title}" is not in "${pl.name}".`,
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
              message: isAdd ? `Added "${song.title}" to "${pl.name}".` : `Removed "${song.title}" from "${pl.name}".`,
              data: { playlistId: pl.id, songId: song.id },
            },
          };
        }

        case 'manage_playlist': {
          if (args.action === 'create') {
            return executeCommand('create_playlist', { name: args.name }, { focus: false });
          }
          if (args.action === 'rename') {
            return executeCommand('rename_playlist', { playlistId: args.playlistId, name: args.name }, { focus: false });
          }
          const targetCmd = args.action === 'add_song' ? 'add_song_to_playlist' : 'remove_song_from_playlist';
          return executeCommand(
            targetCmd,
            { playlistId: args.playlistId, playlistName: args.name, songId: args.songId, query: args.songQuery },
            { focus: false }
          );
        }

        case 'delete_playlist': {
          const pl = findPlaylistMatch(getPlaylists() || [], { playlistId: args.playlistId, name: args.name });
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

        // ── 4. Audio Studio, EQ, Tempo/Pitch, Loops & Stems ───────────────
        case 'get_audio_studio_state': {
          const state = getAppState() || {};
          const dsp = {
            volume: typeof state.volume === 'number' ? Math.round(state.volume * 100) : 90,
            muted: Boolean(state.muted),
            vocalRemoval: typeof state.vocalRemoval === 'number' ? Math.round(state.vocalRemoval * 100) : 0,
            stemMode: state.stemMode || 'original',
            hasStems: Boolean(state.hasStems),
            stemGuideLevel: typeof state.stemGuideLevel === 'number' ? Math.round(state.stemGuideLevel * 100) : 0,
            eqPreset: state.eqPreset || 'flat',
            eqGains: Array.isArray(state.eqGains) ? state.eqGains : [0, 0, 0, 0, 0],
            reverbMix: typeof state.reverbMix === 'number' ? Math.round(state.reverbMix * 100) : 0,
            stereoWidth: typeof state.stereoWidth === 'number' ? Math.round(state.stereoWidth * 100) : 100,
            loudnessNorm: Boolean(state.loudnessNorm),
            crossfadeSec: Number(state.crossfadeSec) || 0,
            smartSilenceTrim: Boolean(state.smartSilenceTrim),
            playbackRate: Number(state.playbackRate) || 1,
            pitchSemitones: Number(state.pitchSemitones) || 0,
            loopA: state.loopA ?? null,
            loopB: state.loopB ?? null,
          };
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Audio Studio: EQ ${dsp.eqPreset}, vocal remover ${dsp.vocalRemoval}%, speed ${dsp.playbackRate}x, pitch ${dsp.pitchSemitones >= 0 ? '+' : ''}${dsp.pitchSemitones}st.`,
              data: dsp,
            },
          };
        }

        case 'set_equalizer': {
          if (!args.preset && !args.gains) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "preset" and/or 5-band "gains" array.' } };
          }
          const payload = { command: 'setAudioDsp' };
          if (args.preset) payload.eqPreset = args.preset;
          if (Array.isArray(args.gains)) {
            if (args.gains.length !== 5 || !args.gains.every((n) => typeof n === 'number' && Number.isFinite(n))) {
              return { statusCode: 400, body: { ok: false, error: 'Field "gains" must be an array of 5 finite numbers (-12 to +12 dB).' } };
            }
            payload.eqGains = args.gains.map((n) => Math.max(-12, Math.min(12, n)));
          }
          broadcastCommand(payload);
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: args.preset ? `Applied "${args.preset}" EQ preset.` : 'Applied custom 5-band EQ gains.',
              data: payload,
            },
          };
        }

        case 'set_tempo_pitch': {
          if (args.rate === undefined && args.semitones === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "rate" (0.5-2.0) and/or "semitones" (-6 to +6).' } };
          }
          const payload = { command: 'setPlaybackModes' };
          if (typeof args.rate === 'number') payload.playbackRate = Math.max(0.5, Math.min(2.0, args.rate));
          if (typeof args.semitones === 'number') payload.pitchSemitones = Math.max(-6, Math.min(6, Math.round(args.semitones)));
          broadcastCommand(payload);
          const parts = [];
          if (payload.playbackRate !== undefined) parts.push(`speed ${payload.playbackRate}x`);
          if (payload.pitchSemitones !== undefined) parts.push(`pitch ${payload.pitchSemitones >= 0 ? '+' : ''}${payload.pitchSemitones} semitones`);
          return { statusCode: 200, body: { ok: true, message: `Updated ${parts.join(' and ')}.`, data: payload } };
        }

        case 'set_ab_loop': {
          if (args.enabled === false) {
            broadcastCommand({ command: 'setPracticeLoop', action: 'clear' });
            return { statusCode: 200, body: { ok: true, message: 'Disabled A-B practice loop.', data: { enabled: false } } };
          }
          broadcastCommand({
            command: 'setPracticeLoop',
            action: 'set_range',
            startSec: args.startSec,
            endSec: args.endSec,
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Set A-B practice loop (${args.startSec ?? 'current'}s to ${args.endSec ?? 'current'}s).`,
              data: { enabled: true, startSec: args.startSec ?? null, endSec: args.endSec ?? null },
            },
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
          return { statusCode: 200, body: { ok: true, message: msg, data: args } };
        }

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
          return { statusCode: 200, body: { ok: true, message: 'Updated Audio Studio DSP settings.', data: payload } };
        }

        case 'separate_song_stems':
        case 'separate_stems': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found for stem separation.' } };
          if (activeLocks.has('stem_separation')) {
            return { statusCode: 409, body: { ok: false, error: 'Stem separation is already running. Wait or call cancel_task.' } };
          }
          activeLocks.add('stem_separation');
          const ac = new AbortController();
          activeAbortTasks.set('stem_separation', { controller: ac, detail: song.title });
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/stems/separate`, {
              method: 'POST',
              body: {},
              signal: ac.signal,
            });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not start stem separation.' } };
            }
            return { statusCode: 200, body: { ok: true, message: `Started AI stem separation for "${song.title}".`, data: resp.data } };
          } catch (err) {
            if (err?.name === 'AbortError') {
              return { statusCode: 499, body: { ok: false, error: 'Stem separation cancelled.' } };
            }
            throw err;
          } finally {
            activeLocks.delete('stem_separation');
            activeAbortTasks.delete('stem_separation');
          }
        }

        // ── 5. Moods, Visual Stage, Modals & Navigation ───────────────────
        case 'set_mood':
        case 'set_song_mood': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found to update mood.' } };
          if (args.useAi) {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/mood/ai`, { method: 'POST', body: {} });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'AI mood generation failed.' } };
            }
            broadcastEvent('library_changed', { reason: 'argon_mood_ai', songId: song.id, ts: Date.now() });
            return { statusCode: 200, body: { ok: true, message: `Generated custom AI mood theme for "${song.title}".`, data: { mood: resp.data?.song?.mood } } };
          }
          if (!args.presetId) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "presetId" or set "useAi": true.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'PATCH',
            body: { moodPresetId: args.presetId },
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to apply mood preset.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_mood_preset', songId: song.id, ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Applied mood preset "${args.presetId}" to "${song.title}".`, data: { presetId: args.presetId } } };
        }

        case 'set_visualizer': {
          const song = resolveTargetSong(args);
          if (song) {
            const nextMood = { ...(song.mood || {}), visualizer: args.style };
            await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
              method: 'PATCH',
              body: { mood: nextMood },
            }).catch(() => {});
            broadcastEvent('library_changed', { reason: 'argon_visualizer', songId: song.id, ts: Date.now() });
          }
          broadcastCommand({ command: 'setVisualizer', style: args.style });
          return { statusCode: 200, body: { ok: true, message: `Set visualizer style to "${args.style}".`, data: { style: args.style } } };
        }

        case 'toggle_instrument_guide': {
          const nextStageMode =
            args.stageMode || (args.enabled === false ? 'lyrics' : 'both');
          broadcastCommand({
            command: 'setDisplayMode',
            stageMode: nextStageMode,
            instrument: args.instrument,
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                nextStageMode === 'lyrics'
                  ? 'Switched back to Lyrics mode.'
                  : `Opened instrument guide${args.instrument ? ` (${args.instrument})` : ''} in ${nextStageMode} mode.`,
              data: { stageMode: nextStageMode, instrument: args.instrument || null },
            },
          };
        }

        case 'set_ui_layout': {
          const { fullscreen, sidebarOpen, queueOpen, audioStudioOpen, karaokeFontSize } = args;
          if (
            fullscreen === undefined &&
            sidebarOpen === undefined &&
            queueOpen === undefined &&
            audioStudioOpen === undefined &&
            karaokeFontSize === undefined
          ) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one layout property.' } };
          }
          if (typeof fullscreen === 'boolean') broadcastCommand({ command: 'toggleFullscreen', enabled: fullscreen });
          if (typeof sidebarOpen === 'boolean') broadcastCommand({ command: 'setPanel', panel: 'sidebar', action: sidebarOpen ? 'open' : 'close' });
          if (typeof queueOpen === 'boolean') broadcastCommand({ command: 'setPanel', panel: 'queue', action: queueOpen ? 'open' : 'close' });
          if (typeof audioStudioOpen === 'boolean') broadcastCommand({ command: 'setPanel', panel: 'audio_studio', action: audioStudioOpen ? 'open' : 'close' });
          if (typeof karaokeFontSize === 'number') {
            const clamped = Math.max(0.7, Math.min(1.6, karaokeFontSize));
            await callLocalAppApi('/api/settings', { method: 'PUT', body: { fontScale: clamped } }).catch(() => {});
            broadcastCommand({ command: 'settingsUpdated', patch: { fontScale: clamped } });
          }
          return { statusCode: 200, body: { ok: true, message: 'Updated LyricStage UI layout.', data: args } };
        }

        case 'open_modal': {
          if (args.modal === 'none') {
            broadcastCommand({ command: 'setPanel', panel: 'all', action: 'close' });
            return { statusCode: 200, body: { ok: true, message: 'Closed all modals.', data: { modal: 'none' } } };
          }
          broadcastCommand({ command: 'setPanel', panel: args.modal, action: 'open' });
          return {
            statusCode: 200,
            body: { ok: true, message: `Opened ${args.modal.replace(/_/g, ' ')}.`, data: { modal: args.modal } },
          };
        }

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
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found in library.' } };
          if (args.play) broadcastCommand({ command: 'playSong', songId: song.id, startSec: 0 });
          else broadcastCommand({ command: 'selectSong', songId: song.id });
          return {
            statusCode: 200,
            body: { ok: true, message: `${args.play ? 'Playing' : 'Opened'} "${song.title}".`, data: { song: summarizeSong(song), playing: Boolean(args.play) } },
          };
        }

        case 'set_display_mode': {
          const { stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument } = args;
          if (!stageMode && !viewMode && !primaryTrack && !secondaryTrack && !notesView && !instrument) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide at least one of: stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument.' },
            };
          }
          if (primaryTrack || secondaryTrack) {
            broadcastCommand({ command: 'setTrack', primary: primaryTrack, secondary: secondaryTrack });
          }
          if (stageMode || viewMode || notesView || instrument) {
            broadcastCommand({ command: 'setDisplayMode', stageMode, viewMode, notesView, instrument });
          }
          return {
            statusCode: 200,
            body: { ok: true, message: 'Updated LyricStage display mode.', data: { stageMode, viewMode, primaryTrack, secondaryTrack, notesView, instrument } },
          };
        }

        case 'navigate_to_lyric_line': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No active or matching song found.' } };
          const cues = Array.isArray(song.cues) ? song.cues : [];
          if (cues.length === 0) {
            return { statusCode: 400, body: { ok: false, error: `"${song.title}" has no synced lyric lines.` } };
          }
          let targetIdx = -1;
          if (typeof args.lineIndex === 'number') {
            targetIdx = Math.max(0, Math.min(cues.length - 1, Math.round(args.lineIndex)));
          } else if (typeof args.phrase === 'string' && args.phrase.trim()) {
            const q = args.phrase.trim().toLowerCase();
            targetIdx = cues.findIndex((c) => String(c?.text || '').toLowerCase().includes(q));
          } else {
            return { statusCode: 400, body: { ok: false, error: 'Provide "lineIndex" or "phrase".' } };
          }
          if (targetIdx < 0) {
            return { statusCode: 404, body: { ok: false, error: `No lyric line matching "${args.phrase}" found in "${song.title}".` } };
          }
          const cue = cues[targetIdx];
          const sec = Math.max(0, (Number(cue.startMs) || 0) / 1000);
          broadcastCommand({ command: 'seek', sec });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Jumped to line ${targetIdx + 1}: "${cue.text || ''}".`,
              data: { lineIndex: targetIdx, seconds: sec, text: cue.text || '' },
            },
          };
        }

        // ── 6. Song Editing, Lyrics, Translations, Imports & Subtitles ────
        case 'list_songs': {
          let songs = getSongs() || [];
          if (args.playlistId) {
            const pl = (getPlaylists() || []).find((p) => p.id === args.playlistId);
            if (!pl) return { statusCode: 404, body: { ok: false, error: `Playlist "${args.playlistId}" not found.` } };
            const idSet = new Set(pl.songIds || []);
            songs = songs.filter((s) => idSet.has(s.id));
          }
          if (args.favoritesOnly) songs = songs.filter((s) => Boolean(s.favorite));
          if (args.query) {
            const q = args.query.trim().toLowerCase();
            songs = songs.filter((s) =>
              `${s.title || ''} ${s.artist || ''} ${s.mood?.name || ''} ${(s.tags || []).join(' ')}`.toLowerCase().includes(q)
            );
          }
          const limit = Math.max(1, Math.min(100, Math.round(Number(args.limit) || 25)));
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Found ${songs.length} song${songs.length === 1 ? '' : 's'}${args.query ? ` matching "${args.query}"` : ''}.`,
              data: { total: songs.length, songs: songs.slice(0, limit).map(summarizeSong) },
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

        case 'get_song_details': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const details = {
            ...summarizeSong(song),
            styleTags: song.styleTags || '',
            sourceLanguage: song.sourceLanguage || 'auto',
            syncOffsetMs: Number(song.syncOffsetMs) || 0,
            timingSource: song.timingSource || '',
            lyricsOrigin: song.lyricsOrigin || '',
            cueCount: Array.isArray(song.cues) ? song.cues.length : 0,
            noteCueCount: Array.isArray(song.noteCues) ? song.noteCues.length : 0,
            hasStems: Boolean(song.stems?.instrumentalFile),
            hasInsights: Boolean(song.insights),
            ...(args.includeLyrics ? { cues: song.cues || [] } : {}),
          };
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `"${details.title}"${details.artist ? ` by ${details.artist}` : ''} (${details.cueCount} lyric lines, ${details.noteCueCount} note phrases).`,
              data: details,
            },
          };
        }

        case 'update_song_metadata':
        case 'edit_song_metadata': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const patch = {};
          if (typeof args.title === 'string' && args.title.trim()) patch.title = args.title.trim();
          if (typeof args.artist === 'string') patch.artist = args.artist.trim();
          if (typeof args.mood === 'string' && args.mood.trim()) patch.moodPresetId = args.mood.trim();
          if (typeof args.tags === 'string') patch.styleTags = args.tags.trim();
          if (typeof args.styleTags === 'string') patch.styleTags = args.styleTags.trim();
          if (typeof args.language === 'string') patch.sourceLanguage = args.language.trim();
          if (typeof args.favorite === 'boolean') patch.favorite = args.favorite;
          if (typeof args.notes === 'string') patch.notes = args.notes;
          if (typeof args.bpm === 'number') patch.bpm = Math.round(args.bpm);
          if (typeof args.musicalKey === 'string') patch.musicalKey = args.musicalKey.trim();
          if (Object.keys(patch).length === 0) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one metadata field to update.' } };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, { method: 'PATCH', body: patch });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update song metadata.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_edit_song', songId: song.id, ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Updated metadata for "${patch.title || song.title}".`, data: { songId: song.id, patch } } };
        }

        case 'toggle_favorite': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const nextFav = typeof args.favorite === 'boolean' ? args.favorite : !Boolean(song.favorite);
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, { method: 'PATCH', body: { favorite: nextFav } });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update favorite.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_favorite', songId: song.id, ts: Date.now() });
          return {
            statusCode: 200,
            body: { ok: true, message: `${nextFav ? 'Favorited' : 'Removed favorite from'} "${song.title}".`, data: { songId: song.id, favorite: nextFav } },
          };
        }

        case 'shift_lyric_timing':
        case 'adjust_sync_offset': {
          if (args.deltaMs === undefined && args.offsetMs === undefined) {
            return { statusCode: 400, body: { ok: false, error: 'Provide "offsetMs" or "deltaMs".' } };
          }
          if (typeof args.offsetMs === 'number') {
            const clamped = Math.max(-15000, Math.min(15000, Math.round(args.offsetMs)));
            broadcastCommand({ command: 'setOffset', offsetMs: clamped });
            return { statusCode: 200, body: { ok: true, message: `Set lyric sync offset to ${clamped}ms.`, data: { offsetMs: clamped } } };
          }
          broadcastCommand({ command: 'adjustOffset', delta: Math.round(args.deltaMs) });
          return {
            statusCode: 200,
            body: { ok: true, message: `Shifted lyric timing by ${args.deltaMs >= 0 ? '+' : ''}${Math.round(args.deltaMs)}ms.`, data: { deltaMs: Math.round(args.deltaMs) } },
          };
        }

        case 'translate_song_lyrics': {
          const lang = String(args.targetLanguage || '').trim().toLowerCase();
          const mode = lang === 'phonetic' ? 'phonetic' : lang === 'en' || lang === 'english' ? 'english' : 'translate';
          return executeCommand(
            'translate_song',
            {
              songId: args.songId,
              query: args.query,
              mode,
              targetLang: mode === 'english' ? 'en' : lang,
              force: args.force,
              display: args.display,
            },
            { focus: false }
          );
        }

        case 'translate_song': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found to translate.' } };
          let mode = args.mode || '';
          const targetLang = String(args.targetLang || '').trim();
          if (!mode) mode = !targetLang || targetLang.toLowerCase() === 'en' ? 'english' : 'translate';
          const lockKey = `transform:${song.id}:${mode}:${targetLang}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `Translation is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/transform`, {
              method: 'POST',
              body: { mode, targetLang: targetLang || (mode === 'english' ? 'en' : 'ar'), force: Boolean(args.force) },
            });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to generate language track.' } };
            }
            const trackKey = resp.data?.trackKey || (mode === 'phonetic' ? 'phonetic' : mode === 'english' ? 'english' : `lang:${targetLang || 'ar'}`);
            broadcastEvent('library_changed', { reason: 'argon_transform', songId: song.id, ts: Date.now() });
            if (args.display !== false) broadcastCommand({ command: 'setTrack', primary: trackKey });
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: `Generated ${trackKey} lyrics for "${song.title}"${args.display !== false ? ' and displayed them on stage' : ''}.`,
                data: { songId: song.id, title: song.title, trackKey, fromCache: Boolean(resp.data?.fromCache) },
              },
            };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'update_song_lyrics': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'PATCH',
            body: { rawLyrics: args.rawLyrics },
          });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update song lyrics.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_update_lyrics', songId: song.id, ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Updated lyrics for "${song.title}".`, data: { songId: song.id } } };
        }

        case 'export_subtitles': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found for subtitle export.' } };
          const fmt = args.format || 'lrc';
          const track = args.track || 'original';
          const secondary = args.secondary || 'none';
          const qs = new URLSearchParams({ format: fmt, track, secondary }).toString();
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/export?${qs}`, {
            method: 'GET',
            rawResponse: true,
          });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Failed to export subtitles.' } };
          }
          const ext = fmt === 'elrc' ? 'lrc' : fmt;
          const outDir = path.join(os.homedir(), 'Music', 'LyricStage', 'Subtitles');
          const destPath = args.outputPath ? path.resolve(args.outputPath) : path.join(outDir, `${safeFileBase(song.title)}.${ext}`);
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.writeFileSync(destPath, resp.buffer);
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Exported ${fmt.toUpperCase()} subtitles for "${song.title}" to ${destPath}.`,
              data: { songId: song.id, format: fmt, outputPath: destPath, bytes: resp.buffer.length },
            },
          };
        }

        case 'import_local_audio': {
          const filePath = path.resolve(args.filePath);
          if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
            return { statusCode: 404, body: { ok: false, error: `Audio file not found: ${filePath}` } };
          }
          const form = new FormData();
          const fileBuf = fs.readFileSync(filePath);
          const fileName = path.basename(filePath);
          form.append('audio', new Blob([fileBuf]), fileName);
          form.append('title', (args.title || path.parse(fileName).name).trim());
          if (args.artist) form.append('artist', args.artist.trim());

          const port = getAppPort();
          const resp = await fetch(`http://127.0.0.1:${port}/api/songs/import/paste`, { method: 'POST', body: form });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: data?.error || 'Failed to import local audio.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_local_audio', songId: data?.song?.id, ts: Date.now() });
          if (args.playAfterImport && data?.song?.id) {
            broadcastCommand({ command: 'playSong', songId: data.song.id, startSec: 0 });
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Imported local audio "${data?.song?.title || fileName}" into LyricStage.`,
              data: { song: data?.song ? summarizeSong(data.song) : null },
            },
          };
        }

        case 'import_url': {
          if (activeLocks.has('import_url')) {
            return { statusCode: 409, body: { ok: false, error: 'Another URL import is already in progress. Wait or call cancel_task.' } };
          }
          const url = args.url.trim();
          if (!/^https?:\/\//i.test(url)) {
            return { statusCode: 400, body: { ok: false, error: 'Argument "url" must be a valid http(s) URL.' } };
          }
          activeLocks.add('import_url');
          const ac = new AbortController();
          activeAbortTasks.set('import_url', { controller: ac, detail: url });
          try {
            const resp = await callLocalAppApi('/api/extension/send', {
              method: 'POST',
              body: { url, autoSync: args.autoSync !== false, skipDuplicate: true, focusApp: Boolean(focus) },
              signal: ac.signal,
            });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to import URL.' } };
            }
            const song = resp.data?.song;
            if (args.playAfterImport && song?.id) broadcastCommand({ command: 'playSong', songId: song.id, startSec: 0 });
            const msg = resp.data?.skippedDuplicate
              ? `Already in library as "${song?.title || 'song'}".`
              : `Imported "${song?.title || url}" into LyricStage.`;
            return {
              statusCode: 200,
              body: { ok: true, message: msg, data: { skippedDuplicate: Boolean(resp.data?.skippedDuplicate), song: song ? summarizeSong(song) : null } },
            };
          } catch (err) {
            if (err?.name === 'AbortError') return { statusCode: 499, body: { ok: false, error: 'URL import was cancelled.' } };
            throw err;
          } finally {
            activeLocks.delete('import_url');
            activeAbortTasks.delete('import_url');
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
            body: { ok: true, message: `Added "${resp.data?.song?.title || args.title}" from pasted lyrics.`, data: { song: resp.data?.song ? summarizeSong(resp.data.song) : null } },
          };
        }

        // ── 7. AI Sync, Notes, Insights, Posters, Video, Record, TV, Stats ─
        case 'sync_song_lyrics': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found for AI lyric sync.' } };
          const lockKey = `sync:${song.id}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `AI lyric sync is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/sync`, { method: 'POST', body: {} });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'AI lyric sync failed.' } };
            }
            broadcastEvent('library_changed', { reason: 'argon_sync', songId: song.id, ts: Date.now() });
            return { statusCode: 200, body: { ok: true, message: `Synced lyrics and notes for "${song.title}".`, data: { song: resp.data?.song ? summarizeSong(resp.data.song) : summarizeSong(song) } } };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'generate_song_notes': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found to generate notes.' } };
          const lockKey = `notes:${song.id}`;
          if (activeLocks.has(lockKey)) {
            return { statusCode: 409, body: { ok: false, error: `Note generation is already running for "${song.title}".` } };
          }
          activeLocks.add(lockKey);
          try {
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/generate-notes`, { method: 'POST', body: {} });
            if (!resp.ok || resp.data?.error) {
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to generate musical notes.' } };
            }
            broadcastEvent('library_changed', { reason: 'argon_notes', songId: song.id, ts: Date.now() });
            if (args.showNotes !== false) {
              const hasLyrics = Array.isArray(song.cues) && song.cues.length > 0;
              broadcastCommand({ command: 'setDisplayMode', stageMode: hasLyrics ? 'both' : 'notes' });
            }
            return { statusCode: 200, body: { ok: true, message: `Generated musical notes for "${song.title}".`, data: { song: resp.data?.song ? summarizeSong(resp.data.song) : summarizeSong(song) } } };
          } finally {
            activeLocks.delete(lockKey);
          }
        }

        case 'get_musical_notes': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found.' } };
          let target = song;
          if ((!Array.isArray(target.noteCues) || target.noteCues.length === 0) && args.generateIfMissing) {
            const gen = await executeCommand('generate_song_notes', { songId: song.id, showNotes: false }, { focus: false });
            if (gen.statusCode !== 200) return gen;
            target = (getSongs() || []).find((s) => s.id === song.id) || song;
          }
          const noteCues = Array.isArray(target.noteCues) ? target.noteCues : [];
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                noteCues.length > 0
                  ? `"${target.title}" has ${noteCues.length} musical note phrases${target.musicalKey ? ` in ${target.musicalKey}` : ''}.`
                  : `"${target.title}" has no musical notes yet. Call generate_song_notes to create them.`,
              data: {
                songId: target.id,
                title: target.title,
                musicalKey: target.musicalKey || '',
                bpm: Number(target.bpm) || 0,
                isInstrumental: Boolean(target.isInstrumental),
                noteCues,
              },
            },
          };
        }

        case 'auto_align_song': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found to auto-align.' } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/auto-align`, { method: 'POST', body: {} });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Auto-align failed.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_align', songId: song.id, ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Auto-aligned lyric timing for "${song.title}".`, data: resp.data } };
        }

        case 'fetch_song_lyrics': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found to fetch lyrics.' } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/fetch-lyrics`, { method: 'POST', body: {} });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not fetch synced lyrics.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_fetch_lyrics', songId: song.id, ts: Date.now() });
          return { statusCode: 200, body: { ok: true, message: `Fetched lyrics for "${song.title}".`, data: resp.data } };
        }

        case 'get_song_insights': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'No target song found for insights.' } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/insights`, { method: 'POST', body: {} });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to generate song insights.' } };
          }
          broadcastEvent('library_changed', { reason: 'argon_insights', songId: song.id, ts: Date.now() });
          if (args.openModal !== false) broadcastCommand({ command: 'setPanel', panel: 'insights', action: 'open' });
          return {
            statusCode: 200,
            body: { ok: true, message: `Loaded AI insights for "${song.title}".`, data: { songId: song.id, insights: resp.data?.insights || resp.data?.song?.insights || null } },
          };
        }

        case 'export_lyric_poster': {
          const song = resolveTargetSong(args);
          if (song) broadcastCommand({ command: 'selectSong', songId: song.id });
          broadcastCommand({
            command: 'openPoster',
            lineIndices: Array.isArray(args.lineIndices) ? args.lineIndices : null,
          });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Opened Lyric Poster Studio${song ? ` for "${song.title}"` : ''}.`,
              data: { songId: song?.id || null, lineIndices: args.lineIndices || null },
            },
          };
        }

        case 'export_karaoke_video': {
          const song = resolveTargetSong(args);
          if (!song) return { statusCode: 404, body: { ok: false, error: 'Song not found for video export.' } };
          if (activeLocks.has('video_export')) {
            return { statusCode: 409, body: { ok: false, error: 'Another video export is already running. Wait or call cancel_task.' } };
          }
          activeLocks.add('video_export');
          const ac = new AbortController();
          activeAbortTasks.set('video_export', { controller: ac, detail: song.title });
          try {
            const aspect = args.aspect || '9:16';
            const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}/export-video`, {
              method: 'POST',
              body: {
                aspect,
                track: args.track || 'original',
                secondary: args.secondary || 'none',
                audioSource: args.audioSource || 'original',
                ...(typeof args.trimStartSec === 'number' ? { trimStartSec: args.trimStartSec } : {}),
                ...(typeof args.trimEndSec === 'number' ? { trimEndSec: args.trimEndSec } : {}),
              },
              signal: ac.signal,
              rawResponse: true,
            });
            if (!resp.ok) {
              let errText = 'Failed to export karaoke video.';
              try {
                const parsed = JSON.parse(resp.buffer.toString('utf8'));
                if (parsed?.error) errText = parsed.error;
              } catch {}
              return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: errText } };
            }
            const outDir = path.join(os.homedir(), 'Videos', 'LyricStage');
            const aspectTag = aspect.replace(':', 'x');
            const destPath = args.outputPath
              ? path.resolve(args.outputPath)
              : path.join(outDir, `${safeFileBase(song.title)}-${aspectTag}.mp4`);
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            const tmpPath = `${destPath}.part`;
            fs.writeFileSync(tmpPath, resp.buffer);
            fs.renameSync(tmpPath, destPath);
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: `Rendered ${aspect} karaoke video for "${song.title}" to ${destPath}.`,
                data: { songId: song.id, aspect, outputPath: destPath, bytes: resp.buffer.length },
              },
            };
          } catch (err) {
            if (err?.name === 'AbortError') return { statusCode: 499, body: { ok: false, error: 'Karaoke video export was cancelled.' } };
            throw err;
          } finally {
            activeLocks.delete('video_export');
            activeAbortTasks.delete('video_export');
          }
        }

        case 'record_studio_control': {
          if (args.action === 'open') {
            broadcastCommand({ command: 'setPanel', panel: 'record_studio', action: 'open' });
          } else if (args.action === 'close') {
            broadcastCommand({ command: 'setPanel', panel: 'record_studio', action: 'close' });
          } else {
            broadcastCommand({ command: 'recordStudioControl', action: args.action });
          }
          return {
            statusCode: 200,
            body: { ok: true, message: `Record Studio: ${args.action}.`, data: { action: args.action } },
          };
        }

        case 'tv_cast_control': {
          if (args.action === 'open' || args.action === 'close') {
            broadcastCommand({ command: 'setPanel', panel: 'tv_cast', action: args.action });
            return {
              statusCode: 200,
              body: { ok: true, message: `${args.action === 'open' ? 'Opened' : 'Closed'} Party / TV Cast modal.`, data: { action: args.action } },
            };
          }
          const resp = await callLocalAppApi('/api/network-info', { method: 'GET' });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Could not read TV Cast status.' } };
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `TV Cast URL: ${resp.data?.tvLanUrls?.[0] || resp.data?.tvLocalUrl || 'unavailable'}.`,
              data: {
                tvLocalUrl: resp.data?.tvLocalUrl || '',
                tvLanUrls: resp.data?.tvLanUrls || [],
                sseClients: resp.data?.sseClients || 0,
              },
            },
          };
        }

        case 'get_listening_stats':
        case 'get_library_health': {
          const resp = await callLocalAppApi('/api/library/health', { method: 'GET' });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Failed to read listening stats.' } };
          }
          return { statusCode: 200, body: { ok: true, message: 'Retrieved listening stats and library health.', data: resp.data } };
        }

        // ── 8. Music Folder, Rescan, Sync, Settings & Destructive ─────────
        case 'scan_music_folder': {
          const resp = await callLocalAppApi('/api/music-folder/scan', { method: 'POST', body: {} });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Could not scan Music folder.' } };
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Scanned Music folder (${resp.data?.fileCount ?? 0} files, linked ${resp.data?.linked ?? 0} songs).`,
              data: {
                linked: resp.data?.linked ?? 0,
                fileCount: resp.data?.fileCount ?? 0,
                musicFolderDir: resp.data?.musicFolderDir || '',
              },
            },
          };
        }

        case 'start_library_rescan': {
          const resp = await callLocalAppApi('/api/library/rescan-lyrics', {
            method: 'POST',
            body: { scope: args.scope || 'outdated', mode: args.mode || 'ai_full', protectManual: args.protectManual !== false },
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

        case 'trigger_sync': {
          const target = args.target || 'all';
          const direction = args.direction || 'both';
          const pathMap = { all: '/api/sync/all', cloud: '/api/sync/cloud/now', db: '/api/sync/db/now', drive: '/api/sync/drive/now' };
          const resp = await callLocalAppApi(pathMap[target], { method: 'POST', body: { direction } });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Sync failed.' } };
          }
          return { statusCode: 200, body: { ok: true, message: `Completed ${target} sync (${direction}).`, data: resp.data } };
        }

        case 'get_app_settings':
        case 'get_settings': {
          const resp = await callLocalAppApi('/api/settings', { method: 'GET' });
          if (!resp.ok) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: 'Failed to read settings.' } };
          }
          return { statusCode: 200, body: { ok: true, message: 'Retrieved LyricStage settings.', data: resp.data } };
        }

        case 'update_app_settings':
        case 'update_settings': {
          const patch = {};
          for (const [k, v] of Object.entries(args)) {
            if (SAFE_SETTINGS_KEYS.has(k) && v !== undefined) patch[k] = v;
          }
          if (Object.keys(patch).length === 0) {
            return { statusCode: 400, body: { ok: false, error: 'Provide at least one valid setting to update.' } };
          }
          const resp = await callLocalAppApi('/api/settings', { method: 'PUT', body: patch });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to update settings.' } };
          }
          broadcastCommand({ command: 'settingsUpdated', patch });
          return { statusCode: 200, body: { ok: true, message: `Updated settings (${Object.keys(patch).join(', ')}).`, data: { updated: patch } } };
        }

        case 'delete_song': {
          const song = (getSongs() || []).find((s) => s.id === args.songId);
          if (!song) return { statusCode: 404, body: { ok: false, error: `Song "${args.songId}" not found.` } };
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, { method: 'DELETE' });
          if (!resp.ok || resp.data?.error) {
            return { statusCode: resp.status >= 400 ? resp.status : 500, body: { ok: false, error: resp.data?.error || 'Failed to delete song.' } };
          }
          return { statusCode: 200, body: { ok: true, message: `Deleted "${song.title}" from LyricStage.`, data: { deletedSongId: song.id, title: song.title } } };
        }

        default:
          return { statusCode: 400, body: { ok: false, error: `Command "${commandName}" is not implemented.` } };
      }
    } catch (err) {
      return { statusCode: 500, body: { ok: false, error: err?.message || 'Internal error executing Argon command.' } };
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
          return sendJson(res, err?.statusCode || 400, { ok: false, error: err?.message || 'Invalid JSON body.' });
        }
        const command = typeof payload.command === 'string' ? payload.command.trim() : '';
        if (!command) return sendJson(res, 400, { ok: false, error: 'Field "command" is required.' });
        const result = await executeCommand(command, payload.args, { focus: Boolean(payload.focus) });
        return sendJson(res, result.statusCode, result.body);
      }

      return sendJson(res, 404, { ok: false, error: 'Not found.' });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.message || 'Unexpected bridge error.' });
    }
  });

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
    transport: { type: 'http', baseUrl, token, cliArgs: ARGON_CLI_ARGS },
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
        atomicWriteJson(manifestPath, { ...lastManifest, running: false, updatedAt: new Date().toISOString() });
      }
    } catch {}
    try {
      server.closeAllConnections?.();
    } catch {}
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 400).unref();
    });
  };

  return { port, baseUrl, token, manifestPath, server, executeCommand, shutdown };
}
