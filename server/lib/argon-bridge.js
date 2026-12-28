import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const ARGON_PROTOCOL_VERSION = '1.0';
export const ARGON_APP_ID = 'lyric-stage';
export const ARGON_DISPLAY_NAME = 'LyricStage';
export const ARGON_DESCRIPTION =
  'Mood-adaptive karaoke, synced lyrics, and musical notes studio for playing, importing (YouTube, Suno, local audio), searching, syncing, and translating songs.';
export const ARGON_WINDOW_TITLE_HINT = 'LyricStage';
export const ARGON_CLI_ARGS = [
  '--argon-cmd',
  '{command}',
  '--argon-args',
  '{args_json}',
  '--argon-focus',
];

export const ARGON_COMMANDS = [
  {
    name: 'focus_window',
    description: 'Restore, unminimize, and bring the LyricStage main window to the foreground.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_status',
    description:
      'Get current LyricStage state: now-playing track, playback position, active lyric line, volume, library counts, and any active background tasks.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'cancel_task',
    description:
      'Immediately cancel any active background task (such as library lyrics rescan or an in-progress URL import) without corrupting existing songs.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'play_song',
    description:
      'Play a song in LyricStage by its exact songId or by searching title/artist with query.',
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
    description: 'Seek the currently playing song to a specific timestamp in seconds.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        seconds: { type: 'number', description: 'Target playback position in seconds (>= 0).' },
      },
      required: ['seconds'],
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
    name: 'set_vocal_remover',
    description:
      'Adjust the real-time karaoke vocal remover amount (0-100) or switch AI stem playback mode.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Vocal removal intensity from 0 to 100 (or 0.0 to 1.0).' },
        stemMode: {
          type: 'string',
          enum: ['mix', 'instrumental', 'vocals'],
          description: 'Optional AI stem mode to activate.',
        },
      },
    },
  },
  {
    name: 'set_display_mode',
    description:
      'Switch LyricStage view mode (stage/subtitle), stage display mode (lyrics/notes/both), or lyric language tracks.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        stageMode: {
          type: 'string',
          enum: ['lyrics', 'notes', 'both'],
          description: 'Stage content display mode.',
        },
        viewMode: {
          type: 'string',
          enum: ['stage', 'subtitle'],
          description: 'Layout view mode.',
        },
        primaryTrack: {
          type: 'string',
          description: 'Primary lyric track (e.g. original, english, phonetic, or lang:ar).',
        },
        secondaryTrack: {
          type: 'string',
          description: 'Secondary dual-line track (e.g. none, original, english, phonetic, or lang:en).',
        },
      },
    },
  },
  {
    name: 'list_songs',
    description: 'List songs in the LyricStage library, optionally filtered by query or playlistId.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional filter matching title, artist, mood, or tags.' },
        playlistId: { type: 'string', description: 'Optional playlist ID to filter songs.' },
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
    name: 'list_playlists',
    description: 'List all playlists in the LyricStage library with their song counts.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {},
    },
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
    name: 'import_url',
    description:
      'Import a song from a YouTube or Suno URL into LyricStage with duplicate checking and optional AI lyric sync.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'YouTube or Suno song URL to import.' },
        autoSync: { type: 'boolean', description: 'Whether to run AI lyric & note sync after import (default true).' },
        playAfterImport: { type: 'boolean', description: 'Whether to start playing the song immediately after import (default false).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'sync_song_lyrics',
    description: 'Run Gemini AI lyric & musical note sync on a song by songId or query.',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        songId: { type: 'string', description: 'Exact song ID to sync.' },
        query: { type: 'string', description: 'Song title/artist query if songId is omitted.' },
      },
    },
  },
  {
    name: 'start_library_rescan',
    description:
      'Start a background library lyrics rescan across songs (cancellable via cancel_task).',
    risk: 'safe',
    parameters: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['outdated', 'all', 'ai_asr', 'missing'],
          description: 'Which songs to include (default outdated).',
        },
        mode: {
          type: 'string',
          enum: ['ai_full', 'free_smart', 'realign_only'],
          description: 'Upgrade mode (default ai_full).',
        },
        protectManual: {
          type: 'boolean',
          description: 'Skip manually edited or tap-synced songs (default true).',
        },
      },
    },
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
 * Supports both `--argon-cmd foo` and `--argon-cmd=foo`.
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
      // Strip wrapping single quotes if PowerShell/cmd passed them literally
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
    // Windows fallback if an antivirus briefly locks the destination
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
  atomicWriteJson(
    tokenPath,
    { token, createdAt: new Date().toISOString() },
    { mode: 0o600 }
  );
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

