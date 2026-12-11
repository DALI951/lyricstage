import crypto from 'node:crypto';
import {
  DEFAULT_CLOUD_DB_URL,
  DEFAULT_OWNER_EMAIL,
  readSettings,
  resolveApiKey,
  resolveCloudDbToken,
  resolveCloudToken,
  resolveDriveBackupToken,
  writeSettings,
} from './config.js';

function hasRealServerUrl(url) {
  const s = String(url || '').trim();
  return Boolean(s) && !/your-server|example.com/i.test(s);
}
import { normalizeCloudDbUrl } from './cloud-media-sync.js';

const _pendingGoogleOAuth = new Map();
const OAUTH_TTL_MS = 10 * 60 * 1000;

function base64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function cleanupExpiredOAuth() {
  const now = Date.now();
  for (const [k, v] of _pendingGoogleOAuth.entries()) {
    if (!v || now - v.createdAt > OAUTH_TTL_MS) {
      _pendingGoogleOAuth.delete(k);
    }
  }
}

export function resolveServerUrl(rawUrl) {
  const st = readSettings();
  const candidate = String(rawUrl || st.cloudDbUrl || DEFAULT_CLOUD_DB_URL).trim();
  const normalized = normalizeCloudDbUrl(candidate);
  return normalized || '';
}

