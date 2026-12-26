import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  readSettings,
  resolveCloudDbToken,
  resolveDriveBackupToken,
  writeSettings,
} from './config.js';
import {
  ensureSongMediaDir,
  getMediaFilePath,
  getRawDb,
  getSong,
  mergeSyncState,
  toEpochMs,
  updateSong,
} from './library-store.js';
import {
  MUSIC_MIME_BY_EXT,
  findMatchingAudioInMusicFolder,
  mirrorAudioToMusicFolder,
  resolveMusicFolderDir,
} from './music-folder.js';
import { isValidRawAudioBuffer } from './suno-extractor.js';
import { convertAudioToMp3, findFfmpegBinary } from './youtube-extractor.js';

const CHUNK_SIZE_BYTES = 1500 * 1024; // 1.5 MB chunks — safe behind any shared-host limit
const DRIVE_SNAPSHOT_NAME = 'lyricstage-sync.json';
const COVER_MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

let _dbSyncInFlight = null;
let _dbPendingResync = false;
let _dbPendingOnChanged = null;
let _driveSyncInFlight = null;

export function normalizeCloudDbUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return '';
  if (/\.php(\?.*)?$/i.test(s)) return s.split('?')[0];
  return `${s}/api.php`;
}

export function isCloudDbConfigured(st = readSettings()) {
  const url = normalizeCloudDbUrl(st.cloudDbUrl);
  const tok = resolveCloudDbToken(st.cloudDbToken);
  return Boolean(st.cloudDbEnabled && url && tok);
}

export function isDriveBackupConfigured(st = readSettings()) {
  if (!st.driveBackupEnabled) return false;
  const hasDir = Boolean(String(st.driveBackupDir || '').trim());
  const hasWebApp = Boolean(
    String(st.driveBackupUrl || '').trim().startsWith('https://') &&
      resolveDriveBackupToken(st.driveBackupToken)
  );
  return hasDir || hasWebApp;
}

function dbHeaders(token, extra = {}) {
  return {
    'X-LyricStage-Token': token,
    Authorization: `Bearer ${token}`,
    'User-Agent': 'LyricStage-PC/2.3.0',
    ...extra,
  };
}

function makeMediaUrl(songId, fileName) {
  return `/api/media/${encodeURIComponent(songId)}/${encodeURIComponent(fileName)}`;
}

function buildLocalInventory() {
  const db = getRawDb();
  const inv = {};
  for (const s of db.songs) {
    let hasAudio = false;
    let audioExt = '';
    let audioSizeBytes = 0;
    if (s.audioFile) {
      const p = getMediaFilePath(s.id, s.audioFile);
      if (p && fs.existsSync(p)) {
        try {
          const stat = fs.statSync(p);
          if (stat.size >= 1024) {
            hasAudio = true;
            audioExt = path.extname(s.audioFile).toLowerCase() || '.mp3';
            audioSizeBytes = stat.size;
          }
        } catch {}
      }
    }
    let hasCover = false;
    let coverExt = '';
    if (s.coverFile) {
      const cp = getMediaFilePath(s.id, s.coverFile);
      if (cp && fs.existsSync(cp)) {
        try {
          if (fs.statSync(cp).size >= 128) {
            hasCover = true;
            coverExt = path.extname(s.coverFile).toLowerCase() || '.jpg';
          }
        } catch {}
      }
    }
    inv[s.id] = { hasAudio, audioExt, audioSizeBytes, hasCover, coverExt };
  }
  return inv;
}

function stripSongPortable(song) {
  const {
    audioFile: _af,
    audioUrl: _au,
    coverFile: _cf,
    coverUrl: _cu,
    avatarFile: _avf,
    avatarUrl: _avu,
    ...rest
  } = song;
  return {
    ...rest,
    updatedAt: toEpochMs(song.updatedAt || song.createdAt),
    createdAt: toEpochMs(song.createdAt || song.updatedAt),
  };
}

function buildPortableSnap() {
  const st = readSettings();
  const db = getRawDb();
  return {
    app: 'LyricStage',
    schemaVersion: 3,
    deviceId: st.syncDeviceId,
    deviceName: st.syncDeviceName,
    updatedAt: Date.now(),
    songs: db.songs.map(stripSongPortable),
    playlists: db.playlists || [],
    deletedSongs: db.deletedSongs || {},
    deletedPlaylists: db.deletedPlaylists || {},
  };
}

function removeOtherVariantFiles(dir, prefix, keepFileName) {
  try {
    const re = new RegExp(`^${prefix}\\.[a-z0-9]+$`, 'i');
    for (const f of fs.readdirSync(dir)) {
      if (f !== keepFileName && re.test(f)) {
        try { fs.unlinkSync(path.join(dir, f)); } catch {}
      }
    }
  } catch {}
}

/**
 * Ensures a cached song's audio is transcoded to genuine `.mp3` (when ffmpeg is installed)
 * and mirrored into `~/Music/LyricStage/`.
 */
