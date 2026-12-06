import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLIENT_DIST_DIR,
  DEFAULT_PORT,
  ensureDataDirs,
  importKeyFromExtension,
  readSettings,
  resolveApiKey,
  sanitizeSettingsForClient,
  writeSettings,
} from './lib/config.js';
import {
  createPlaylist,
  createSongId,
  deletePlaylist,
  deleteSong,
  ensureSongMediaDir,
  exportLibraryBackup,
  exportSongAss,
  exportSongEnhancedLrc,
  exportSongLrc,
  exportSongSrt,
  exportSongVtt,
  findSongByExternalId,
  getMediaFilePath,
  getSong,
  importLibraryBackup,
  listPlaylists,
  listSongs,
  recordSongPlay,
  searchLibraryLyrics,
  toggleSongInPlaylist,
  updatePlaylist,
  updateSong,
  upsertSong,
} from './lib/library-store.js';
import { parseSubtitleAuto } from './lib/subtitle-io.js';
import { extractDisplayTags, parseLyricBlock } from './lib/lyric-block-parser.js';
import { clonePreset, hexToRgba, inferMood, listMoodPresets, MOOD_PRESETS } from './lib/mood-engine.js';
import { downloadSunoAssets, fetchSunoSong, isSunoUrl } from './lib/suno-extractor.js';
import { downloadYouTubeThumbnail, inspectYouTubeVideo, isYouTubeUrl } from './lib/youtube-extractor.js';
import {
  analyzeSongInsights,
  designMoodTheme,
  syncLyricsWithAudio,
  testApiKey,
  transcribeYouTubeAudio,
  transformLyrics,
} from './lib/gemini-service.js';

const APP_VERSION = '2.0.0';
const GITHUB_REPO = 'DALI951/lyricstage';
let _updateCache = { at: 0, data: null };
const _sseClients = new Set();
let _latestRemoteState = null;

function compareSemver(a, b) {
  const parse = (s) =>
    String(s || '0')
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(3, pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

function getLanAddresses(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info && info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

function broadcastSse(event, payload) {
  const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of _sseClients) {
    try {
      res.write(chunk);
    } catch {
      _sseClients.delete(res);
    }
  }
}

ensureDataDirs();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

// Upload middleware (in-memory up to 45 MB for local audio + cover uploads)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 45 * 1024 * 1024 },
});

const MIME_BY_EXT = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function sanitizeExt(originalName, fallbackExt, allowedSet) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  return allowedSet.has(ext) ? ext : fallbackExt;
}

const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.mp4', '.wav', '.ogg', '.opus', '.webm', '.flac', '.aac']);
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function removeMatchingPrefix(dir, prefix) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(prefix + '.')) {
      try {
        fs.unlinkSync(path.join(dir, name));
      } catch {
        // ignore
      }
    }
  }
}

function saveUploadedBuffer(mediaDir, prefix, fileObj, fallbackExt, allowedExts) {
  fs.mkdirSync(mediaDir, { recursive: true });
  removeMatchingPrefix(mediaDir, prefix);
  const ext = sanitizeExt(fileObj.originalname, fallbackExt, allowedExts);
  const fileName = `${prefix}${ext}`;
  const fullPath = path.join(mediaDir, fileName);
  fs.writeFileSync(fullPath, fileObj.buffer);
  return {
    fileName,
    filePath: fullPath,
    mimeType: MIME_BY_EXT[ext] || fileObj.mimetype || 'application/octet-stream',
    sizeBytes: fileObj.buffer.byteLength,
  };
}

function mediaUrl(songId, fileName) {
  return fileName ? `/api/media/${encodeURIComponent(songId)}/${encodeURIComponent(fileName)}` : '';
}

function safeDownloadFilename(title, ext) {
  const base = String(title || 'lyrics')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 70) || 'lyrics';
  return `${base}.${ext}`;
}

// ---------------------------------------------------------------------------
// Health & Settings
// ---------------------------------------------------------------------------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'LyricStage', version: APP_VERSION });
});

app.get('/api/network-info', (req, res) => {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const hostMode = process.env.LYRICSTAGE_LAN === '1' ? '0.0.0.0' : '127.0.0.1';
  res.json({
    port,
    hostMode,
    lanEnabled: hostMode === '0.0.0.0',
    localUrl: `http://127.0.0.1:${port}`,
    lanUrls: getLanAddresses(port),
  });
});

