import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const DATA_DIR = process.env.LYRICSTAGE_DATA_DIR
  ? path.resolve(process.env.LYRICSTAGE_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const LIBRARY_PATH = path.join(DATA_DIR, 'library.json');
export const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
export const SYNC_DEVICES_PATH = path.join(DATA_DIR, 'sync-devices.json');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');
export const DEFAULT_PORT = Number(process.env.PORT) || 4785;
export const DEFAULT_CLOUD_DB_URL = '';
export const DEFAULT_OWNER_EMAIL = '';

export const GEMINI_MODELS = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Fastest & Recommended)',
    thinkingLevel: 'minimal',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Best Lyric Nuance & Timing)',
    thinkingLevel: 'low',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite (Ultra-Fast Backup)',
    thinkingLevel: 'minimal',
  },
  {
    id: 'gemma-4-31b-it',
    label: 'Gemma 4 31B (Open Text Fallback)',
    thinkingLevel: null,
  },
];

export const TARGET_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', rtl: false },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true },
  { code: 'fr', name: 'French', nativeName: 'Français', rtl: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', rtl: false },
  { code: 'de', name: 'German', nativeName: 'Deutsch', rtl: false },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', rtl: false },
  { code: 'ko', name: 'Korean', nativeName: '한국어', rtl: false },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', rtl: false },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', rtl: false },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', rtl: false },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', rtl: false },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', rtl: false },
  { code: 'zh-Hans', name: 'Chinese (Simplified)', nativeName: '简体中文', rtl: false },
];

const RTL_CODES = new Set(['ar', 'he', 'iw', 'fa', 'ur', 'ps', 'sd', 'yi', 'ku', 'ug']);

export function isRtlLanguage(code) {
  if (!code || typeof code !== 'string') return false;
  return RTL_CODES.has(code.toLowerCase().split(/[-_]/)[0]);
}

export function getLanguageInfo(code) {
  const clean = String(code || 'en').toLowerCase();
  return (
    TARGET_LANGUAGES.find((l) => l.code.toLowerCase() === clean) ||
    TARGET_LANGUAGES.find((l) => l.code.toLowerCase().split('-')[0] === clean.split('-')[0]) || {
      code: clean,
      name: clean.toUpperCase(),
      nativeName: clean.toUpperCase(),
      rtl: isRtlLanguage(clean),
    }
  );
}

export const DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  autoSyncOnImport: true,
  autoMoodWithAi: true,
  autoPhoneticOnForeign: true,
  defaultViewMode: 'stage', // 'stage' | 'subtitle'
  defaultLyricTrack: 'original', // 'original' | 'english' | 'phonetic' | 'lang:<code>'
  secondaryLyricTrack: 'none', // 'none' | 'original' | 'english' | 'phonetic' | 'lang:<code>'
  customLang: 'ar',
  autoTranslateOnImport: false, // optional: off by default; when enabled, newly added songs translate automatically
  autoTranslateLang: 'en', // 'en' (English) | 'phonetic' | any TARGET_LANGUAGES code (e.g. 'ar', 'fr', 'es')
  subtitleBackdrop: 'subtle', // 'none' | 'subtle' | 'solid'
  fontScale: 1.0,
  reducedMotion: false,
  useCoverPalette: true,
  // Music folder export & auto-discovery
  musicFolderDir: '', // empty -> OS ~/Music/LyricStage
  autoMirrorMusicFolder: true,
  // Primary Cloud Database & MP3 Storage (private PHP + MySQL API)
  cloudDbEnabled: false,
  cloudDbUrl: '',
  cloudDbToken: '', // stored strictly locally (SHA-256 hash lives on server)
  cloudDbLastAt: 0,
  cloudDbLastStatus: '',
  // Backup Plan: Google Drive folder (local synced folder OR Apps Script Web App)
  driveBackupEnabled: false,
  driveBackupDir: '', // e.g. G:\My Drive\LyricStage
  driveBackupUrl: '', // optional https://script.google.com/macros/s/.../exec
  driveBackupToken: '', // stored strictly locally
  driveBackupLastAt: 0,
  driveBackupLastStatus: '',
  // Dual Sync (Private GitHub JSON cloud vault + LAN pairing)
  syncDeviceId: '',
  syncDeviceName: '',
  cloudSyncEnabled: false,
  cloudSyncRepo: '', // optional private sync repo (owner-configured)
  cloudSyncToken: '', // GitHub PAT with repo scope (stored strictly locally)
  cloudSyncBranch: 'main',
  cloudSyncIntervalMin: 5,
  cloudSyncLastAt: 0,
  cloudSyncLastStatus: '',
  // Account sign-in metadata (zero-Firebase Google OAuth / Email+Password via PHP server)
  accountEmail: '',
  accountName: '',
  accountPicture: '',
  accountProvider: '',
  accountLoggedInAt: 0,
  lanModeEnabled: false,
};

export function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