export async function ensureSongAudioAsMp3AndMirror(
  songId,
  { convertToMp3 = true, mirrorToMusic = true, customMusicDir = '' } = {}
) {
  let song = getSong(songId);
  if (!song || !song.audioFile) return { song, converted: false, musicMirror: null };
  let curPath = getMediaFilePath(song.id, song.audioFile);
  if (!curPath || !fs.existsSync(curPath)) return { song, converted: false, musicMirror: null };

  let converted = false;
  const curExt = path.extname(song.audioFile).toLowerCase();
  if (convertToMp3 && curExt !== '.mp3' && findFfmpegBinary()) {
    const mediaDir = ensureSongMediaDir(song.id);
    const targetMp3 = path.join(mediaDir, 'audio.mp3');
    const res = await convertAudioToMp3(curPath, targetMp3, {
      title: song.title || '',
      artist: song.artist || '',
    });
    if (res && res.sizeBytes >= 4096) {
      removeOtherVariantFiles(mediaDir, 'audio', 'audio.mp3');
      song = updateSong(
        song.id,
        {
          audioFile: 'audio.mp3',
          audioMime: 'audio/mpeg',
          audioUrl: makeMediaUrl(song.id, 'audio.mp3'),
        },
        { touchUpdatedAt: false }
      );
      curPath = targetMp3;
      converted = true;
    }
  }

  let musicMirror = null;
  const st = readSettings();
  const shouldMirror = mirrorToMusic && st.autoMirrorMusicFolder !== false;
  if (shouldMirror && curPath && fs.existsSync(curPath)) {
    try {
      musicMirror = mirrorAudioToMusicFolder(song, curPath, customMusicDir || st.musicFolderDir || '');
    } catch {
      // ignore if Music folder is temporarily unavailable
    }
  }

  return { song, converted, musicMirror };
}

/**
 * Scans `Music/LyricStage/` and `Music/` root and auto-attaches matching MP3/M4A files
 * to any library song currently missing local cached audio.
 */
export async function linkMissingAudioFromMusicFolder(
  onSongUpdated = null,
  { convertToMp3 = true, customMusicDir = '' } = {}
) {
  const st = readSettings();
  const musicDir = customMusicDir || st.musicFolderDir || '';
  const db = getRawDb();
  let linked = 0;

  for (const s of db.songs) {
    const existing = s.audioFile ? getMediaFilePath(s.id, s.audioFile) : null;
    if (existing && fs.existsSync(existing) && fs.statSync(existing).size >= 4096) {
      continue;
    }
    const found = findMatchingAudioInMusicFolder(s, musicDir);
    if (!found) continue;
    try {
      const head = Buffer.alloc(16);
      const fd = fs.openSync(found.fullPath, 'r');
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
      if (!isValidRawAudioBuffer(head)) continue;

      const mediaDir = ensureSongMediaDir(s.id);
      const fileName = `audio${found.ext}`;
      const dest = path.join(mediaDir, fileName);
      fs.copyFileSync(found.fullPath, dest);
      removeOtherVariantFiles(mediaDir, 'audio', fileName);

      let upd = updateSong(
        s.id,
        {
          audioFile: fileName,
          audioMime: found.mimeType || MUSIC_MIME_BY_EXT[found.ext] || 'audio/mpeg',
          audioUrl: makeMediaUrl(s.id, fileName),
          audioSource: s.audioSource && s.audioSource !== 'embed' ? s.audioSource : 'music-folder',
          audioProtected: false,
        },
        { touchUpdatedAt: false }
      );
      if (convertToMp3 && found.ext !== '.mp3' && findFfmpegBinary()) {
        const res = await ensureSongAudioAsMp3AndMirror(s.id, {
          convertToMp3: true,
          mirrorToMusic: true,
          customMusicDir: musicDir,
        });
        if (res.song) upd = res.song;
      } else if (st.autoMirrorMusicFolder !== false) {
        try {
          mirrorAudioToMusicFolder(upd, dest, musicDir);
        } catch {}
      }
      linked++;
      onSongUpdated?.(upd);
    } catch {
      // skip unreadable candidate
    }
  }

  return linked;
}

/**
 * Converts all cached audio files to MP3 (if ffmpeg available) and mirrors them into Music/LyricStage/.
 */
export async function exportAllSongsToMusicFolder({
  convertToMp3 = true,
  customMusicDir = '',
  onSongUpdated = null,
} = {}) {
  const st = readSettings();
  const dir = resolveMusicFolderDir(customMusicDir || st.musicFolderDir || '');
  const db = getRawDb();
  let exported = 0;
  let converted = 0;
  let skipped = 0;
  const files = [];

  for (const s of db.songs) {
    if (!s.audioFile) {
      skipped++;
      continue;
    }
    const p = getMediaFilePath(s.id, s.audioFile);
    if (!p || !fs.existsSync(p) || fs.statSync(p).size < 1024) {
      skipped++;
      continue;
    }
    const res = await ensureSongAudioAsMp3AndMirror(s.id, {
      convertToMp3,
      mirrorToMusic: true,
      customMusicDir: dir,
    });
    if (res.converted) {
      converted++;
      onSongUpdated?.(res.song);
    }
    if (res.musicMirror) {
      exported++;
      files.push(res.musicMirror.fileName);
    }
  }
  return { dir, exported, converted, skipped, files };
}

// ---------------------------------------------------------------------------
// Primary Cloud Database & Media Storage (PHP + MySQL API)
// ---------------------------------------------------------------------------

