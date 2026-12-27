import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate settings writes in a temporary data dir so tests never touch real data/settings.json
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricstage-auth-test-'));
process.env.LYRICSTAGE_DATA_DIR = tmpDir;
process.env.LYRICSTAGE_OWNER_PROFILE = '';

const {
  applyAccountBundleToSettings,
  completeGoogleAuthCallback,
  createGoogleAuthStart,
  loginWithPassword,
  logoutLocalAccount,
  publishAccountBundleToServer,
} = await import('../server/lib/auth-service.js');
const { readSettings, SOLO_EDITION } = await import('../server/lib/config.js');

test('Google OAuth PKCE start + callback applies full connection bundle', { skip: SOLO_EDITION ? 'account / OAuth removed in the Ayoub edition' : false }, async () => {
  const mockFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('action=auth_config')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ok: true,
            ownerEmailHint: 'mi***@gmail.com',
            googleEnabled: true,
            googleClientId: '12345.apps.googleusercontent.com',
            passwordEnabled: true,
            hasProfileBundle: true,
          }),
      };
    }
    if (u.includes('action=google_exchange')) {
      const body = JSON.parse(opts.body);
      assert.equal(body.code, 'test_auth_code');
      assert.ok(body.codeVerifier.length > 20);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          account: {
            email: 'owner@example.com',
            name: 'Test User',
            picture: 'https://example.com/p.png',
            provider: 'google',
          },
          bundle: {
            cloudDbToken: 'lsdb_' + 'a'.repeat(64),
            driveBackupEnabled: true,
            driveBackupUrl: 'https://script.google.com/macros/s/test/exec',
            driveBackupToken: 'drv_secret_token_123456',
            apiKey: 'AIzaSyTestKey123456',
            cloudSyncEnabled: true,
            cloudSyncRepo: 'example-user/lyricstage-sync',
            cloudSyncToken: 'ghp_testtoken1234567890',
          },
        }),
      };
    }
    throw new Error('Unexpected fetch URL: ' + u);
  };

  const started = await createGoogleAuthStart(
    { serverUrl: 'https://sync.example.com/lyricstage/api.php', port: 4785 },
    mockFetch
  );
  assert.equal(started.ok, true);
  assert.ok(started.authUrl.includes('accounts.google.com/o/oauth2/v2/auth'));
  // No personal default email should be forced; login_hint may be absent/empty.
  assert.ok(!started.authUrl.includes('owner@example.com'));
  assert.ok(started.authUrl.includes('code_challenge_method=S256'));

  const done = await completeGoogleAuthCallback(
    { code: 'test_auth_code', state: started.state },
    mockFetch
  );
  assert.equal(done.ok, true);
  assert.equal(done.account.email, 'owner@example.com');

  const st = readSettings();
  assert.equal(st.accountEmail, 'owner@example.com');
  assert.equal(st.accountProvider, 'google');
  assert.equal(st.cloudDbEnabled, true);
  assert.equal(st.cloudDbToken, 'lsdb_' + 'a'.repeat(64));
  assert.equal(st.driveBackupEnabled, true);
  assert.equal(st.driveBackupUrl, 'https://script.google.com/macros/s/test/exec');
  assert.equal(st.driveBackupToken, 'drv_secret_token_123456');
  assert.equal(st.apiKey, 'AIzaSyTestKey123456');
  assert.equal(st.cloudSyncEnabled, true);
});

test('Email + password login and publishAccountBundleToServer work end-to-end', async () => {
  let capturedPublish = null;
  const mockFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('action=account_login')) {
      const body = JSON.parse(opts.body);
      assert.equal(body.email, 'owner@example.com');
      assert.equal(body.password, 'my-secret-pass');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          account: { email: 'owner@example.com', name: 'Test User', provider: 'password' },
          bundle: {
            cloudDbToken: 'lsdb_' + 'b'.repeat(64),
            driveBackupUrl: 'https://script.google.com/macros/s/drive2/exec',
            driveBackupToken: 'drv_token_2',
          },
        }),
      };
    }
    if (u.includes('action=save_account_bundle')) {
      capturedPublish = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, saved: ['ownerEmail', 'password', 'bundle'] }),
      };
    }
    throw new Error('Unexpected URL: ' + u);
  };

  const res = await loginWithPassword(
    {
      serverUrl: 'https://sync.example.com/lyricstage/api.php',
      email: 'owner@example.com',
      password: 'my-secret-pass',
    },
    mockFetch
  );
  assert.equal(res.ok, true);
  assert.equal(readSettings().driveBackupUrl, 'https://script.google.com/macros/s/drive2/exec');

  const pub = await publishAccountBundleToServer(
    { password: 'new-password-123', googleClientId: 'cid.apps.googleusercontent.com' },
    mockFetch
  );
  assert.equal(pub.ok, true);
  assert.equal(capturedPublish.ownerEmail, 'owner@example.com');
  assert.equal(capturedPublish.bundle.driveBackupToken, 'drv_token_2');
  assert.equal(capturedPublish.googleClientId, 'cid.apps.googleusercontent.com');

  logoutLocalAccount();
  assert.equal(readSettings().accountEmail, '');
  assert.equal(readSettings().cloudDbToken, '');
});

test('applyAccountBundleToSettings cleanup', () => {
  applyAccountBundleToSettings(
    'https://sync.example.com/lyricstage/api.php',
    { email: 'owner@example.com', provider: 'google' },
    { cloudDbToken: 'lsdb_1234567890123456' }
  );
  assert.equal(readSettings().cloudDbEnabled, true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