app.get('/api/update/check', async (req, res) => {
  const force = req.query.force === '1';
  if (!force && _updateCache.data && Date.now() - _updateCache.at < 30 * 60 * 1000) {
    return res.json(_updateCache.data);
  }
  try {
    const r = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `LyricStage/${APP_VERSION}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (r.status === 404) {
      const data = {
        ok: true,
        currentVersion: APP_VERSION,
        latestTag: `v${APP_VERSION}`,
        hasUpdate: false,
        releaseUrl: `https://github.com/${GITHUB_REPO}/releases`,
        downloadUrl: '',
        notes: '',
      };
      _updateCache = { at: Date.now(), data };
      return res.json(data);
    }
    if (!r.ok) {
      return res.status(502).json({ ok: false, error: `GitHub returned HTTP ${r.status}` });
    }
    const j = await r.json();
    const tag = String(j.tag_name || `v${APP_VERSION}`);
    const winAsset = (j.assets || []).find((a) => /\.zip$|\.exe$/i.test(a.name || ''));
    const data = {
      ok: true,
      currentVersion: APP_VERSION,
      latestTag: tag,
      hasUpdate: compareSemver(tag, APP_VERSION) > 0,
      releaseUrl: j.html_url || `https://github.com/${GITHUB_REPO}/releases`,
      downloadUrl: winAsset?.browser_download_url || j.html_url || '',
      assetName: winAsset?.name || '',
      publishedAt: j.published_at || '',
      notes: String(j.body || '').slice(0, 1500),
    };
    _updateCache = { at: Date.now(), data };
    return res.json(data);
  } catch (err) {
    return res.json({
      ok: false,
      currentVersion: APP_VERSION,
      latestTag: `v${APP_VERSION}`,
      hasUpdate: false,
      error: err?.message || 'Could not reach GitHub.',
    });
  }
});

// Live LAN / Phone Companion Remote Sync (Server-Sent Events)
app.get('/api/remote/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  _sseClients.add(res);
  if (_latestRemoteState) {
    res.write(`event: state\ndata: ${JSON.stringify(_latestRemoteState)}\n\n`);
  }
  const keepAlive = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { clearInterval(keepAlive); }
  }, 20000);
  req.on('close', () => {
    clearInterval(keepAlive);
    _sseClients.delete(res);
  });
});

app.post('/api/remote/state', (req, res) => {
  _latestRemoteState = { ...(req.body || {}), ts: Date.now() };
  broadcastSse('state', _latestRemoteState);
  res.json({ ok: true });
});

app.post('/api/remote/command', (req, res) => {
  const cmd = req.body || {};
  if (!cmd.command) return res.status(400).json({ error: 'Missing command.' });
  broadcastSse('command', { ...cmd, ts: Date.now() });
  res.json({ ok: true });
});

app.get('/api/moods', (_req, res) => {
  res.json({ moods: listMoodPresets() });
});

app.get('/api/settings', (_req, res) => {
  res.json(sanitizeSettingsForClient(readSettings()));
});

app.put('/api/settings', (req, res) => {
  const updated = writeSettings(req.body || {});
  res.json(sanitizeSettingsForClient(updated));
});

app.post('/api/settings/test-key', async (req, res) => {
  const key = resolveApiKey(req.body?.apiKey);
  const model = req.body?.model || readSettings().model;
  const result = await testApiKey(key, model);
  res.json(result);
});

app.post('/api/settings/import-extension-key', (_req, res) => {
  const result = importKeyFromExtension();
  if (!result.ok) {
    return res.status(404).json(result);
  }
  return res.json({
    ...result,
    settings: sanitizeSettingsForClient(readSettings()),
  });
});

// ---------------------------------------------------------------------------
// Local cached media streaming (with HTTP Range / 206 support for scrubbing!)
// ---------------------------------------------------------------------------

app.get('/api/media/:songId/:fileName', (req, res) => {
  const fullPath = getMediaFilePath(req.params.songId, req.params.fileName);
  if (!fullPath || !fs.existsSync(fullPath)) {
    return res.status(404).end();
  }
  const stat = fs.statSync(fullPath);
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const total = stat.size;

  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400');

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
    if (start >= total || end < start) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(total));
  fs.createReadStream(fullPath).pipe(res);
});

// ---------------------------------------------------------------------------
// Library CRUD
// ---------------------------------------------------------------------------

app.get('/api/songs', (_req, res) => {
  res.json({ songs: listSongs() });
});

app.get('/api/songs/:id', (req, res) => {
  const song = getSong(req.params.id);
  if (!song) return res.status(404).json({ error: 'Song not found.' });
  res.json({ song });
});