function atomicWriteJson(filePath, data) {
  ensureDataDirs();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function readSettings() {
  ensureDataDirs();
  let stored = {};
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      stored = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) || {};
    }
  } catch {
    stored = {};
  }
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  if (!merged.syncDeviceId) {
    merged.syncDeviceId = `pc_${crypto.randomBytes(6).toString('hex')}`;
  }
  if (!merged.syncDeviceName) {
    try {
      merged.syncDeviceName = os.hostname() || 'LyricStage PC';
    } catch {
      merged.syncDeviceName = 'LyricStage PC';
    }
  }
  if (!GEMINI_MODELS.some((m) => m.id === merged.model)) {
    merged.model = DEFAULT_SETTINGS.model;
  }
  return merged;
}

export function writeSettings(patch) {
  const current = readSettings();
  const next = { ...current };
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    if (
      k === 'apiKey' ||
      k === 'cloudSyncToken' ||
      k === 'cloudDbToken' ||
      k === 'driveBackupToken'
    ) {
      if (typeof v === 'string' && v !== '__KEEP__') {
        next[k] = v.trim();
      }
      continue;
    }
    next[k] = v;
  }
  if (!GEMINI_MODELS.some((m) => m.id === next.model)) {
    next.model = DEFAULT_SETTINGS.model;
  }
  atomicWriteJson(SETTINGS_PATH, next);
  return next;
}

export function resolveApiKey(explicitKey) {
  if (explicitKey && String(explicitKey).trim() && explicitKey !== '__KEEP__') {
    return String(explicitKey).trim();
  }
  const settings = readSettings();
  if (settings.apiKey && settings.apiKey.trim()) {
    return settings.apiKey.trim();
  }
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

export function resolveCloudToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim() && explicitToken !== '__KEEP__') {
    return String(explicitToken).trim();
  }
  const settings = readSettings();
  return (settings.cloudSyncToken || process.env.LYRICSTAGE_SYNC_TOKEN || '').trim();
}

export function resolveCloudDbToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim() && explicitToken !== '__KEEP__') {
    return String(explicitToken).trim();
  }
  const settings = readSettings();
  return (settings.cloudDbToken || process.env.LYRICSTAGE_CLOUD_DB_TOKEN || '').trim();
}

export function resolveDriveBackupToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim() && explicitToken !== '__KEEP__') {
    return String(explicitToken).trim();
  }
  const settings = readSettings();
  return (settings.driveBackupToken || process.env.LYRICSTAGE_DRIVE_BACKUP_TOKEN || '').trim();
}

function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

export function sanitizeSettingsForClient(settings) {
  const effectiveKey = resolveApiKey(settings?.apiKey);
  const keySource = settings?.apiKey
    ? 'saved'
    : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
      ? 'env'
      : 'none';
  const masked = maskSecret(effectiveKey);

  const effectiveCloudToken = resolveCloudToken(settings?.cloudSyncToken);
  const cloudTokenMasked = maskSecret(effectiveCloudToken);

  const effectiveDbToken = resolveCloudDbToken(settings?.cloudDbToken);
  const cloudDbTokenMasked = maskSecret(effectiveDbToken);

  const effectiveDriveToken = resolveDriveBackupToken(settings?.driveBackupToken);
  const driveBackupTokenMasked = maskSecret(effectiveDriveToken);

  const defaultMusicDir = path.join(os.homedir(), 'Music', 'LyricStage');
  const resolvedMusicFolderDir = String(
    settings?.musicFolderDir || process.env.LYRICSTAGE_MUSIC_DIR || defaultMusicDir
  ).trim();

  return {
    ...settings,
    apiKey: undefined,
    cloudSyncToken: undefined,
    cloudDbToken: undefined,
    driveBackupToken: undefined,
    hasApiKey: Boolean(effectiveKey),
    apiKeyMasked: masked,
    apiKeySource: keySource,
    hasCloudToken: Boolean(effectiveCloudToken),
    cloudTokenMasked,
    hasCloudDbToken: Boolean(effectiveDbToken),
    cloudDbTokenMasked,
    hasDriveBackupToken: Boolean(effectiveDriveToken),
    driveBackupTokenMasked,
    resolvedMusicFolderDir,
    models: GEMINI_MODELS,
    languages: TARGET_LANGUAGES,
  };
}

export function getExtensionKeyPath() {
  return path.join(ROOT_DIR, '..', 'yt-karaoke-translator', 'src', 'lib', 'languages.js');
}

/**
 * Explicitly invoked only when the user clicks "Import key from yt-karaoke-translator"
 * inside Settings so no secret is ever hardcoded inside LyricStage source code.
 */
export function importKeyFromExtension() {
  const extPath = getExtensionKeyPath();
  if (!fs.existsSync(extPath)) {
    return { ok: false, message: 'yt-karaoke-translator extension folder not found.' };
  }
  const src = fs.readFileSync(extPath, 'utf8');
  const match = src.match(/BUILTIN_API_KEY\s*=\s*['"]([^'"]+)['"]/);
  if (!match || !match[1].trim()) {
    return { ok: false, message: 'No saved key found inside yt-karaoke-translator.' };
  }
  writeSettings({ apiKey: match[1].trim() });
  return { ok: true, message: 'Imported API key from yt-karaoke-translator into local settings.' };
}
