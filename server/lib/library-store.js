import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { LIBRARY_PATH, MEDIA_DIR, ensureDataDirs } from './config.js';
import {
  exportSongAss,
  exportSongEnhancedLrc,
  exportSongVtt,
  formatLrcTime,
  formatSrtTime,
} from './subtitle-io.js';

export { exportSongAss, exportSongEnhancedLrc, exportSongVtt };

function atomicWriteJson(filePath, data) {
  ensureDataDirs();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readDb() {
  ensureDataDirs();
  if (!fs.existsSync(LIBRARY_PATH)) {
    return { version: 2, songs: [], playlists: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(LIBRARY_PATH, 'utf8'));
    if (parsed && Array.isArray(parsed.songs)) {
      if (!Array.isArray(parsed.playlists)) parsed.playlists = [];
      return parsed;
    }
  } catch {
    try {
      fs.copyFileSync(LIBRARY_PATH, `${LIBRARY_PATH}.bak.${Date.now()}`);
    } catch {
      // ignore
    }
  }
  return { version: 2, songs: [], playlists: [] };
}

function writeDb(db) {
  atomicWriteJson(LIBRARY_PATH, { version: 2, songs: db.songs || [], playlists: db.playlists || [] });
}

export function createSongId(prefix = 'song') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function ensureSongMediaDir(songId) {
  const safeId = sanitizeId(songId);
  const dir = path.join(MEDIA_DIR, safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function sanitizeId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getMediaFilePath(songId, fileName) {
  const safeId = sanitizeId(songId);
  const safeName = path.basename(String(fileName || ''));
  if (!safeId || !safeName || safeName === '.' || safeName === '..') {
    return null;
  }
  const full = path.resolve(MEDIA_DIR, safeId, safeName);
  const base = path.resolve(MEDIA_DIR, safeId);
  if (!full.startsWith(base + path.sep)) {
    return null;
  }
  return full;
}

export function summarizeSong(song) {
  return {
    id: song.id,
    source: song.source,
    sourceUrl: song.sourceUrl || '',
    externalId: song.externalId || '',
    title: song.title,
    artist: song.artist || '',
    artistHandle: song.artistHandle || '',
    avatarUrl: song.avatarUrl || '',
    coverUrl: song.coverUrl || '',
    hasAudio: Boolean(song.audioUrl || song.youtubeId),
    audioUrl: song.audioUrl || '',
    youtubeId: song.youtubeId || '',
    durationSec: song.durationSec || 0,
    bpm: song.bpm || null,
    styleTags: song.styleTags || '',
    displayTags: song.displayTags || [],
    modelVersion: song.modelVersion || '',
    mood: song.mood || null,
    timingSource: song.timingSource || 'bpm',
    syncConfidence: typeof song.syncConfidence === 'number' ? song.syncConfidence : null,
    cueCount: Array.isArray(song.cues) ? song.cues.length : 0,
    availableTracks: Object.keys(song.tracks || {}).filter(
      (k) => song.tracks[k] && Object.keys(song.tracks[k]).length > 0
    ),
    hasInsights: Boolean(song.insights?.summary),
    sourceLanguage: song.sourceLanguage || 'auto',
    syncOffsetMs: song.syncOffsetMs || 0,
    playCount: song.playCount || 0,
    lastPlayedAt: song.lastPlayedAt || null,
    createdAt: song.createdAt,
    updatedAt: song.updatedAt,
    favorite: Boolean(song.favorite),
  };
}

export function listSongs() {
  const db = readDb();
  return [...db.songs]
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map(summarizeSong);
}

export function getSong(songId) {
  const db = readDb();
  return db.songs.find((s) => s.id === songId) || null;
}

export function findSongByExternalId(source, externalId) {
  if (!externalId) return null;
  const db = readDb();
  return db.songs.find((s) => s.source === source && s.externalId === externalId) || null;
}

export function upsertSong(song) {
  const db = readDb();
  const now = Date.now();
  const idx = db.songs.findIndex((s) => s.id === song.id);
  const record = {
    ...song,
    playCount: idx >= 0 ? db.songs[idx].playCount || 0 : song.playCount || 0,
    lastPlayedAt: idx >= 0 ? db.songs[idx].lastPlayedAt || null : song.lastPlayedAt || null,
    createdAt: idx >= 0 ? db.songs[idx].createdAt : song.createdAt || now,
    updatedAt: now,
  };
  if (idx >= 0) {
    db.songs[idx] = record;
  } else {
    db.songs.unshift(record);
  }
  writeDb(db);
  return record;
}

export function updateSong(songId, updater) {
  const db = readDb();
  const idx = db.songs.findIndex((s) => s.id === songId);
  if (idx === -1) return null;
  const current = db.songs[idx];
  const patch = typeof updater === 'function' ? updater(current) : updater;
  const updated = {
    ...current,
    ...patch,
    id: current.id,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  };
  db.songs[idx] = updated;
  writeDb(db);
  return updated;
}

export function recordSongPlay(songId) {
  const db = readDb();
  const idx = db.songs.findIndex((s) => s.id === songId);
  if (idx === -1) return null;
  const cur = db.songs[idx];
  const updated = {
    ...cur,
    playCount: (cur.playCount || 0) + 1,
    lastPlayedAt: Date.now(),
  };
  db.songs[idx] = updated;
  writeDb(db);
  return summarizeSong(updated);
}

export function deleteSong(songId) {
  const db = readDb();
  const idx = db.songs.findIndex((s) => s.id === songId);
  if (idx === -1) return false;
  db.songs.splice(idx, 1);
  // Remove references from playlists
  db.playlists = (db.playlists || []).map((pl) => ({
    ...pl,
    songIds: (pl.songIds || []).filter((id) => id !== songId),
  }));
  writeDb(db);

  const safeId = sanitizeId(songId);
  if (safeId) {
    const dir = path.join(MEDIA_DIR, safeId);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Playlists / Collections
// ---------------------------------------------------------------------------

export function listPlaylists() {
  const db = readDb();
  const validIds = new Set(db.songs.map((s) => s.id));
  return (db.playlists || []).map((pl) => ({
    ...pl,
    songIds: (pl.songIds || []).filter((id) => validIds.has(id)),
  }));
}

export function createPlaylist(name, color = '#ff8cc6') {
  const cleanName = String(name || '').trim().slice(0, 60);
  if (!cleanName) throw new Error('Playlist name is required.');
  const db = readDb();
  const pl = {
    id: `pl_${crypto.randomBytes(5).toString('hex')}`,
    name: cleanName,
    color: String(color || '#ff8cc6').slice(0, 20),
    songIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  db.playlists = [...(db.playlists || []), pl];
  writeDb(db);
  return pl;
}

export function updatePlaylist(playlistId, patch) {
  const db = readDb();
  const idx = (db.playlists || []).findIndex((p) => p.id === playlistId);
  if (idx === -1) return null;
  const cur = db.playlists[idx];
  const next = { ...cur, updatedAt: Date.now() };
  if (typeof patch?.name === 'string' && patch.name.trim()) {
    next.name = patch.name.trim().slice(0, 60);
  }
  if (typeof patch?.color === 'string' && patch.color.trim()) {
    next.color = patch.color.trim().slice(0, 20);
  }
  if (Array.isArray(patch?.songIds)) {
    const validIds = new Set(db.songs.map((s) => s.id));
    next.songIds = Array.from(new Set(patch.songIds.filter((id) => validIds.has(id))));
  }
  db.playlists[idx] = next;
  writeDb(db);
  return next;
}

export function toggleSongInPlaylist(playlistId, songId) {
  const db = readDb();
  const idx = (db.playlists || []).findIndex((p) => p.id === playlistId);
  if (idx === -1) return null;
  const cur = db.playlists[idx];
  const exists = (cur.songIds || []).includes(songId);
  const nextIds = exists
    ? cur.songIds.filter((id) => id !== songId)
    : [...(cur.songIds || []), songId];
  db.playlists[idx] = { ...cur, songIds: nextIds, updatedAt: Date.now() };
  writeDb(db);
  return { playlist: db.playlists[idx], added: !exists };
}

export function deletePlaylist(playlistId) {
  const db = readDb();
  const prevLen = (db.playlists || []).length;
  db.playlists = (db.playlists || []).filter((p) => p.id !== playlistId);
  if (db.playlists.length === prevLen) return false;
  writeDb(db);
  return true;
}

// ---------------------------------------------------------------------------
// Full-Library Lyric & Metadata Search (powers Ctrl+K jump-to-timestamp!)
// ---------------------------------------------------------------------------

export function searchLibraryLyrics(query, limit = 24) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { songs: listSongs().slice(0, 10), lyrics: [] };
  const db = readDb();
  const songHits = [];
  const lyricHits = [];

  for (const s of db.songs) {
    const metaMatch =
      (s.title || '').toLowerCase().includes(q) ||
      (s.artist || '').toLowerCase().includes(q) ||
      (s.styleTags || '').toLowerCase().includes(q);
    if (metaMatch) songHits.push(summarizeSong(s));

    for (const cue of s.cues || []) {
      if (lyricHits.length >= limit) break;
      const orig = String(cue.text || '');
      const en = String(s.tracks?.english?.[cue.id] || '');
      const ph = String(s.tracks?.phonetic?.[cue.id] || '');
      let matchedText = '';
      let matchedTrack = 'original';
      if (orig.toLowerCase().includes(q)) {
        matchedText = orig;
      } else if (en.toLowerCase().includes(q)) {
        matchedText = en;
        matchedTrack = 'english';
      } else if (ph.toLowerCase().includes(q)) {
        matchedText = ph;
        matchedTrack = 'phonetic';
      }
      if (matchedText) {
        lyricHits.push({
          songId: s.id,
          songTitle: s.title,
          artist: s.artist || '',
          coverUrl: s.coverUrl || '',
          accent: s.mood?.palette?.accent || '#ff8cc6',
          cueId: cue.id,
          startMs: cue.startMs || 0,
          text: matchedText,
          track: matchedTrack,
        });
      }
    }
  }

  return { songs: songHits.slice(0, 12), lyrics: lyricHits };
}

// ---------------------------------------------------------------------------
// Privacy-Safe JSON Library Backup & Restore (zero API keys!)
// ---------------------------------------------------------------------------

export function exportLibraryBackup() {
  const db = readDb();
  return {
    app: 'LyricStage',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    songCount: db.songs.length,
    playlistCount: (db.playlists || []).length,
    songs: db.songs,
    playlists: db.playlists || [],
  };
}

export function importLibraryBackup(payload) {
  if (!payload || !Array.isArray(payload.songs)) {
    throw new Error('Invalid LyricStage backup JSON (missing songs array).');
  }
  const db = readDb();
  const existingById = new Map(db.songs.map((s) => [s.id, s]));
  let added = 0;
  let updated = 0;

  for (const incoming of payload.songs) {
    if (!incoming || typeof incoming !== 'object' || !incoming.id || !incoming.title) continue;
    const prev = existingById.get(incoming.id);
    if (prev) {
      // Preserve local audioFile / coverFile pointers if present on disk
      existingById.set(incoming.id, {
        ...incoming,
        audioFile: prev.audioFile || incoming.audioFile,
        audioUrl: prev.audioUrl || incoming.audioUrl,
        coverFile: prev.coverFile || incoming.coverFile,
        coverUrl: prev.coverUrl || incoming.coverUrl,
      });
      updated++;
    } else {
      existingById.set(incoming.id, incoming);
      added++;
    }
  }

  const plById = new Map((db.playlists || []).map((p) => [p.id, p]));
  for (const pl of Array.isArray(payload.playlists) ? payload.playlists : []) {
    if (pl && pl.id && pl.name) plById.set(pl.id, pl);
  }

  writeDb({
    songs: Array.from(existingById.values()),
    playlists: Array.from(plById.values()),
  });
  return { added, updated, total: existingById.size, playlists: plById.size };
}

// ---------------------------------------------------------------------------
// Classic LRC / SRT exports
// ---------------------------------------------------------------------------

function resolveCueText(song, cue, trackKey) {
  if (!trackKey || trackKey === 'original') return cue.text;
  const map = song.tracks?.[trackKey];
  if (map && typeof map[cue.id] === 'string' && map[cue.id].trim()) {
    return map[cue.id].trim();
  }
  return cue.text;
}

export function exportSongLrc(song, trackKey = 'original') {
  const offset = song.syncOffsetMs || 0;
  const lines = [
    `[ti:${song.title || 'Untitled'}]`,
    song.artist ? `[ar:${song.artist}]` : null,
    song.styleTags ? `[re:LyricStage | ${song.styleTags.slice(0, 80)}]` : '[re:LyricStage]',
    '',
  ].filter((x) => x !== null);

  for (const cue of song.cues || []) {
    const text = resolveCueText(song, cue, trackKey).replace(/\n+/g, ' / ');
    lines.push(`[${formatLrcTime(cue.startMs + offset)}]${text}`);
  }
  return lines.join('\n') + '\n';
}

export function exportSongSrt(song, trackKey = 'original', secondaryKey = 'none') {
  const offset = song.syncOffsetMs || 0;
  const blocks = [];
  (song.cues || []).forEach((cue, i) => {
    const start = formatSrtTime(cue.startMs + offset);
    const end = formatSrtTime(Math.max(cue.endMs, cue.startMs + 500) + offset);
    const primary = resolveCueText(song, cue, trackKey);
    const secondary =
      secondaryKey && secondaryKey !== 'none' && secondaryKey !== trackKey
        ? resolveCueText(song, cue, secondaryKey)
        : '';
    const body = secondary && secondary !== primary ? `${primary}\n${secondary}` : primary;
    blocks.push(`${i + 1}\n${start} --> ${end}\n${body}`);
  });
  return blocks.join('\n\n') + '\n';
}