app.delete('/api/songs/:id', (req, res) => {
  const ok = deleteSong(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Song not found.' });
  res.json({ ok: true });
});

app.patch('/api/songs/:id', (req, res) => {
  const existing = getSong(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Song not found.' });

  const body = req.body || {};
  const patch = {};

  if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim();
  if (typeof body.artist === 'string') patch.artist = body.artist.trim();
  if (typeof body.styleTags === 'string') {
    patch.styleTags = body.styleTags.trim();
    patch.displayTags = extractDisplayTags(patch.styleTags);
  }
  if (Array.isArray(body.displayTags)) patch.displayTags = body.displayTags.slice(0, 10);
  if (typeof body.bpm === 'number' && Number.isFinite(body.bpm) && body.bpm >= 40 && body.bpm <= 240) {
    patch.bpm = Math.round(body.bpm);
  } else if (body.bpm === null) {
    patch.bpm = null;
  }
  if (typeof body.favorite === 'boolean') patch.favorite = body.favorite;
  if (typeof body.syncOffsetMs === 'number' && Number.isFinite(body.syncOffsetMs)) {
    patch.syncOffsetMs = Math.max(-15000, Math.min(15000, Math.round(body.syncOffsetMs)));
  }
  if (typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0) {
    patch.durationSec = body.durationSec;
  }
  if (typeof body.sourceLanguage === 'string') {
    patch.sourceLanguage = body.sourceLanguage.trim();
  }

  // Re-parse rawLyrics into cues when explicitly requested
  if (typeof body.rawLyrics === 'string' && body.reparseLyrics) {
    const parsed = parseLyricBlock(body.rawLyrics, {
      title: patch.title || existing.title,
      artist: patch.artist ?? existing.artist,
      styleTags: patch.styleTags ?? existing.styleTags,
      bpm: patch.bpm ?? existing.bpm,
      durationSec: patch.durationSec || existing.durationSec,
    });
    patch.rawLyrics = parsed.rawLyrics;
    patch.cues = parsed.cues;
    patch.sections = parsed.sections;
    patch.bpm = parsed.bpm;
    patch.timingSource = 'bpm';
    patch.syncConfidence = null;
    patch.tracks = {};
  } else if (typeof body.rawLyrics === 'string') {
    patch.rawLyrics = body.rawLyrics;
  }

  // Direct cue timing updates (e.g. Tap-to-Sync or manual line edit)
  if (Array.isArray(body.cues)) {
    patch.cues = body.cues.map((c, idx) => ({
      id: typeof c.id === 'number' ? c.id : idx,
      text: String(c.text || ''),
      section: String(c.section || ''),
      sectionShort: String(c.sectionShort || ''),
      sectionNote: String(c.sectionNote || ''),
      intensity: c.intensity || 'normal',
      startMs: Math.max(0, Math.round(Number(c.startMs) || 0)),
      endMs: Math.max(200, Math.round(Number(c.endMs) || 1000)),
      vocalStartMs: Math.max(0, Math.round(Number(c.vocalStartMs ?? c.startMs) || 0)),
      vocalEndMs: Math.max(200, Math.round(Number(c.vocalEndMs ?? c.endMs) || 1000)),
      beats: Array.isArray(c.beats) ? c.beats : null,
      words: Array.isArray(c.words) ? c.words : null,
    }));
    if (typeof body.timingSource === 'string') {
      patch.timingSource = body.timingSource;
    }
  }

  // Mood preset switching or custom mood update
  if (typeof body.moodPresetId === 'string' && MOOD_PRESETS[body.moodPresetId]) {
    const preset = clonePreset(body.moodPresetId);
    preset.source = 'manual';
    patch.mood = preset;
  } else if (body.mood && typeof body.mood === 'object' && body.mood.palette) {
    patch.mood = body.mood;
  } else if (body.recomputeMood) {
    patch.mood = inferMood({
      title: patch.title || existing.title,
      styleTags: patch.styleTags ?? existing.styleTags,
      lyrics: patch.rawLyrics ?? existing.rawLyrics,
      bpm: patch.bpm ?? existing.bpm,
    });
  }

  const updated = updateSong(existing.id, patch);
  res.json({ song: updated });
});

app.post(
  '/api/songs/:id/media',
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  (req, res) => {
    const existing = getSong(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Song not found.' });

    const mediaDir = ensureSongMediaDir(existing.id);
    const patch = {};

    const audioFile = req.files?.audio?.[0];
    if (audioFile) {
      const saved = saveUploadedBuffer(mediaDir, 'audio', audioFile, '.mp3', ALLOWED_AUDIO_EXTS);
      patch.audioFile = saved.fileName;
      patch.audioMime = saved.mimeType;
      patch.audioUrl = mediaUrl(existing.id, saved.fileName);
      patch.audioSource = 'upload';
      patch.audioProtected = false;
    }

    const coverFile = req.files?.cover?.[0];
    if (coverFile) {
      const saved = saveUploadedBuffer(mediaDir, 'cover', coverFile, '.jpg', ALLOWED_IMAGE_EXTS);
      patch.coverFile = saved.fileName;
      patch.coverUrl = mediaUrl(existing.id, saved.fileName);
    }

    const updated = updateSong(existing.id, patch);
    res.json({ song: updated });
  }
);

app.get('/api/songs/:id/export', (req, res) => {
  const song = getSong(req.params.id);
  if (!song) return res.status(404).json({ error: 'Song not found.' });
  const fmt = String(req.query.format || 'lrc').toLowerCase();
  const track = String(req.query.track || 'original');
  const secondary = String(req.query.secondary || 'none');

  if (fmt === 'srt') {
    const content = exportSongSrt(song, track, secondary);
    res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadFilename(song.title, 'srt')}"`);
    return res.send(content);
  }
  if (fmt === 'vtt') {
    const content = exportSongVtt(song, track, secondary);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadFilename(song.title, 'vtt')}"`);
    return res.send(content);
  }
  if (fmt === 'ass') {
    const content = exportSongAss(song, track, secondary);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadFilename(song.title, 'ass')}"`);
    return res.send(content);
  }
  if (fmt === 'elrc') {
    const content = exportSongEnhancedLrc(song, track);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadFilename(song.title, 'lrc')}"`);
    return res.send(content);
  }
  const content = exportSongLrc(song, track);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadFilename(song.title, 'lrc')}"`);
  return res.send(content);
});