export async function testCloudDbConnection(rawUrl, rawToken, fetchImpl = fetch) {
  const url = normalizeCloudDbUrl(rawUrl);
  const token = resolveCloudDbToken(rawToken);
  if (!url) throw new Error('Enter a valid Cloud DB API URL (https://.../api.php).');
  if (!token) throw new Error('Enter your Cloud DB API token.');

  const res = await fetchImpl(`${url}?action=status`, {
    headers: dbHeaders(token),
    signal: AbortSignal.timeout(12000),
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 180) }; }
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Cloud DB returned HTTP ${res.status}`);
  }
  return { url, ...data };
}

export async function uploadMediaToCloudDb(
  baseUrl,
  token,
  songId,
  kind,
  filePath,
  ext = '',
  fetchImpl = fetch
) {
  const url = normalizeCloudDbUrl(baseUrl);
  if (!url || !token || !fs.existsSync(filePath)) return false;
  const buf = fs.readFileSync(filePath);
  if (buf.length < (kind === 'audio' ? 1024 : 128)) return false;
  const cleanExt = (ext || path.extname(filePath) || (kind === 'cover' ? '.jpg' : '.mp3')).toLowerCase();

  if (buf.length <= CHUNK_SIZE_BYTES) {
    const q = new URLSearchParams({ action: 'upload_media', songId, kind, ext: cleanExt });
    const res = await fetchImpl(`${url}?${q.toString()}`, {
      method: 'POST',
      headers: dbHeaders(token, { 'Content-Type': 'application/octet-stream' }),
      body: buf,
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new Error(`Upload ${kind} failed (${res.status}): ${msg.slice(0, 140)}`);
    }
    const j = await res.json();
    return Boolean(j?.ok);
  }

  // Chunked upload for reliable large MP3/WAV/FLAC delivery
  const uploadId = `u_${crypto.randomBytes(8).toString('hex')}`;
  const totalChunks = Math.ceil(buf.length / CHUNK_SIZE_BYTES);
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE_BYTES;
    const slice = buf.subarray(start, Math.min(buf.length, start + CHUNK_SIZE_BYTES));
    const q = new URLSearchParams({
      action: 'upload_chunk',
      uploadId,
      songId,
      kind,
      ext: cleanExt,
      chunkIndex: String(i),
      totalChunks: String(totalChunks),
    });
    let ok = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchImpl(`${url}?${q.toString()}`, {
          method: 'POST',
          headers: dbHeaders(token, { 'Content-Type': 'application/octet-stream' }),
          body: slice,
          signal: AbortSignal.timeout(45000),
        });
        if (!res.ok) {
          const msg = await res.text().catch(() => '');
          throw new Error(`Chunk ${i + 1}/${totalChunks} HTTP ${res.status}: ${msg.slice(0, 120)}`);
        }
        const j = await res.json();
        if (!j?.ok) throw new Error(j?.error || 'Chunk rejected');
        ok = true;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!ok) throw lastErr || new Error('Chunk upload failed.');
  }
  return true;
}

export async function downloadMediaFromCloudDb(
  baseUrl,
  token,
  remoteSongId,
  localSongId,
  kind,
  fallbackExt = '.mp3',
  fetchImpl = fetch
) {
  const url = normalizeCloudDbUrl(baseUrl);
  if (!url || !token) return null;
  const q = new URLSearchParams({ action: 'download_media', songId: remoteSongId, kind });
  const res = await fetchImpl(`${url}?${q.toString()}`, {
    headers: dbHeaders(token),
    signal: AbortSignal.timeout(90000),
  });
  if (res.status === 404 || !res.ok) return null;

  const buf = Buffer.from(await res.arrayBuffer());
  const minBytes = kind === 'audio' ? 1024 : 128;
  if (buf.length < minBytes) return null;
  if (kind === 'audio' && !isValidRawAudioBuffer(buf)) return null;

  const headerExt = String(res.headers.get('x-lyricstage-ext') || '').trim().toLowerCase();
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  let ext = headerExt || String(fallbackExt || '').toLowerCase();
  if (!ext.startsWith('.')) ext = `.${ext || (kind === 'cover' ? 'jpg' : 'mp3')}`;
  if (kind === 'audio' && !MUSIC_MIME_BY_EXT[ext]) {
    ext = ct.includes('mp4') ? '.m4a' : ct.includes('wav') ? '.wav' : ct.includes('webm') ? '.webm' : '.mp3';
  }
  if (kind === 'cover' && !COVER_MIME_BY_EXT[ext]) {
    ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
  }

  const mediaDir = ensureSongMediaDir(localSongId);
  const fileName = `${kind}${ext}`;
  const dest = path.join(mediaDir, fileName);
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  removeOtherVariantFiles(mediaDir, kind, fileName);
  if (fs.existsSync(dest)) {
    try { fs.unlinkSync(dest); } catch {}
  }
  fs.renameSync(tmp, dest);

  const mimeType =
    kind === 'audio'
      ? (MUSIC_MIME_BY_EXT[ext] || 'audio/mpeg')
      : (COVER_MIME_BY_EXT[ext] || 'image/jpeg');

  return { fileName, filePath: dest, ext, mimeType, sizeBytes: buf.length };
}

export async function syncWithCloudDb({
  onChanged = null,
  convertToMp3 = true,
  mirrorToMusic = true,
  fallbackToDrive = true,
  mirrorToDriveAfter = true,
  fetchImpl = fetch,
} = {}) {
  if (_dbSyncInFlight) {
    _dbPendingResync = true;
    if (onChanged) _dbPendingOnChanged = onChanged;
    return _dbSyncInFlight;
  }

  _dbSyncInFlight = (async () => {
    const st = readSettings();
    const url = normalizeCloudDbUrl(st.cloudDbUrl);
    const token = resolveCloudDbToken(st.cloudDbToken);

    if (!st.cloudDbEnabled || !url || !token) {
      return { ok: false, skipped: true, error: 'Cloud DB sync is not configured.' };
    }

    try {
      // 1) Read any matching MP3s sitting in ~/Music/LyricStage or ~/Music first!
      const linkedFromMusic = await linkMissingAudioFromMusicFolder(
        (upd) => onChanged?.({ type: 'music_linked', songId: upd?.id }),
        { convertToMp3 }
      );

      // 2) Exchange full LWW manifest + audio/cover inventory with MySQL backend
      const snap = buildPortableSnap();
      const inv = buildLocalInventory();
      const exRes = await fetchImpl(`${url}?action=exchange`, {
        method: 'POST',
        headers: dbHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...snap, audioInventory: inv }),
        signal: AbortSignal.timeout(30000),
      });
      const rawText = await exRes.text();
      let data = {};
      try { data = JSON.parse(rawText); } catch { data = { error: rawText.slice(0, 180) }; }
      if (!exRes.ok || !data.ok) {
        throw new Error(data.error || `Cloud DB exchange failed (HTTP ${exRes.status}).`);
      }

      // 3) Merge canonical server snapshot into local library.json
      const merged = data.snapshot
        ? mergeSyncState(data.snapshot)
        : { added: 0, updated: 0, deleted: 0, changed: false };

      let dlAudio = 0;
      let ulAudio = 0;
      let dlCovers = 0;
      let ulCovers = 0;
      let convertedCount = 0;

      // Helper to locate local song by server ID or clientSongId
      const findLocalSong = (remoteId, clientSongId) =>
        getSong(remoteId) || (clientSongId ? getSong(clientSongId) : null);

      // 4) Download missing audio (and .mp3 upgrades!) from Cloud DB -> PC + mirror to Music/LyricStage/
      for (const item of data.availableAudioOnServer || []) {
        const remoteId = String(item?.id || '');
        const localSong = findLocalSong(remoteId, item?.clientSongId);
        if (!remoteId || !localSong) continue;
        try {
          const dl = await downloadMediaFromCloudDb(
            url,
            token,
            remoteId,
            localSong.id,
            'audio',
            item?.ext || '.mp3',
            fetchImpl
          );
          if (dl) {
            updateSong(
              localSong.id,
              {
                audioFile: dl.fileName,
                audioMime: dl.mimeType,
                audioUrl: makeMediaUrl(localSong.id, dl.fileName),
                audioSource: localSong.audioSource && localSong.audioSource !== 'embed'
                  ? localSong.audioSource
                  : 'cloud-db',
                audioProtected: false,
              },
              { touchUpdatedAt: false }
            );
            const mRes = await ensureSongAudioAsMp3AndMirror(localSong.id, {
              convertToMp3,
              mirrorToMusic,
            });
            if (mRes.converted) {
              convertedCount++;
              // Push upgraded .mp3 right back so Android gets a real MP3 next sync!
              const mp3Path = getMediaFilePath(localSong.id, 'audio.mp3');
              if (mp3Path) {
                await uploadMediaToCloudDb(url, token, remoteId, 'audio', mp3Path, '.mp3', fetchImpl).catch(() => {});
              }
            }
            dlAudio++;
          }
        } catch {
          // continue syncing remaining tracks
        }
      }

      // 5) Upload missing audio (converting to MP3 first if ffmpeg exists!) PC -> Cloud DB
      for (const entry of data.missingAudioOnServer || []) {
        const remoteId = typeof entry === 'string' ? entry : String(entry?.id || '');
        const clientId = typeof entry === 'string' ? entry : String(entry?.clientSongId || remoteId);
        let localSong = findLocalSong(remoteId, clientId);
        if (!remoteId || !localSong || !localSong.audioFile) continue;
        try {
          const prep = await ensureSongAudioAsMp3AndMirror(localSong.id, {
            convertToMp3,
            mirrorToMusic,
          });
          if (prep.song) localSong = prep.song;
          if (prep.converted) convertedCount++;
          const af = getMediaFilePath(localSong.id, localSong.audioFile);
          if (!af || !fs.existsSync(af)) continue;
          const ok = await uploadMediaToCloudDb(
            url,
            token,
            remoteId,
            'audio',
            af,
            path.extname(localSong.audioFile),
            fetchImpl
          );
          if (ok) ulAudio++;
        } catch {
          // continue syncing remaining tracks
        }
      }

      // 6) Sync cover photos bidirectionally
      for (const item of data.availableCoversOnServer || []) {
        const remoteId = String(item?.id || '');
        const localSong = findLocalSong(remoteId, item?.clientSongId);
        if (!remoteId || !localSong) continue;
        try {
          const dl = await downloadMediaFromCloudDb(
            url,
            token,
            remoteId,
            localSong.id,
            'cover',
            item?.ext || '.jpg',
            fetchImpl
          );
          if (dl) {
            updateSong(
              localSong.id,
              {
                coverFile: dl.fileName,
                coverUrl: makeMediaUrl(localSong.id, dl.fileName),
              },
              { touchUpdatedAt: false }
            );
            dlCovers++;
          }
        } catch {}
      }

      for (const entry of data.missingCoversOnServer || []) {
        const remoteId = typeof entry === 'string' ? entry : String(entry?.id || '');
        const clientId = typeof entry === 'string' ? entry : String(entry?.clientSongId || remoteId);
        const localSong = findLocalSong(remoteId, clientId);
        if (!remoteId || !localSong || !localSong.coverFile) continue;
        const cf = getMediaFilePath(localSong.id, localSong.coverFile);
        if (!cf || !fs.existsSync(cf)) continue;
        try {
          const ok = await uploadMediaToCloudDb(
            url,
            token,
            remoteId,
            'cover',
            cf,
            path.extname(localSong.coverFile),
            fetchImpl
          );
          if (ok) ulCovers++;
        } catch {}
      }

      const now = Date.now();
      const summary = `DB Synced · +${merged.added} ~${merged.updated} -${merged.deleted} · ↓${dlAudio} ↑${ulAudio} MP3${
        linkedFromMusic > 0 ? ` · ${linkedFromMusic} from Music` : ''
      }`;
      writeSettings({ cloudDbLastAt: now, cloudDbLastStatus: summary });

      if (merged.changed || dlAudio > 0 || dlCovers > 0 || convertedCount > 0 || linkedFromMusic > 0) {
        onChanged?.({ type: 'cloud_db', ...merged, dlAudio, ulAudio });
      }

      // Optional mirror to Google Drive backup plan when enabled
      let driveResult = null;
      if (mirrorToDriveAfter && isDriveBackupConfigured(readSettings())) {
        driveResult = await syncWithDriveBackup({ onChanged, mirrorToMusic, fetchImpl }).catch((e) => ({
          ok: false,
          error: e?.message || 'Drive mirror failed',
        }));
      }

      return {
        ok: true,
        backend: 'cloud-db',
        lastAt: now,
        status: summary,
        added: merged.added,
        updated: merged.updated,
        deleted: merged.deleted,
        dlAudio,
        ulAudio,
        dlCovers,
        ulCovers,
        converted: convertedCount,
        linkedFromMusic,
        driveResult,
      };
    } catch (err) {
      const msg = err?.message || 'Cloud DB sync error.';
      writeSettings({ cloudDbLastStatus: `Error: ${msg.slice(0, 140)}` });

      // Automatic Backup Plan: fall back to Google Drive folder / Web App if primary DB failed!
      if (fallbackToDrive && isDriveBackupConfigured(readSettings())) {
        const fb = await syncWithDriveBackup({ onChanged, mirrorToMusic, fetchImpl }).catch((e) => ({
          ok: false,
          error: e?.message || 'Drive fallback failed',
        }));
        if (fb?.ok) {
          return {
            ok: true,
            backend: 'drive-fallback',
            primaryError: msg,
            ...fb,
            status: `Primary DB offline → Backup Drive ✓ (${fb.status})`,
          };
        }
      }

      return { ok: false, error: msg, code: 'CLOUD_DB_ERROR' };
    } finally {
      _dbSyncInFlight = null;
      if (_dbPendingResync) {
        const nextCb = _dbPendingOnChanged || onChanged;
        _dbPendingResync = false;
        _dbPendingOnChanged = null;
        setTimeout(() => {
          syncWithCloudDb({
            onChanged: nextCb,
            convertToMp3,
            mirrorToMusic,
            fallbackToDrive,
            mirrorToDriveAfter,
            fetchImpl,
          }).catch(() => {});
        }, 200);
      }
    }
  })();

  return _dbSyncInFlight;
}

// ---------------------------------------------------------------------------
// Backup Plan: Google Drive Folder (Local Sync Folder + Apps Script Web App)
// ---------------------------------------------------------------------------

async function syncWithLocalDriveFolder(driveDir, { mirrorToMusic = true } = {}) {
  const root = path.resolve(driveDir);
  const mediaRoot = path.join(root, 'media');
  fs.mkdirSync(mediaRoot, { recursive: true });

  const snapPath = path.join(root, DRIVE_SNAPSHOT_NAME);
  let merged = { added: 0, updated: 0, deleted: 0, changed: false };
  if (fs.existsSync(snapPath)) {
    try {
      const remoteSnap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
      if (remoteSnap && Array.isArray(remoteSnap.songs)) {
        merged = mergeSyncState(remoteSnap);
      }
    } catch {
      // ignore corrupted snapshot and overwrite with merged state
    }
  }

  let dlAudio = 0;
  let ulAudio = 0;
  const db = getRawDb();

  for (const s of db.songs) {
    const safeId = String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) continue;
    const driveSongDir = path.join(mediaRoot, safeId);
    const localAudio = s.audioFile ? getMediaFilePath(s.id, s.audioFile) : null;
    const hasLocalAudio = Boolean(localAudio && fs.existsSync(localAudio) && fs.statSync(localAudio).size >= 1024);

    let driveAudioPath = null;
    let driveAudioExt = '';
    if (fs.existsSync(driveSongDir)) {
      const files = fs.readdirSync(driveSongDir).filter((f) => /^audio\.[a-z0-9]+$/i.test(f));
      files.sort((a, b) => (a.endsWith('.mp3') ? -1 : b.endsWith('.mp3') ? 1 : 0));
      if (files[0]) {
        const cand = path.join(driveSongDir, files[0]);
        if (fs.statSync(cand).size >= 1024) {
          driveAudioPath = cand;
          driveAudioExt = path.extname(files[0]).toLowerCase();
        }
      }
    }

    if (!hasLocalAudio && driveAudioPath) {
      const lDir = ensureSongMediaDir(s.id);
      const fname = `audio${driveAudioExt}`;
      const dest = path.join(lDir, fname);
      fs.copyFileSync(driveAudioPath, dest);
      updateSong(
        s.id,
        {
          audioFile: fname,
          audioMime: MUSIC_MIME_BY_EXT[driveAudioExt] || 'audio/mpeg',
          audioUrl: makeMediaUrl(s.id, fname),
          audioSource: s.audioSource && s.audioSource !== 'embed' ? s.audioSource : 'drive-backup',
          audioProtected: false,
        },
        { touchUpdatedAt: false }
      );
      if (mirrorToMusic) {
        await ensureSongAudioAsMp3AndMirror(s.id, { convertToMp3: false, mirrorToMusic: true });
      }
      dlAudio++;
    } else if (
      hasLocalAudio &&
      (!driveAudioPath || (path.extname(localAudio).toLowerCase() === '.mp3' && driveAudioExt !== '.mp3'))
    ) {
      fs.mkdirSync(driveSongDir, { recursive: true });
      const lExt = path.extname(localAudio).toLowerCase() || '.mp3';
      const dName = `audio${lExt}`;
      const dPath = path.join(driveSongDir, dName);
      removeOtherVariantFiles(driveSongDir, 'audio', dName);
      fs.copyFileSync(localAudio, dPath);
      ulAudio++;
    }

    // Covers
    const localCover = s.coverFile ? getMediaFilePath(s.id, s.coverFile) : null;
    const hasLocalCover = Boolean(localCover && fs.existsSync(localCover) && fs.statSync(localCover).size >= 128);
    let driveCoverPath = null;
    if (fs.existsSync(driveSongDir)) {
      const cf = fs.readdirSync(driveSongDir).find((f) => /^cover\.[a-z0-9]+$/i.test(f));
      if (cf) driveCoverPath = path.join(driveSongDir, cf);
    }
    if (!hasLocalCover && driveCoverPath) {
      const cExt = path.extname(driveCoverPath).toLowerCase() || '.jpg';
      const cName = `cover${cExt}`;
      const lDir = ensureSongMediaDir(s.id);
      fs.copyFileSync(driveCoverPath, path.join(lDir, cName));
      updateSong(s.id, { coverFile: cName, coverUrl: makeMediaUrl(s.id, cName) }, { touchUpdatedAt: false });
    } else if (hasLocalCover && !driveCoverPath) {
      fs.mkdirSync(driveSongDir, { recursive: true });
      const cExt = path.extname(localCover).toLowerCase() || '.jpg';
      fs.copyFileSync(localCover, path.join(driveSongDir, `cover${cExt}`));
    }
  }

  // Write merged snapshot atomically to Google Drive folder
  const nextSnap = buildPortableSnap();
  const tmpSnap = `${snapPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpSnap, JSON.stringify(nextSnap, null, 2), 'utf8');
  fs.renameSync(tmpSnap, snapPath);

  return { merged, dlAudio, ulAudio, mode: 'folder', path: root };
}

