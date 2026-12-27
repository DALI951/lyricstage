import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncToAyoub } from '../scripts/sync-to-ayoub.mjs';
import { SOLO_EDITION } from '../server/lib/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('syncToAyoub transforms upstream LyricStage into clean offline Ayoub edition', { skip: SOLO_EDITION ? 'upstream sync test skipped inside Ayoub edition' : false }, () => {
  const tmpTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricstage-ayoub-sync-test-'));
  try {
    // Seed preserved Ayoub files + stale/forbidden files to verify both preservation and cleanup
    fs.mkdirSync(path.join(tmpTarget, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(tmpTarget, '.github/workflows/release.yml'), '# custom ayoub workflow\n', 'utf8');
    fs.writeFileSync(path.join(tmpTarget, 'README.md'), '# custom ayoub readme\n', 'utf8');
    fs.mkdirSync(path.join(tmpTarget, 'cloud'), { recursive: true });
    fs.writeFileSync(path.join(tmpTarget, 'cloud/api.php'), '<?php // should be deleted\n', 'utf8');
    fs.writeFileSync(path.join(tmpTarget, 'stale-removed-file.txt'), 'old\n', 'utf8');

    const res = syncToAyoub({ sourceDir: ROOT, targetDir: tmpTarget });
    assert.ok(res.copied > 50, 'should mirror project files');
    assert.ok(res.removed >= 1, 'should prune stale files');

    // Edition switches flipped cleanly
    const clientEdition = fs.readFileSync(path.join(tmpTarget, 'client/src/lib/edition.js'), 'utf8');
    assert.match(clientEdition, /export const SOLO_EDITION = true;/);
    assert.match(clientEdition, /EDITION_LABEL = 'Ayoub edition'/);

    const serverConfig = fs.readFileSync(path.join(tmpTarget, 'server/lib/config.js'), 'utf8');
    assert.match(serverConfig, /export const SOLO_EDITION = true;/);
    assert.match(serverConfig, /export const GITHUB_REPO = 'DALI951\/lyricstage-ayoub';/);

    const mobileUpdater = fs.readFileSync(
      path.join(tmpTarget, 'mobile/lib/services/updater_service.dart'),
      'utf8'
    );
    assert.match(mobileUpdater, /githubRepo = 'DALI951\/lyricstage-ayoub';/);

    // Latest feature files (staff view + variable tempo) are present
    assert.equal(fs.existsSync(path.join(tmpTarget, 'client/src/components/NotesStage.jsx')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'client/src/components/ApiKeyGate.jsx')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'packaging/README-AYOUB.txt')), true);

    // Forbidden & secret paths never copied
    assert.equal(fs.existsSync(path.join(tmpTarget, 'cloud')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'graphify-out')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, '.github/workflows/sync-ayoub.yml')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'mobile/android/key.properties')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'stale-removed-file.txt')), false);

    // Preserved target files kept intact
    assert.equal(
      fs.readFileSync(path.join(tmpTarget, '.github/workflows/release.yml'), 'utf8'),
      '# custom ayoub workflow\n'
    );
    assert.equal(
      fs.readFileSync(path.join(tmpTarget, 'README.md'), 'utf8'),
      '# custom ayoub readme\n'
    );
  } finally {
    fs.rmSync(tmpTarget, { recursive: true, force: true });
  }
});
