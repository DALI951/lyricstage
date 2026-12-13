import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('external owner profile overlays credentials outside project and keeps consumer mode clean', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-owner-data-'));
  const ownerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-owner-ext-'));
  const ownerFile = path.join(ownerDir, 'profile.json');

  const prevData = process.env.LYRICSTAGE_DATA_DIR;
  const prevOwner = process.env.LYRICSTAGE_OWNER_PROFILE;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;

  try {
    process.env.LYRICSTAGE_DATA_DIR = dataDir;
    process.env.LYRICSTAGE_OWNER_PROFILE = ownerFile;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    const cfg = await import(`../server/lib/config.js?t=${Date.now()}`);

    // 1. Without the external owner file: clean consumer mode!
    const consumerSettings = cfg.readSettings();
    const consumerSanitized = cfg.sanitizeSettingsForClient(consumerSettings);
    assert.equal(consumerSanitized.ownerProfileActive, false);
    assert.equal(consumerSanitized.hasApiKey, false);
    assert.equal(consumerSanitized.cloudDbEnabled, false);
    assert.equal(consumerSanitized.cloudDbUrl, '');

    // 2. With the external owner profile present outside the project: owner credentials activate automatically!
    fs.writeFileSync(
      ownerFile,
      JSON.stringify({
        apiKey: 'AIzaSyOwnerExternalKey1234',
        cloudDbEnabled: true,
        cloudDbUrl: 'https://owner.example.com/lyricstage/api.php',
        cloudDbToken: 'lsdb_' + '9'.repeat(64),
        accountEmail: 'owner@example.com',
      }),
      'utf8'
    );

    const ownerSettings = cfg.readSettings();
    const ownerSanitized = cfg.sanitizeSettingsForClient(ownerSettings);
    assert.equal(ownerSanitized.ownerProfileActive, true);
    assert.equal(ownerSanitized.hasApiKey, true);
    assert.equal(ownerSanitized.apiKeySource, 'owner-profile');
    assert.equal(ownerSanitized.cloudDbEnabled, true);
    assert.equal(ownerSanitized.cloudDbUrl, 'https://owner.example.com/lyricstage/api.php');
    assert.equal(ownerSanitized.hasCloudDbToken, true);

    // 3. Updating UI settings + API key writes UI prefs locally and secrets ONLY to the external owner profile
    cfg.writeSettings({ fontScale: 1.25, apiKey: 'AIzaSyUpdatedOwnerKey5678' });
    const rawLocal = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
    const rawOwner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
    assert.equal(rawLocal.fontScale, 1.25);
    assert.equal(rawLocal.apiKey, undefined);
    assert.equal(rawLocal.cloudDbToken, undefined);
    assert.equal(rawOwner.apiKey, 'AIzaSyUpdatedOwnerKey5678');
  } finally {
    if (prevData === undefined) delete process.env.LYRICSTAGE_DATA_DIR;
    else process.env.LYRICSTAGE_DATA_DIR = prevData;
    if (prevOwner === undefined) delete process.env.LYRICSTAGE_OWNER_PROFILE;
    else process.env.LYRICSTAGE_OWNER_PROFILE = prevOwner;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle !== undefined) process.env.GOOGLE_API_KEY = prevGoogle;
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(ownerDir, { recursive: true, force: true });
  }
});