async function syncWithDriveWebApp(webAppUrl, token, { mirrorToMusic = true, fetchImpl = fetch } = {}) {
  const cleanUrl = String(webAppUrl || '').trim();
  const q = new URLSearchParams({ action: 'read_snapshot', token });
  const rRes = await fetchImpl(`${cleanUrl}?${q.toString()}`, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  });
  if (!rRes.ok) throw new Error(`Drive Web App read HTTP ${rRes.status}`);
  const rJson = await rRes.json();
  if (!rJson?.ok) throw new Error(rJson?.error || 'Drive Web App rejected token.');

  let merged = { added: 0, updated: 0, deleted: 0, changed: false };
  if (rJson.exists && rJson.snapshot && Array.isArray(rJson.snapshot.songs)) {
    merged = mergeSyncState(rJson.snapshot);
  }

  const remoteMedia = rJson.media && typeof rJson.media === 'object' ? rJson.media : {};
  let dlAudio = 0;
  let ulAudio = 0;

  for (const s of getRawDb().songs) {
    const rm = remoteMedia[s.id] || { hasAudio: false, hasCover: false };
    const localAudio = s.audioFile ? getMediaFilePath(s.id, s.audioFile) : null;
    const hasLocalAudio = Boolean(localAudio && fs.existsSync(localAudio) && fs.statSync(localAudio).size >= 1024);

    if (!hasLocalAudio && rm.hasAudio) {
      try {
        const dq = new URLSearchParams({ action: 'download_media', songId: s.id, kind: 'audio', token });
        const dr = await fetchImpl(`${cleanUrl}?${dq.toString()}`, {
          redirect: 'follow',
          signal: AbortSignal.timeout(60000),
        });
        const dj = await dr.json();
        if (dj?.ok && dj.dataB64) {
          const buf = Buffer.from(dj.dataB64, 'base64');
          if (buf.length >= 1024 && isValidRawAudioBuffer(buf)) {
            const ext = MUSIC_MIME_BY_EXT[dj.ext] ? dj.ext : '.mp3';
            const fname = `audio${ext}`;
            const lDir = ensureSongMediaDir(s.id);
            fs.writeFileSync(path.join(lDir, fname), buf);
            updateSong(
              s.id,
              {
                audioFile: fname,
                audioMime: MUSIC_MIME_BY_EXT[ext] || 'audio/mpeg',
                audioUrl: makeMediaUrl(s.id, fname),
                audioSource: 'drive-backup',
                audioProtected: false,
              },
              { touchUpdatedAt: false }
            );
            if (mirrorToMusic) {
              await ensureSongAudioAsMp3AndMirror(s.id, { convertToMp3: false, mirrorToMusic: true });
            }
            dlAudio++;
          }
        }
      } catch {}
    } else if (hasLocalAudio && !rm.hasAudio) {
      // Apps Script POST body cap ~30 MB base64 (skip giant WAV > 22 MB)
      const stat = fs.statSync(localAudio);
      if (stat.size <= 22 * 1024 * 1024) {
        try {
          const ext = path.extname(localAudio).toLowerCase() || '.mp3';
          const ur = await fetchImpl(cleanUrl, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'upload_media',
              token,
              songId: s.id,
              kind: 'audio',
              ext,
              mimeType: MUSIC_MIME_BY_EXT[ext] || 'audio/mpeg',
              dataB64: fs.readFileSync(localAudio).toString('base64'),
            }),
            signal: AbortSignal.timeout(90000),
          });
          const uj = await ur.json();
          if (uj?.ok) ulAudio++;
        } catch {}
      }
    }
  }

  // Write merged snapshot
  const wRes = await fetchImpl(cleanUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'write_snapshot',
      token,
      snapshot: buildPortableSnap(),
    }),
    signal: AbortSignal.timeout(30000),
  });
  const wJson = await wRes.json();
  if (!wJson?.ok) throw new Error(wJson?.error || 'Drive Web App write_snapshot failed.');

  return { merged, dlAudio, ulAudio, mode: 'webapp' };
}