app.post('/api/songs/:id/played', (req, res) => {
  const summary = recordSongPlay(req.params.id);
  if (!summary) return res.status(404).json({ error: 'Song not found.' });
  return res.json({ song: summary });
});

app.post('/api/songs/:id/import-subtitles', upload.single('subtitle'), (req, res) => {
  const existing = getSong(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Song not found.' });
  const raw = req.file
    ? req.file.buffer.toString('utf8')
    : String(req.body?.content || '');
  const filename = req.file?.originalname || String(req.body?.filename || '');
  if (!raw.trim()) {
    return res.status(400).json({ error: 'Please upload or paste a .lrc, .srt, or .vtt file.' });
  }
  const parsed = parseSubtitleAuto(raw, filename);
  if (!parsed.cues.length) {
    return res.status(400).json({ error: 'No valid timestamped subtitle lines were found.' });
  }
  const updated = updateSong(existing.id, {
    cues: parsed.cues,
    rawLyrics: parsed.rawLyrics,
    durationSec: existing.durationSec || parsed.durationSec,
    timingSource: parsed.hasWordTiming ? 'ai-word' : 'manual',
    syncOffsetMs: 0,
    tracks: {},
  });
  return res.json({ song: updated, cueCount: parsed.cues.length, hasWordTiming: parsed.hasWordTiming });
});

// Full-library metadata + lyric search (Ctrl+K)
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '');
  res.json(searchLibraryLyrics(q, 24));
});

// Playlists / Collections CRUD
app.get('/api/playlists', (_req, res) => {
  res.json({ playlists: listPlaylists() });
});

app.post('/api/playlists', (req, res) => {
  try {
    const playlist = createPlaylist(req.body?.name, req.body?.color);
    res.json({ playlist, playlists: listPlaylists() });
  } catch (err) {
    res.status(400).json({ error: err?.message || 'Could not create playlist.' });
  }
});

app.patch('/api/playlists/:pid', (req, res) => {
  const updated = updatePlaylist(req.params.pid, req.body || {});
  if (!updated) return res.status(404).json({ error: 'Playlist not found.' });
  res.json({ playlist: updated, playlists: listPlaylists() });
});

app.post('/api/playlists/:pid/songs/:songId', (req, res) => {
  const result = toggleSongInPlaylist(req.params.pid, req.params.songId);
  if (!result) return res.status(404).json({ error: 'Playlist not found.' });
  res.json({ ...result, playlists: listPlaylists() });
});

app.delete('/api/playlists/:pid', (req, res) => {
  const ok = deletePlaylist(req.params.pid);
  if (!ok) return res.status(404).json({ error: 'Playlist not found.' });
  res.json({ ok: true, playlists: listPlaylists() });
});

// Privacy-safe JSON Library Backup & Restore (zero API keys!)
app.get('/api/library/backup', (_req, res) => {
  const backup = exportLibraryBackup();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lyricstage-backup-${stamp}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});

app.post('/api/library/restore', (req, res) => {
  try {
    const summary = importLibraryBackup(req.body);
    res.json({ ok: true, ...summary, songs: listSongs(), playlists: listPlaylists() });
  } catch (err) {
    res.status(400).json({ error: err?.message || 'Backup import failed.' });
  }
});

// ---------------------------------------------------------------------------
// Importers: Suno AI, YouTube, Paste Lyric Block (+ Local Audio)
// ---------------------------------------------------------------------------

app.post('/api/songs/import/suno/preview', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!isSunoUrl(url)) {
      return res.status(400).json({ error: 'Please paste a valid suno.com song link.' });
    }
    const extracted = await fetchSunoSong(url);
    const parsed = parseLyricBlock(extracted.rawLyrics, {
      title: extracted.title,
      artist: extracted.artist,
      styleTags: extracted.styleTags,
      displayTags: extracted.displayTags,
      durationSec: extracted.durationSec,
    });
    const mood = inferMood({
      title: parsed.title,
      styleTags: parsed.styleTags,
      lyrics: parsed.rawLyrics,
      bpm: parsed.bpm,
    });
    res.json({
      preview: {
        ...extracted,
        bpm: parsed.bpm,
        lineCount: parsed.cues.length,
        sectionCount: parsed.sections.length,
        combinedStyleTags: parsed.styleTags,
        moodSummary: { id: mood.id, label: mood.label, accent: mood.palette.accent },
      },
    });
  } catch (err) {
    res.status(err?.code === 'SUNO_NOT_FOUND' ? 404 : err?.code === 'SUNO_PRIVATE' ? 403 : 400).json({
      error: err?.message || 'Could not extract Suno link.',
      code: err?.code || 'SUNO_ERROR',
    });
  }
});