export async function fetchServerAuthConfig(rawServerUrl, fetchImpl = fetch) {
  const serverUrl = resolveServerUrl(rawServerUrl);
  const res = await fetchImpl(`${serverUrl}?action=auth_config`, {
    method: 'GET',
    headers: { 'User-Agent': 'LyricStage-Desktop/2.4.0' },
    signal: AbortSignal.timeout(12000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Server auth_config failed (HTTP ${res.status})`);
  }
  return {
    ok: true,
    serverUrl,
    ownerEmailHint: data.ownerEmailHint || '',
    googleEnabled: Boolean(data.googleEnabled && data.googleClientId),
    googleClientId: String(data.googleClientId || ''),
    passwordEnabled: Boolean(data.passwordEnabled),
    hasProfileBundle: Boolean(data.hasProfileBundle),
  };
}

export function applyAccountBundleToSettings(serverUrl, account, bundle) {
  const cleanUrl = resolveServerUrl(serverUrl);
  const b = bundle && typeof bundle === 'object' ? bundle : {};
  const acc = account && typeof account === 'object' ? account : {};
  const patch = {
    cloudDbEnabled: true,
    cloudDbUrl: cleanUrl,
    accountEmail: String(acc.email || b.ownerEmail || DEFAULT_OWNER_EMAIL).trim().toLowerCase(),
    accountName: String(acc.name || b.accountName || acc.email || DEFAULT_OWNER_EMAIL).trim(),
    accountPicture: String(acc.picture || b.accountPicture || '').trim(),
    accountProvider: String(acc.provider || 'password').trim(),
    accountLoggedInAt: Date.now(),
  };

  if (b.cloudDbToken) patch.cloudDbToken = String(b.cloudDbToken).trim();
  if (b.apiKey) patch.apiKey = String(b.apiKey).trim();
  if (b.model) patch.model = String(b.model).trim();
  if (b.customLang) patch.customLang = String(b.customLang).trim();

  if (typeof b.driveBackupEnabled === 'boolean') {
    patch.driveBackupEnabled = b.driveBackupEnabled;
  }
  if (b.driveBackupUrl) {
    patch.driveBackupUrl = String(b.driveBackupUrl).trim();
    if (patch.driveBackupEnabled === undefined) patch.driveBackupEnabled = true;
  }
  if (b.driveBackupToken) {
    patch.driveBackupToken = String(b.driveBackupToken).trim();
  }
  if (b.driveBackupDir) {
    patch.driveBackupDir = String(b.driveBackupDir).trim();
  }

  if (typeof b.cloudSyncEnabled === 'boolean') {
    patch.cloudSyncEnabled = b.cloudSyncEnabled;
  }
  if (b.cloudSyncRepo) patch.cloudSyncRepo = String(b.cloudSyncRepo).trim();
  if (b.cloudSyncBranch) patch.cloudSyncBranch = String(b.cloudSyncBranch).trim();
  if (b.cloudSyncToken) {
    patch.cloudSyncToken = String(b.cloudSyncToken).trim();
    if (patch.cloudSyncEnabled === undefined) patch.cloudSyncEnabled = true;
  }

  return writeSettings(patch);
}

export async function createGoogleAuthStart({ serverUrl, port, emailHint } = {}, fetchImpl = fetch) {
  cleanupExpiredOAuth();
  const cfg = await fetchServerAuthConfig(serverUrl, fetchImpl);
  if (!cfg.googleEnabled || !cfg.googleClientId) {
    const err = new Error(
      'Google OAuth Client ID is not configured on your server yet. Sign in with Email & Password or add your Google OAuth Client ID in Settings.'
    );
    err.code = 'GOOGLE_NOT_CONFIGURED';
    throw err;
  }

  const state = crypto.randomBytes(24).toString('hex');
  const codeVerifier = base64Url(crypto.randomBytes(48));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const listenPort = Number(port) || 4785;
  const redirectUri = `http://127.0.0.1:${listenPort}/api/auth/google/callback`;

  _pendingGoogleOAuth.set(state, {
    serverUrl: cfg.serverUrl,
    codeVerifier,
    redirectUri,
    createdAt: Date.now(),
  });

  const params = new URLSearchParams({
    client_id: cfg.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
    login_hint: String(emailHint || DEFAULT_OWNER_EMAIL).trim(),
  });

  return {
    ok: true,
    state,
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri,
  };
}

export async function completeGoogleAuthCallback({ code, state } = {}, fetchImpl = fetch) {
  cleanupExpiredOAuth();
  const pending = _pendingGoogleOAuth.get(String(state || ''));
  if (!pending) {
    throw new Error('Google sign-in session expired or invalid. Please try again.');
  }
  _pendingGoogleOAuth.delete(String(state));

  const res = await fetchImpl(`${pending.serverUrl}?action=google_exchange`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'LyricStage-Desktop/2.4.0',
    },
    body: JSON.stringify({
      code: String(code || '').trim(),
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.redirectUri,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Google sign-in failed (HTTP ${res.status})`);
  }

  const settings = applyAccountBundleToSettings(pending.serverUrl, data.account, data.bundle);
  return { ok: true, account: data.account, settings };
}

export async function loginWithPassword({ serverUrl, email, password } = {}, fetchImpl = fetch) {
  const cleanUrl = resolveServerUrl(serverUrl);
  const res = await fetchImpl(`${cleanUrl}?action=account_login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'LyricStage-Desktop/2.4.0',
    },
    body: JSON.stringify({
      email: String(email || '').trim().toLowerCase(),
      password: String(password || ''),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Login failed (HTTP ${res.status})`);
  }
  const settings = applyAccountBundleToSettings(cleanUrl, data.account, data.bundle);
  return { ok: true, account: data.account, settings };
}

export async function loginWithDirectToken({ serverUrl, token, email } = {}, fetchImpl = fetch) {
  const cleanUrl = resolveServerUrl(serverUrl);
  const cleanTok = String(token || '').trim();
  if (!cleanTok || cleanTok.length < 16) {
    throw new Error('Please paste a valid LyricStage Cloud API token.');
  }
  const res = await fetchImpl(`${cleanUrl}?action=status`, {
    method: 'GET',
    headers: {
      'X-LyricStage-Token': cleanTok,
      Authorization: `Bearer ${cleanTok}`,
      'User-Agent': 'LyricStage-Desktop/2.4.0',
    },
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Token verification failed (HTTP ${res.status})`);
  }
  const settings = writeSettings({
    cloudDbEnabled: true,
    cloudDbUrl: cleanUrl,
    cloudDbToken: cleanTok,
    accountEmail: String(email || DEFAULT_OWNER_EMAIL).trim().toLowerCase(),
    accountName: String(email || DEFAULT_OWNER_EMAIL).trim(),
    accountProvider: 'token',
    accountLoggedInAt: Date.now(),
  });
  return {
    ok: true,
    account: {
      email: settings.accountEmail,
      name: settings.accountName,
      picture: '',
      provider: 'token',
    },
    settings,
  };
}

export async function publishAccountBundleToServer(
  { password, ownerEmail, googleClientId, googleClientSecret } = {},
  fetchImpl = fetch
) {
  const st = readSettings();
  const serverUrl = resolveServerUrl(st.cloudDbUrl);
  const dbToken = resolveCloudDbToken(st.cloudDbToken);
  if (!dbToken) {
    throw new Error('Connect your PHP Cloud DB token first before saving the account bundle.');
  }

  const email = String(ownerEmail || st.accountEmail || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  const bundle = {
    ownerEmail: email,
    accountName: st.accountName || email,
    accountPicture: st.accountPicture || '',
    cloudDbUrl: serverUrl,
    cloudDbToken: dbToken,
    apiKey: resolveApiKey(st.apiKey),
    model: st.model,
    customLang: st.customLang,
    driveBackupEnabled: Boolean(st.driveBackupEnabled),
    driveBackupUrl: st.driveBackupUrl || '',
    driveBackupToken: resolveDriveBackupToken(st.driveBackupToken),
    driveBackupDir: st.driveBackupDir || '',
    cloudSyncEnabled: Boolean(st.cloudSyncEnabled),
    cloudSyncRepo: st.cloudSyncRepo || '',
    cloudSyncBranch: st.cloudSyncBranch || 'main',
    cloudSyncToken: resolveCloudToken(st.cloudSyncToken),
    updatedAt: Date.now(),
  };

  const payload = { ownerEmail: email, bundle };
  if (typeof password === 'string' && password.length >= 4) {
    payload.password = password;
  }
  if (typeof googleClientId === 'string') {
    payload.googleClientId = googleClientId.trim();
  }
  if (typeof googleClientSecret === 'string') {
    payload.googleClientSecret = googleClientSecret.trim();
  }

  const res = await fetchImpl(`${serverUrl}?action=save_account_bundle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-LyricStage-Token': dbToken,
      Authorization: `Bearer ${dbToken}`,
      'User-Agent': 'LyricStage-Desktop/2.4.0',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Could not save account bundle (HTTP ${res.status})`);
  }

  writeSettings({
    accountEmail: email,
    accountName: st.accountName || email,
    accountLoggedInAt: st.accountLoggedInAt || Date.now(),
  });

  return data;
}

export function logoutLocalAccount() {
  return writeSettings({
    accountEmail: '',
    accountName: '',
    accountPicture: '',
    accountProvider: '',
    accountLoggedInAt: 0,
    cloudDbEnabled: false,
    cloudDbToken: '',
    driveBackupEnabled: false,
    driveBackupToken: '',
    cloudSyncEnabled: false,
    cloudSyncToken: '',
    apiKey: '',
  });
}