function findBestSongMatch(songs, { songId, query }) {
  if (songId) {
    const exact = songs.find((s) => s.id === songId);
    return exact || null;
  }
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;

  // 1. Exact title match
  let match = songs.find((s) => String(s.title || '').trim().toLowerCase() === q);
  if (match) return match;

  // 2. Title starts with query
  match = songs.find((s) => String(s.title || '').trim().toLowerCase().startsWith(q));
  if (match) return match;

  // 3. Title or "artist - title" includes query
  match = songs.find((s) => {
    const hay = `${s.title || ''} ${s.artist || ''}`.toLowerCase();
    return hay.includes(q);
  });
  if (match) return match;

  // 4. All query tokens match across title + artist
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

function summarizeSong(s) {
  return {
    id: s.id,
    title: s.title || 'Untitled',
    artist: s.artist || '',
    kind: s.kind || 'local',
    durationSec: Number(s.durationSec) || 0,
    bpm: Number(s.bpm) || 0,
    musicalKey: s.musicalKey || '',
    mood: s.mood?.id || s.mood?.name || '',
    hasLyrics: Array.isArray(s.cues) && s.cues.length > 0,
    hasNotes: Array.isArray(s.noteCues) && s.noteCues.length > 0,
    isInstrumental: Boolean(s.isInstrumental),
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
        case 'focus_window': {
          await focusWindow();
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: 'Brought LyricStage to the foreground.',
              data: { focused: true },
            },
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
            activeTasks.push({
              type: 'import_url',
              url: activeImportUrl,
            });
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
                stemMode: state.stemMode || 'mix',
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
                library: {
                  songCount: songs.length,
                  playlistCount: playlists.length,
                },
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
            } catch {
              // ignore
            }
            activeImportController = null;
            activeImportUrl = '';
            activeLocks.delete('import_url');
            cancelled.push('import_url');
          }
          if (cancelled.length === 0) {
            return {
              statusCode: 200,
              body: {
                ok: true,
                message: 'No active background task is currently running.',
                data: { cancelled: [] },
              },
            };
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Cancelled active task(s): ${cancelled.join(', ')}.`,
              data: { cancelled },
            },
          };
        }

        case 'play_song': {
          const songs = getSongs() || [];
          if (!args.songId && !args.query) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide either "songId" or "query" to play a song.' },
            };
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
          const map = {
            play: 'play',
            pause: 'pause',
            toggle: 'togglePlay',
            next: 'next',
            prev: 'prev',
          };
          const internalCmd = map[args.action];
          broadcastCommand({ command: internalCmd });
          const labels = {
            play: 'Resumed playback.',
            pause: 'Paused playback.',
            toggle: 'Toggled playback.',
            next: 'Skipped to the next song.',
            prev: 'Returned to the previous song.',
          };
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: labels[args.action],
              data: { action: args.action },
            },
          };
        }

        case 'seek': {
          const sec = Math.max(0, Number(args.seconds));
          broadcastCommand({ command: 'seek', sec });
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Seeked to ${Math.round(sec)} seconds.`,
              data: { seconds: sec },
            },
          };
        }

        case 'set_volume': {
          if (args.volume === undefined && args.muted === undefined) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide "volume" and/or "muted".' },
            };
          }
          const changes = {};
          if (typeof args.volume === 'number') {
            const normalized = args.volume > 1 ? Math.min(100, Math.max(0, args.volume)) / 100 : Math.min(1, Math.max(0, args.volume));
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
            body: {
              ok: true,
              message: `Updated ${parts.join(' and ')}.`,
              data: changes,
            },
          };
        }

        case 'set_vocal_remover': {
          if (args.amount === undefined && args.stemMode === undefined) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide "amount" (0-100) and/or "stemMode".' },
            };
          }
          const data = {};
          if (typeof args.amount === 'number') {
            const val = args.amount > 1 ? Math.min(100, Math.max(0, args.amount)) / 100 : Math.min(1, Math.max(0, args.amount));
            broadcastCommand({ command: 'setVocalRemoval', value: val });
            data.amount = Math.round(val * 100);
          }
          if (typeof args.stemMode === 'string') {
            broadcastCommand({ command: 'setStemMode', mode: args.stemMode });
            data.stemMode = args.stemMode;
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                data.stemMode
                  ? `Switched stem mode to ${data.stemMode}.`
                  : `Set vocal remover to ${data.amount}%.`,
              data,
            },
          };
        }

        case 'set_display_mode': {
          const { stageMode, viewMode, primaryTrack, secondaryTrack } = args;
          if (!stageMode && !viewMode && !primaryTrack && !secondaryTrack) {
            return {
              statusCode: 400,
              body: {
                ok: false,
                error: 'Provide at least one of: stageMode, viewMode, primaryTrack, secondaryTrack.',
              },
            };
          }
          if (primaryTrack || secondaryTrack) {
            broadcastCommand({
              command: 'setTrack',
              primary: primaryTrack,
              secondary: secondaryTrack,
            });
          }
          if (stageMode || viewMode) {
            broadcastCommand({
              command: 'setDisplayMode',
              stageMode,
              viewMode,
            });
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: 'Updated LyricStage display mode.',
              data: { stageMode, viewMode, primaryTrack, secondaryTrack },
            },
          };
        }

        case 'list_songs': {
          let songs = getSongs() || [];
          if (args.playlistId) {
            const pl = (getPlaylists() || []).find((p) => p.id === args.playlistId);
            if (!pl) {
              return {
                statusCode: 404,
                body: { ok: false, error: `Playlist "${args.playlistId}" not found.` },
              };
            }
            const idSet = new Set(pl.songIds || []);
            songs = songs.filter((s) => idSet.has(s.id));
          }
          if (args.query) {
            const q = args.query.trim().toLowerCase();
            songs = songs.filter((s) => {
              const hay = `${s.title || ''} ${s.artist || ''} ${s.mood?.name || ''} ${(s.tags || []).join(' ')}`.toLowerCase();
              return hay.includes(q);
            });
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
            return {
              statusCode: 400,
              body: { ok: false, error: 'Provide either "playlistId" or "name".' },
            };
          }
          let pl = null;
          if (args.playlistId) {
            pl = playlists.find((p) => p.id === args.playlistId);
          } else {
            const q = args.name.trim().toLowerCase();
            pl =
              playlists.find((p) => String(p.name || '').toLowerCase() === q) ||
              playlists.find((p) => String(p.name || '').toLowerCase().includes(q));
          }
          if (!pl) {
            return {
              statusCode: 404,
              body: { ok: false, error: `Playlist not found.` },
            };
          }
          if (!Array.isArray(pl.songIds) || pl.songIds.length === 0) {
            return {
              statusCode: 400,
              body: { ok: false, error: `Playlist "${pl.name}" is empty.` },
            };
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

        case 'import_url': {
          if (activeLocks.has('import_url')) {
            return {
              statusCode: 409,
              body: {
                ok: false,
                error: 'Another URL import is already in progress. Wait for it to finish or call cancel_task.',
              },
            };
          }
          const url = args.url.trim();
          if (!/^https?:\/\//i.test(url)) {
            return {
              statusCode: 400,
              body: { ok: false, error: 'Argument "url" must be a valid http(s) URL.' },
            };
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
              return {
                statusCode: resp.status >= 400 ? resp.status : 500,
                body: { ok: false, error: resp.data?.error || 'Failed to import URL.' },
              };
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
                data: {
                  skippedDuplicate: Boolean(resp.data?.skippedDuplicate),
                  song: song ? summarizeSong(song) : null,
                },
              },
            };
          } catch (err) {
            if (err?.name === 'AbortError') {
              return {
                statusCode: 499,
                body: { ok: false, error: 'URL import was cancelled.' },
              };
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

        case 'sync_song_lyrics': {
          const songs = getSongs() || [];
          const song = findBestSongMatch(songs, { songId: args.songId, query: args.query });
          if (!song) {
            return {
              statusCode: 404,
              body: { ok: false, error: 'Song not found for AI lyric sync.' },
            };
          }
          const lockKey = `sync:${song.id}`;
          if (activeLocks.has(lockKey)) {
            return {
              statusCode: 409,
              body: { ok: false, error: `AI lyric sync is already running for "${song.title}".` },
            };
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
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Could not start library rescan.' },
            };
          }
          const total = Number(resp.data?.total) || 0;
          return {
            statusCode: 200,
            body: {
              ok: true,
              message:
                resp.data?.started
                  ? `Started library lyrics rescan for ${total} songs.`
                  : resp.data?.message || 'No songs needed rescanning.',
              data: resp.data,
            },
          };
        }

        case 'delete_song': {
          const songs = getSongs() || [];
          const song = songs.find((s) => s.id === args.songId);
          if (!song) {
            return {
              statusCode: 404,
              body: { ok: false, error: `Song "${args.songId}" not found.` },
            };
          }
          const resp = await callLocalAppApi(`/api/songs/${encodeURIComponent(song.id)}`, {
            method: 'DELETE',
          });
          if (!resp.ok || resp.data?.error) {
            return {
              statusCode: resp.status >= 400 ? resp.status : 500,
              body: { ok: false, error: resp.data?.error || 'Failed to delete song.' },
            };
          }
          return {
            statusCode: 200,
            body: {
              ok: true,
              message: `Deleted "${song.title}" from LyricStage.`,
              data: { deletedSongId: song.id, title: song.title },
            },
          };
        }

        default:
          return {
            statusCode: 400,
            body: { ok: false, error: `Command "${commandName}" is not implemented.` },
          };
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
        return sendJson(res, 200, {
          ok: true,
          commands: ARGON_COMMANDS,
        });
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