export async function syncWithDriveBackup({
  onChanged = null,
  mirrorToMusic = true,
  fetchImpl = fetch,
} = {}) {
  if (_driveSyncInFlight) return _driveSyncInFlight;
  _driveSyncInFlight = (async () => {
    const st = readSettings();
    const dir = String(st.driveBackupDir || '').trim();
    const url = String(st.driveBackupUrl || '').trim();
    const tok = resolveDriveBackupToken(st.driveBackupToken);

    if (!st.driveBackupEnabled || (!dir && !(url && tok))) {
      return { ok: false, skipped: true, error: 'Google Drive backup is not configured.' };
    }

    try {
      let totalAdded = 0;
      let totalUpdated = 0;
      let totalDeleted = 0;
      let dlAudio = 0;
      let ulAudio = 0;
      const modes = [];

      if (dir) {
        const fr = await syncWithLocalDriveFolder(dir, { mirrorToMusic });
        totalAdded += fr.merged.added;
        totalUpdated += fr.merged.updated;
        totalDeleted += fr.merged.deleted;
        dlAudio += fr.dlAudio;
        ulAudio += fr.ulAudio;
        modes.push('Folder');
      }
      if (url && tok) {
        const wr = await syncWithDriveWebApp(url, tok, { mirrorToMusic, fetchImpl });
        totalAdded += wr.merged.added;
        totalUpdated += wr.merged.updated;
        totalDeleted += wr.merged.deleted;
        dlAudio += wr.dlAudio;
        ulAudio += wr.ulAudio;
        modes.push('WebApp');
      }

      const now = Date.now();
      const status = `Drive (${modes.join('+')}) · +${totalAdded} ~${totalUpdated} -${totalDeleted} · ↓${dlAudio} ↑${ulAudio} MP3`;
      writeSettings({ driveBackupLastAt: now, driveBackupLastStatus: status });

      if (totalAdded > 0 || totalUpdated > 0 || totalDeleted > 0 || dlAudio > 0) {
        onChanged?.({ type: 'drive_backup', added: totalAdded, updated: totalUpdated, deleted: totalDeleted, dlAudio });
      }
      return {
        ok: true,
        lastAt: now,
        status,
        added: totalAdded,
        updated: totalUpdated,
        deleted: totalDeleted,
        dlAudio,
        ulAudio,
      };
    } catch (err) {
      const msg = err?.message || 'Google Drive backup failed.';
      writeSettings({ driveBackupLastStatus: `Error: ${msg.slice(0, 140)}` });
      return { ok: false, error: msg, code: 'DRIVE_BACKUP_ERROR' };
    } finally {
      _driveSyncInFlight = null;
    }
  })();

  return _driveSyncInFlight;
}