app.post('/api/songs/import/suno', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    const overrideLyrics = typeof req.body?.rawLyrics === 'string' ? req.body.rawLyrics.trim() : '';
    const forceNew = Boolean(req.body?.forceNew);

    const extracted = await fetchSunoSong(url);

    // Reuse existing song record if same Suno UUID already imported (unless forceNew)
    const existing = !forceNew ? findSongByExternalId('suno', extracted.externalId) : null;
    const songId = existing ? existing.id : createSongId('suno');
    const mediaDir = ensureSongMediaDir(songId);

    const assets = await downloadSunoAssets(extracted, mediaDir);

    const lyricsSource = overrideLyrics || extracted.rawLyrics;
    const parsed = parseLyricBlock(lyricsSource, {
      title: req.body?.title?.trim() || extracted.title,
      artist: req.body?.artist?.trim() || extracted.artist,
      styleTags: req.body?.styleTags?.trim() || extracted.styleTags,
      displayTags: extracted.displayTags.length > 0 ? extracted.displayTags : undefined,
      durationSec: extracted.durationSec,
    });

    const mood = inferMood({
      title: parsed.title,
      styleTags: parsed.styleTags,
      lyrics: parsed.rawLyrics,
      bpm: parsed.bpm,
    });

    const keepUploadedAudio = existing?.audioSource === 'upload' && existing?.audioFile;
    if (!assets.audio && !keepUploadedAudio) {
      removeMatchingPrefix(mediaDir, 'audio');
    }

    const song = upsertSong({
      id: songId,
      source: 'suno',
      sourceUrl: extracted.sourceUrl,
      embedUrl: extracted.embedUrl || '',
      externalId: extracted.externalId,
      title: parsed.title,
      artist: parsed.artist,
      artistHandle: extracted.artistHandle,
      modelVersion: extracted.modelVersion,
      isPublic: extracted.isPublic,
      isInstrumental: extracted.isInstrumental,
      audioFile: assets.audio?.fileName || (keepUploadedAudio ? existing.audioFile : ''),
      audioMime: assets.audio?.mimeType || (keepUploadedAudio ? existing.audioMime : ''),
      audioUrl: assets.audio
        ? mediaUrl(songId, assets.audio.fileName)
        : keepUploadedAudio
          ? existing.audioUrl
          : '',
      audioSource: assets.audio ? 'suno-cdn' : keepUploadedAudio ? 'upload' : 'embed',
      audioProtected: Boolean(assets.audioProtected && !keepUploadedAudio),
      coverFile: assets.cover?.fileName || existing?.coverFile || '',
      coverUrl: assets.cover
        ? mediaUrl(songId, assets.cover.fileName)
        : existing?.coverUrl || '',
      avatarFile: assets.avatar?.fileName || existing?.avatarFile || '',
      avatarUrl: assets.avatar
        ? mediaUrl(songId, assets.avatar.fileName)
        : existing?.avatarUrl || '',
      durationSec: parsed.durationSec || extracted.durationSec || 0,
      bpm: parsed.bpm,
      styleTags: parsed.styleTags,
      displayTags: parsed.displayTags,
      rawLyrics: parsed.rawLyrics,
      sections: parsed.sections,
      cues: parsed.cues,
      tracks: {},
      sourceLanguage: 'auto',
      timingSource: 'bpm',
      syncConfidence: null,
      syncOffsetMs: 0,
      mood,
      partial: extracted.partial,
      missingFields: [
        ...new Set([
          ...extracted.missingFields,
          ...(parsed.cues.length === 0 && !extracted.isInstrumental ? ['lyrics'] : []),
        ]),
      ],
      favorite: existing?.favorite || false,
    });

    res.json({ song, reused: Boolean(existing) });
  } catch (err) {
    res.status(err?.code === 'SUNO_NOT_FOUND' ? 404 : err?.code === 'SUNO_PRIVATE' ? 403 : 400).json({
      error: err?.message || 'Failed to import Suno link.',
      code: err?.code || 'SUNO_ERROR',
    });
  }
});

app.post('/api/songs/import/youtube/preview', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!isYouTubeUrl(url)) {
      return res.status(400).json({ error: 'Please paste a valid YouTube URL.' });
    }
    const info = await inspectYouTubeVideo(url, req.body?.captionLang || 'auto');
    const mood = inferMood({
      title: info.title,
      styleTags: info.styleTags,
      lyrics: info.cues.slice(0, 12).map((c) => c.text).join('\n'),
    });
    res.json({
      preview: {
        youtubeId: info.youtubeId,
        title: info.title,
        artist: info.artist,
        durationSec: info.durationSec,
        thumbnailUrl: info.thumbnailUrl,
        styleTags: info.styleTags,
        sourceLanguage: info.sourceLanguage,
        captionTier: info.captionTier,
        selectedTrackLang: info.selectedTrackLang,
        availableCaptions: info.availableCaptions,
        cueCount: info.cues.length,
        hasKaraokeBeats: info.hasKaraokeBeats,
        hasManualEnglish: Boolean(info.englishTrackMap),
        moodSummary: { id: mood.id, label: mood.label, accent: mood.palette.accent },
      },
    });
  } catch (err) {
    res.status(err?.code === 'YOUTUBE_PRIVATE' ? 403 : 400).json({
      error: err?.message || 'Could not inspect YouTube video.',
      code: err?.code || 'YOUTUBE_ERROR',
    });
  }
});

