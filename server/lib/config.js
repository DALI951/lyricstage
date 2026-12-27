import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = process.env.LYRICSTAGE_APP_ROOT
  ? path.resolve(process.env.LYRICSTAGE_APP_ROOT)
  : path.resolve(__dirname, '..', '..');
export const DATA_DIR = process.env.LYRICSTAGE_DATA_DIR
  ? path.resolve(process.env.LYRICSTAGE_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const LIBRARY_PATH = path.join(DATA_DIR, 'library.json');
export const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
export const SYNC_DEVICES_PATH = path.join(DATA_DIR, 'sync-devices.json');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');
export const DEFAULT_PORT = Number(process.env.PORT) || 4785;
// Flipped automatically to SOLO_EDITION = true / 'DALI951/lyricstage-ayoub' by scripts/sync-to-ayoub.mjs
export const SOLO_EDITION = false;
export const GITHUB_REPO = 'DALI951/lyricstage';
export const DEFAULT_CLOUD_DB_URL = '';
export const DEFAULT_OWNER_EMAIL = '';

export const OWNER_CREDENTIAL_KEYS = new Set([
  'apiKey',
  'cloudDbEnabled',
  'cloudDbUrl',
  'cloudDbToken',
  'driveBackupEnabled',
  'driveBackupDir',
  'driveBackupUrl',
  'driveBackupToken',
  'cloudSyncEnabled',
  'cloudSyncRepo',
  'cloudSyncToken',
  'cloudSyncBranch',
  'accountEmail',
  'accountName',
  'accountPicture',
  'accountProvider',
  'accountLoggedInAt',
]);

/**
 * External owner profile path — kept outside the project directory (e.g. ~/.lyricstage-owner/profile.json)
 * so the repo works 100% cleanly for normal users with zero personal credentials, while automatically
 * loading personal cloud/DB credentials when the external file is present on the owner's machine.
 */
export function getOwnerProfilePath() {
  if (process.env.LYRICSTAGE_OWNER_PROFILE !== undefined) {
    const raw = String(process.env.LYRICSTAGE_OWNER_PROFILE).trim();
    return raw ? path.resolve(raw) : '';
  }
  try {
    return path.join(os.homedir(), '.lyricstage-owner', 'profile.json');
  } catch {
    return '';
  }
}

export function readOwnerProfile() {
  const profilePath = getOwnerProfilePath();
  if (!profilePath) return { active: false, path: '', data: null };
  try {
    if (!fs.existsSync(profilePath)) return { active: false, path: profilePath, data: null };
    const parsed = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { active: true, path: profilePath, data: parsed };
    }
  } catch {
    // ignore malformed external owner profile
  }
  return { active: false, path: profilePath, data: null };
}

function writeOwnerProfilePatch(profilePath, patch) {
  if (!profilePath) return;
  let existing = {};
  try {
    if (fs.existsSync(profilePath)) {
      existing = JSON.parse(fs.readFileSync(profilePath, 'utf8')) || {};
    }
  } catch {
    existing = {};
  }
  const next = { ...existing, ...patch, _updatedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(profilePath), { recursive: true });
  const tmpPath = `${profilePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpPath, profilePath);
}

export const GEMINI_MODELS = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium (Recommended — Best AI Audio, Lyrics & Notes)',
    thinkingLevel: 'minimal',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Fastest & Low Cost)',
    thinkingLevel: 'minimal',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Previous Gen Audio & Timing)',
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
  model: 'gemini-helium',
  autoSyncOnImport: true,
  lyricsEnginePolicy: 'new_only', // 'new_only' | 'auto_upgrade_outdated'
  protectManualLyrics: true,
  autoMoodWithAi: true,
  autoPhoneticOnForeign: true,
  defaultViewMode: 'stage', // 'stage' | 'subtitle'
  defaultStageDisplayMode: 'lyrics', // 'lyrics' | 'notes' | 'both' (auto-switches to 'notes' on instrumentals)
  defaultLyricTrack: 'original', // 'original' | 'english' | 'phonetic' | 'lang:<code>'
  secondaryLyricTrack: 'none', // 'none' | 'original' | 'english' | 'phonetic' | 'lang:<code>'
  customLang: 'ar',
  autoTranslateOnImport: false, // optional: off by default; when enabled, newly added songs translate automatically
  autoTranslateLang: 'en', // 'en' (English) | 'phonetic' | any TARGET_LANGUAGES code (e.g. 'ar', 'fr', 'es')
  subtitleBackdrop: 'subtle', // 'none' | 'subtle' | 'solid'
  fontScale: 1.0,
  reducedMotion: false,
  lowEndMode: false,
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
  const owner = readOwnerProfile();
  const overlay = {};
  if (owner.active && owner.data) {
    for (const k of OWNER_CREDENTIAL_KEYS) {
      if (k in owner.data && owner.data[k] !== undefined) {
        overlay[k] = owner.data[k];
      }
    }
  }
  const merged = { ...DEFAULT_SETTINGS, ...overlay, ...stored };
  // If local settings has blank/empty string for an owner credential key while external owner profile has a value, fill it in
  if (owner.active && owner.data) {
    for (const k of OWNER_CREDENTIAL_KEYS) {
      const localVal = stored[k];
      const ownerVal = owner.data[k];
      if ((localVal === undefined || localVal === '' || localVal === false) && ownerVal !== undefined && ownerVal !== '') {
        merged[k] = ownerVal;
      }
    }
  }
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
  const owner = readOwnerProfile();
  const ownerUpdates = {};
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
        if (owner.active) ownerUpdates[k] = next[k];
      }
      continue;
    }
    next[k] = v;
    if (owner.active && OWNER_CREDENTIAL_KEYS.has(k)) {
      ownerUpdates[k] = v;
    }
  }
  if (!GEMINI_MODELS.some((m) => m.id === next.model)) {
    next.model = DEFAULT_SETTINGS.model;
  }
  if (owner.active) {
    if (Object.keys(ownerUpdates).length > 0) {
      writeOwnerProfilePatch(owner.path, ownerUpdates);
    }
    // Keep project-local settings.json clean of owner credentials when running with an external owner profile
    const localSafe = { ...next };
    for (const k of OWNER_CREDENTIAL_KEYS) {
      delete localSafe[k];
    }
    atomicWriteJson(SETTINGS_PATH, localSafe);
  } else {
    atomicWriteJson(SETTINGS_PATH, next);
  }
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

  const owner = readOwnerProfile();
  return {
    ...settings,
    apiKey: undefined,
    cloudSyncToken: undefined,
    cloudDbToken: undefined,
    driveBackupToken: undefined,
    hasApiKey: Boolean(effectiveKey),
    apiKeyMasked: masked,
    apiKeySource: owner.active && owner.data?.apiKey ? 'owner-profile' : keySource,
    ownerProfileActive: Boolean(owner.active),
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