/**
 * Single-track recovery helper: checks ~/Music/LyricStage & ~/Music first,
 * then primary Cloud DB, then Google Drive backup folder/WebApp.
 */
export async function tryRecoverSongAudioFromStorage(
  song,
  { convertToMp3 = true, mirrorToMusic = true, fetchImpl = fetch } = {}
) {
  if (!song) return null;
  const st = readSettings();

  // 1) Local Music/LyricStage or Music folder
  const fromMusic = findMatchingAudioInMusicFolder(song, st.musicFolderDir || '');
  if (fromMusic) {
    try {
      const head = Buffer.alloc(16);
      const fd = fs.openSync(fromMusic.fullPath, 'r');
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
      if (isValidRawAudioBuffer(head)) {
        const mediaDir = ensureSongMediaDir(song.id);
        const fname = `audio${fromMusic.ext}`;
        fs.copyFileSync(fromMusic.fullPath, path.join(mediaDir, fname));
        removeOtherVariantFiles(mediaDir, 'audio', fname);
        updateSong(
          song.id,
          {
            audioFile: fname,
            audioMime: fromMusic.mimeType,
            audioUrl: makeMediaUrl(song.id, fname),
            audioSource: 'music-folder',
            audioProtected: false,
          },
          { touchUpdatedAt: false }
        );
        const res = await ensureSongAudioAsMp3AndMirror(song.id, { convertToMp3, mirrorToMusic });
        return { source: 'music-folder', song: res.song, musicMirror: res.musicMirror };
      }
    } catch {}
  }

  // 2) Primary Cloud DB
  if (isCloudDbConfigured(st)) {
    const dl = await downloadMediaFromCloudDb(
      st.cloudDbUrl,
      resolveCloudDbToken(st.cloudDbToken),
      song.id,
      song.id,
      'audio',
      '.mp3',
      fetchImpl
    ).catch(() => null);
    if (dl) {
      updateSong(
        song.id,
        {
          audioFile: dl.fileName,
          audioMime: dl.mimeType,
          audioUrl: makeMediaUrl(song.id, dl.fileName),
          audioSource: 'cloud-db',
          audioProtected: false,
        },
        { touchUpdatedAt: false }
      );
      const res = await ensureSongAudioAsMp3AndMirror(song.id, { convertToMp3, mirrorToMusic });
      return { source: 'cloud-db', song: res.song, musicMirror: res.musicMirror };
    }
  }

  // 3) Local Google Drive backup folder
  const dDir = String(st.driveBackupDir || '').trim();
  if (st.driveBackupEnabled && dDir) {
    const safeId = String(song.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const sd = path.join(path.resolve(dDir), 'media', safeId);
    if (fs.existsSync(sd)) {
      const f = fs.readdirSync(sd).find((x) => /^audio\.[a-z0-9]+$/i.test(x));
      if (f) {
        const ext = path.extname(f).toLowerCase() || '.mp3';
        const mediaDir = ensureSongMediaDir(song.id);
        fs.copyFileSync(path.join(sd, f), path.join(mediaDir, `audio${ext}`));
        removeOtherVariantFiles(mediaDir, 'audio', `audio${ext}`);
        updateSong(
          song.id,
          {
            audioFile: `audio${ext}`,
            audioMime: MUSIC_MIME_BY_EXT[ext] || 'audio/mpeg',
            audioUrl: makeMediaUrl(song.id, `audio${ext}`),
            audioSource: 'drive-backup',
            audioProtected: false,
          },
          { touchUpdatedAt: false }
        );
        const res = await ensureSongAudioAsMp3AndMirror(song.id, { convertToMp3, mirrorToMusic });
        return { source: 'drive-backup', song: res.song, musicMirror: res.musicMirror };
      }
    }
  }

  // 4) Google Drive Apps Script Web App
  const dUrl = String(st.driveBackupUrl || '').trim();
  const dTok = resolveDriveBackupToken(st.driveBackupToken);
  if (st.driveBackupEnabled && dUrl && dTok) {
    try {
      const dq = new URLSearchParams({ action: 'download_media', songId: song.id, kind: 'audio', token: dTok });
      const dr = await fetchImpl(`${dUrl}?${dq.toString()}`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(45000),
      });
      const dj = await dr.json();
      if (dj?.ok && dj.dataB64) {
        const buf = Buffer.from(dj.dataB64, 'base64');
        if (buf.length >= 1024 && isValidRawAudioBuffer(buf)) {
          const ext = MUSIC_MIME_BY_EXT[dj.ext] ? dj.ext : '.mp3';
          const fname = `audio${ext}`;
          const mediaDir = ensureSongMediaDir(song.id);
          fs.writeFileSync(path.join(mediaDir, fname), buf);
          removeOtherVariantFiles(mediaDir, 'audio', fname);
          updateSong(
            song.id,
            {
              audioFile: fname,
              audioMime: MUSIC_MIME_BY_EXT[ext] || 'audio/mpeg',
              audioUrl: makeMediaUrl(song.id, fname),
              audioSource: 'drive-backup',
              audioProtected: false,
            },
            { touchUpdatedAt: false }
          );
          const res = await ensureSongAudioAsMp3AndMirror(song.id, { convertToMp3, mirrorToMusic });
          return { source: 'drive-backup', song: res.song, musicMirror: res.musicMirror };
        }
      }
    } catch {}
  }

  return null;
}