app.post('/api/songs/import/youtube', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    const captionLang = String(req.body?.captionLang || 'auto');
    const overrideLyrics = typeof req.body?.rawLyrics === 'string' ? req.body.rawLyrics.trim() : '';
    const forceNew = Boolean(req.body?.forceNew);

    const info = await inspectYouTubeVideo(url, captionLang);
    const existing = !forceNew ? findSongByExternalId('youtube', info.youtubeId) : null;
    const songId = existing ? existing.id : createSongId('yt');
    const mediaDir = ensureSongMediaDir(songId);

    const thumb = await downloadYouTubeThumbnail(info.youtubeId, info.thumbnailUrl, mediaDir);

    let cues = info.cues;
    let sections = [];
    let rawLyrics = info.cues.map((c) => c.text).join('\n');
    let timingSource =
      info.cues.length === 0
        ? 'none'
        : info.hasKaraokeBeats
          ? 'yt-karaoke'
          : info.captionTier === 'asr'
            ? 'yt-asr'
            : 'yt-cc';

    let styleTags = req.body?.styleTags?.trim() || info.styleTags;
    let bpm = null;
    if (overrideLyrics) {
      const parsed = parseLyricBlock(overrideLyrics, {
        title: info.title,
        artist: info.artist,
        styleTags,
        durationSec: info.durationSec,
      });
      cues = parsed.cues;
      sections = parsed.sections;
      rawLyrics = parsed.rawLyrics;
      styleTags = parsed.styleTags;
      bpm = parsed.bpm;
      timingSource = 'bpm';
    }

    const mood = inferMood({
      title: info.title,
      styleTags,
      lyrics: rawLyrics.slice(0, 600),
      bpm,
    });

    // Honor native styled karaoke highlight color if video came with SRV3/json3 karaoke palette!
    if (info.nativePalette?.litColor && /^#[0-9a-fA-F]{6}$/.test(info.nativePalette.litColor)) {
      mood.palette.lit = info.nativePalette.litColor;
      mood.palette.accent = info.nativePalette.litColor;
      mood.palette.glow = hexToRgba(info.nativePalette.litColor, 0.62);
      mood.palette.accentSoft = hexToRgba(info.nativePalette.litColor, 0.24);
    }

    const tracks = {};
    if (info.englishTrackMap && !overrideLyrics) {
      tracks.english = info.englishTrackMap;
    } else if (info.sourceLanguage.toLowerCase().startsWith('en') && cues.length > 0) {
      const enSelf = {};
      for (const c of cues) enSelf[c.id] = c.text;
      tracks.english = enSelf;
    }

    const song = upsertSong({
      id: songId,
      source: 'youtube',
      sourceUrl: info.sourceUrl,
      externalId: info.youtubeId,
      youtubeId: info.youtubeId,
      title: req.body?.title?.trim() || info.title,
      artist: req.body?.artist?.trim() || info.artist,
      artistHandle: '',
      coverFile: thumb?.fileName || existing?.coverFile || '',
      coverUrl: thumb ? mediaUrl(songId, thumb.fileName) : info.thumbnailUrl,
      avatarUrl: '',
      audioUrl: '',
      durationSec: info.durationSec,
      bpm,
      styleTags,
      displayTags: info.displayTags,
      rawLyrics,
      sections,
      cues,
      tracks,
      sourceLanguage: info.sourceLanguage,
      captionTier: info.captionTier,
      selectedTrackLang: info.selectedTrackLang,
      availableCaptions: info.availableCaptions,
      timingSource,
      syncConfidence: info.cues.length > 0 ? (info.hasKaraokeBeats ? 1 : 0.92) : null,
      syncOffsetMs: 0,
      mood,
      favorite: existing?.favorite || false,
    });

    res.json({ song, reused: Boolean(existing) });
  } catch (err) {
    res.status(err?.code === 'YOUTUBE_PRIVATE' ? 403 : 400).json({
      error: err?.message || 'Failed to import YouTube video.',
      code: err?.code || 'YOUTUBE_ERROR',
    });
  }
});

app.post(
  '/api/songs/import/paste',
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  (req, res) => {
    try {
      const rawLyrics = String(req.body?.rawLyrics || '').trim();
      const audioFile = req.files?.audio?.[0] || null;
      const coverFile = req.files?.cover?.[0] || null;
      const durationSec = Number(req.body?.durationSec) || 0;
      const bpmOverride = Number(req.body?.bpm) || null;

      if (!rawLyrics && !audioFile) {
        return res
          .status(400)
          .json({ error: 'Please paste lyrics or attach an audio file (MP3/M4A/WAV).' });
      }

      const songId = createSongId('local');
      const mediaDir = ensureSongMediaDir(songId);

      const savedAudio = audioFile
        ? saveUploadedBuffer(mediaDir, 'audio', audioFile, '.mp3', ALLOWED_AUDIO_EXTS)
        : null;
      const savedCover = coverFile
        ? saveUploadedBuffer(mediaDir, 'cover', coverFile, '.jpg', ALLOWED_IMAGE_EXTS)
        : null;

      const defaultTitleFromFile = audioFile
        ? path.basename(audioFile.originalname, path.extname(audioFile.originalname))
        : '';

      const parsed = parseLyricBlock(rawLyrics, {
        title: req.body?.title?.trim() || defaultTitleFromFile || undefined,
        artist: req.body?.artist?.trim() || '',
        styleTags: req.body?.styleTags?.trim() || '',
        bpm: bpmOverride,
        durationSec,
      });

      const mood = inferMood({
        title: parsed.title,
        styleTags: parsed.styleTags,
        lyrics: parsed.rawLyrics,
        bpm: parsed.bpm,
      });

      const song = upsertSong({
        id: songId,
        source: savedAudio ? 'local' : 'paste',
        sourceUrl: '',
        externalId: '',
        title: parsed.title,
        artist: parsed.artist || 'Custom Track',
        artistHandle: '',
        audioFile: savedAudio?.fileName || '',
        audioMime: savedAudio?.mimeType || '',
        audioUrl: savedAudio ? mediaUrl(songId, savedAudio.fileName) : '',
        coverFile: savedCover?.fileName || '',
        coverUrl: savedCover ? mediaUrl(songId, savedCover.fileName) : '',
        avatarUrl: '',
        durationSec: parsed.durationSec,
        bpm: parsed.bpm,
        styleTags: parsed.styleTags,
        displayTags: parsed.displayTags,
        rawLyrics: parsed.rawLyrics,
        sections: parsed.sections,
        cues: parsed.cues,
        tracks: {},
        sourceLanguage: 'auto',
        timingSource: parsed.cues.length > 0 ? 'bpm' : 'none',
        syncConfidence: null,
        syncOffsetMs: 0,
        mood,
        favorite: false,
      });

      res.json({ song });
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Failed to save pasted song.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Gemini AI Endpoints: Audio Word-Sync, Translation / Phonetic, AI Mood Theme
// ---------------------------------------------------------------------------

app.post('/api/songs/:id/sync', async (req, res) => {
  try {
    const song = getSong(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found.' });

    const settings = readSettings();
    const apiKey = resolveApiKey(req.body?.apiKey);
    const model = req.body?.model || settings.model;

    if (!apiKey) {
      return res.status(400).json({
        code: 'NO_KEY',
        error: 'Add your Gemini API key in Settings to enable AI vocal sync.',
      });
    }

    // YouTube track without local audio -> Gemini multimodal YouTube video transcription
    if (song.source === 'youtube' && song.youtubeId && !song.audioFile) {
      const result = await transcribeYouTubeAudio({
        apiKey,
        model,
        videoId: song.youtubeId,
        videoTitle: song.title,
        durationSec: song.durationSec,
      });

      const nextTracks = { ...(song.tracks || {}) };
      if (Object.keys(result.englishMap).length > 0) nextTracks.english = result.englishMap;
      if (Object.keys(result.phoneticMap).length > 0) nextTracks.phonetic = result.phoneticMap;

      const updated = updateSong(song.id, {
        cues: result.cues,
        rawLyrics: result.cues.map((c) => c.text).join('\n'),
        tracks: nextTracks,
        sourceLanguage: result.sourceLanguage,
        timingSource: 'ai-youtube',
        syncConfidence: 0.82,
        syncModel: result.modelUsed,
      });
      return res.json({ song: updated, meta: { modelUsed: result.modelUsed, timingSource: 'ai-youtube' } });
    }

    // Suno / Local audio -> gemini-3.5-transcribe word-level timestamps + DP alignment!
    const audioPath = song.audioFile ? getMediaFilePath(song.id, song.audioFile) : null;
    if (!audioPath || !fs.existsSync(audioPath)) {
      return res.status(400).json({
        error: 'Attach an audio file first (MP3/M4A/WAV) to auto-sync lyrics with AI.',
      });
    }

    const result = await syncLyricsWithAudio({
      apiKey,
      model,
      audioPath,
      mimeType: song.audioMime,
      cues: song.cues || [],
      durationSec: song.durationSec,
      title: song.title,
      styleTags: song.styleTags,
    });

    const patch = {
      cues: result.cues,
      timingSource: result.timingSource,
      syncConfidence: result.confidence,
      syncModel: result.modelUsed,
    };
    if (result.sourceLanguage && result.sourceLanguage !== 'auto') {
      patch.sourceLanguage = result.sourceLanguage;
    }
    if (!song.rawLyrics && result.cues.length > 0) {
      patch.rawLyrics = result.cues.map((c) => c.text).join('\n');
    }

    const updated = updateSong(song.id, patch);
    res.json({
      song: updated,
      meta: {
        modelUsed: result.modelUsed,
        timingSource: result.timingSource,
        confidence: result.confidence,
        matchedCount: result.matchedCount,
        totalCount: result.totalCount,
      },
    });
  } catch (err) {
    res.status(err?.code === 'NO_KEY' ? 400 : 500).json({
      error: err?.message || 'AI vocal sync failed.',
      code: err?.code || 'SYNC_ERROR',
    });
  }
});

app.post('/api/songs/:id/transform', async (req, res) => {
  try {
    const song = getSong(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found.' });
    if (!song.cues || song.cues.length === 0) {
      return res.status(400).json({ error: 'This song has no lyric lines yet. Run AI sync or paste lyrics first.' });
    }

    const mode = String(req.body?.mode || 'english').toLowerCase(); // 'english' | 'phonetic' | 'translate'
    const targetLangCode = String(req.body?.targetLang || (mode === 'english' ? 'en' : 'ar')).trim();
    const force = Boolean(req.body?.force);
    const trackKey =
      mode === 'phonetic' ? 'phonetic' : mode === 'english' ? 'english' : `lang:${targetLangCode}`;

    const existingTrack = song.tracks?.[trackKey];
    if (!force && existingTrack && Object.keys(existingTrack).length >= song.cues.length) {
      return res.json({ song, trackKey, fromCache: true });
    }

    const settings = readSettings();
    const apiKey = resolveApiKey(req.body?.apiKey);
    const model = req.body?.model || settings.model;

    if (!apiKey) {
      return res.status(400).json({
        code: 'NO_KEY',
        error: 'Add your Gemini API key in Settings to generate translations and phonetic lyrics.',
      });
    }

    const result = await transformLyrics({
      apiKey,
      model,
      cues: song.cues,
      mode,
      targetLangCode,
      sourceLang: song.sourceLanguage,
      title: song.title,
      styleTags: song.styleTags,
    });

    const nextTracks = {
      ...(song.tracks || {}),
      [trackKey]: result.map,
    };

    const patch = { tracks: nextTracks };
    if (result.detectedLanguage && (!song.sourceLanguage || song.sourceLanguage === 'auto')) {
      patch.sourceLanguage = result.detectedLanguage;
    }

    const updated = updateSong(song.id, patch);
    res.json({
      song: updated,
      trackKey,
      fromCache: false,
      meta: {
        modelUsed: result.modelUsed,
        filledCount: result.filledCount,
        totalCount: result.totalCount,
        detectedLanguage: result.detectedLanguage,
      },
    });
  } catch (err) {
    res.status(err?.code === 'NO_KEY' ? 400 : 500).json({
      error: err?.message || 'Lyric transformation failed.',
      code: err?.code || 'TRANSFORM_ERROR',
    });
  }
});

app.post('/api/songs/:id/mood/ai', async (req, res) => {
  try {
    const song = getSong(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found.' });

    const settings = readSettings();
    const apiKey = resolveApiKey(req.body?.apiKey);
    const model = req.body?.model || settings.model;

    if (!apiKey) {
      return res.status(400).json({
        code: 'NO_KEY',
        error: 'Add your Gemini API key in Settings to generate an AI bespoke theme.',
      });
    }

    const { mood, modelUsed } = await designMoodTheme({
      apiKey,
      model,
      title: song.title,
      artist: song.artist,
      styleTags: song.styleTags,
      lyrics: song.rawLyrics,
      bpm: song.bpm,
      baseMood: song.mood,
    });

    const updated = updateSong(song.id, { mood });
    res.json({ song: updated, modelUsed });
  } catch (err) {
    res.status(err?.code === 'NO_KEY' ? 400 : 500).json({
      error: err?.message || 'Could not generate AI mood theme.',
      code: err?.code || 'MOOD_ERROR',
    });
  }
});

app.post('/api/songs/:id/insights', async (req, res) => {
  try {
    const song = getSong(req.params.id);
    if (!song) return res.status(404).json({ error: 'Song not found.' });
    const force = Boolean(req.body?.force);
    if (!force && song.insights?.summary) {
      return res.json({ song, insights: song.insights, fromCache: true });
    }
    const lyrics =
      song.rawLyrics?.trim() || (song.cues || []).map((c) => c.text).join('\n').trim();
    if (!lyrics) {
      return res.status(400).json({ error: 'Add or sync lyrics first to analyze song meaning.' });
    }
    const settings = readSettings();
    const apiKey = resolveApiKey(req.body?.apiKey);
    const model = req.body?.model || settings.model;
    if (!apiKey) {
      return res.status(400).json({
        code: 'NO_KEY',
        error: 'Add your Gemini API key in Settings to unlock AI Song Insights.',
      });
    }
    const { insights, modelUsed } = await analyzeSongInsights({
      apiKey,
      model,
      title: song.title,
      artist: song.artist,
      styleTags: song.styleTags,
      lyrics,
      sourceLanguage: song.sourceLanguage,
    });
    const updated = updateSong(song.id, { insights });
    return res.json({ song: updated, insights, modelUsed, fromCache: false });
  } catch (err) {
    res.status(err?.code === 'NO_KEY' ? 400 : 500).json({
      error: err?.message || 'Could not analyze song insights.',
      code: err?.code || 'INSIGHTS_ERROR',
    });
  }
});

// ---------------------------------------------------------------------------
// Production SPA static assets
// ---------------------------------------------------------------------------

if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

// Global error handler (including multer file-size errors)
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file is too large (max 45 MB).' });
  }
  res.status(500).json({ error: err?.message || 'Unexpected server error.' });
});

export function startServer(port = DEFAULT_PORT) {
  const host = process.env.LYRICSTAGE_LAN === '1' ? '0.0.0.0' : '127.0.0.1';
  return app.listen(port, host, () => {
    console.log(`LyricStage v${APP_VERSION} listening at http://127.0.0.1:${port}`);
    if (host === '0.0.0.0') {
      const lans = getLanAddresses(port);
      if (lans.length) console.log(`Phone / LAN Remote enabled: ${lans.join(', ')}`);
    }
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  startServer(DEFAULT_PORT);
}

export default app;
