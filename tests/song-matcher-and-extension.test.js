import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canonicalizeSongMetadata,
  extractCanonicalExternalId,
  findDuplicateSong,
} from '../server/lib/song-matcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LIBRARY = [
  {
    id: 'yt_1',
    source: 'youtube',
    externalId: '4NRXx6U8ABQ',
    youtubeId: '4NRXx6U8ABQ',
    sourceUrl: 'https://www.youtube.com/watch?v=4NRXx6U8ABQ',
    title: 'The Weeknd - Blinding Lights (Official Video)',
    artist: 'The Weeknd',
  },
  {
    id: 'yt_2',
    source: 'youtube',
    externalId: 'abc12345678',
    youtubeId: 'abc12345678',
    sourceUrl: 'https://www.youtube.com/watch?v=abc12345678',
    title: 'Ya Lili (feat. Hamouda)',
    artist: 'Balti',
  },
  {
    id: 'suno_1',
    source: 'suno',
    externalId: '11111111-2222-3333-4444-555555555555',
    sourceUrl: 'https://suno.com/song/11111111-2222-3333-4444-555555555555',
    title: 'Midnight Echoes (Original)',
    artist: 'Dali',
  },
  {
    id: 'yt_3',
    source: 'youtube',
    externalId: 'xyz98765432',
    youtubeId: 'xyz98765432',
    sourceUrl: 'https://www.youtube.com/watch?v=xyz98765432',
    title: 'Run',
    artist: 'Joji',
  },
  {
    id: 'yt_4',
    source: 'youtube',
    externalId: 'p1p1p1p1p1p',
    youtubeId: 'p1p1p1p1p1p',
    sourceUrl: 'https://www.youtube.com/watch?v=p1p1p1p1p1p',
    title: 'Unforgiven Part 1',
    artist: 'Metallica',
  },
  {
    id: 'yt_5',
    source: 'youtube',
    externalId: 'ar123456789',
    youtubeId: 'ar123456789',
    sourceUrl: 'https://www.youtube.com/watch?v=ar123456789',
    title: 'إنت عمري (النسخة الأصلية)',
    artist: 'أم كلثوم',
  },
];

test('extractCanonicalExternalId handles YouTube watch/shorts/youtu.be and Suno UUIDs', () => {
  assert.deepEqual(
    extractCanonicalExternalId('https://www.youtube.com/watch?v=4NRXx6U8ABQ&list=RD123&index=4'),
    { source: 'youtube', externalId: '4NRXx6U8ABQ' }
  );
  assert.deepEqual(
    extractCanonicalExternalId('https://music.youtube.com/watch?v=4NRXx6U8ABQ'),
    { source: 'youtube', externalId: '4NRXx6U8ABQ' }
  );
  assert.deepEqual(
    extractCanonicalExternalId('https://suno.com/song/11111111-2222-3333-4444-555555555555'),
    { source: 'suno', externalId: '11111111-2222-3333-4444-555555555555' }
  );
});

test('findDuplicateSong matches exact YouTube/Suno IDs even with different playlist URLs', () => {
  const m1 = findDuplicateSong(LIBRARY, {
    url: 'https://music.youtube.com/watch?v=4NRXx6U8ABQ&list=PL999',
    titleHint: 'Completely Renamed Upload',
  });
  assert.equal(m1?.song?.id, 'yt_1');
  assert.equal(m1?.score, 1);

  const m2 = findDuplicateSong(LIBRARY, {
    url: 'https://suno.com/song/11111111-2222-3333-4444-555555555555?sh=abc',
  });
  assert.equal(m2?.song?.id, 'suno_1');
});

test('findDuplicateSong catches original vs slowed/reverb/tiktok edit/remix/renamed versions across different channels', () => {
  const cases = [
    {
      titleHint: 'Blinding Lights (Slowed + Reverb)',
      artistHint: 'Aesthetic Vibes',
      expectedId: 'yt_1',
    },
    {
      titleHint: 'Blinding Lights - TikTok Edit Audio [Lyrics]',
      artistHint: 'Viral Edits HQ',
      expectedId: 'yt_1',
    },
    {
      titleHint: 'Blinding Lights (Nightcore / Sped Up)',
      artistHint: 'Nightcore Lounge',
      expectedId: 'yt_1',
    },
    {
      titleHint: 'The Weeknd Blinding Light (Official Audio)',
      artistHint: 'The Weeknd - Topic',
      expectedId: 'yt_1',
    },
    {
      titleHint: 'Balti - Ya Lilli (Remix 2026)',
      artistHint: 'DJ Random',
      expectedId: 'yt_2',
    },
    {
      titleHint: 'Midnight Echoes (Edit v2)',
      artistHint: 'Dali',
      expectedId: 'suno_1',
    },
    {
      titleHint: 'انت عمري',
      artistHint: 'ام كلثوم',
      expectedId: 'yt_5',
    },
  ];

  for (const c of cases) {
    const match = findDuplicateSong(LIBRARY, {
      url: 'https://www.youtube.com/watch?v=NEWID999999',
      titleHint: c.titleHint,
      artistHint: c.artistHint,
    });
    assert.ok(match, `Expected duplicate match for "${c.titleHint}"`);
    assert.equal(match.song.id, c.expectedId, `Wrong match for "${c.titleHint}"`);
  }
});

test('findDuplicateSong does NOT false-match genuinely different songs or Part 1 vs Part 2', () => {
  // Same artist, completely different song
  assert.equal(
    findDuplicateSong(LIBRARY, {
      url: 'https://www.youtube.com/watch?v=DIFF0000001',
      titleHint: 'The Weeknd - Starboy (Official Video)',
      artistHint: 'The Weeknd',
    }),
    null
  );

  // Short 1-word title by two clearly different real artists
  assert.equal(
    findDuplicateSong(LIBRARY, {
      url: 'https://www.youtube.com/watch?v=DIFF0000002',
      titleHint: 'Run',
      artistHint: 'BTS',
    }),
    null
  );

  // Distinct numbered sequels (Part 1 vs Part 2)
  assert.equal(
    findDuplicateSong(LIBRARY, {
      url: 'https://www.youtube.com/watch?v=DIFF0000003',
      titleHint: 'Unforgiven Part 2',
      artistHint: 'Metallica',
    }),
    null
  );
});

test('canonicalizeSongMetadata strips edition keywords cleanly', () => {
  const m = canonicalizeSongMetadata({
    title: 'The Weeknd - Blinding Lights (Slowed & Reverb TikTok Edit) [4K Lyrics]',
    artist: 'Slowed Reverb Channel',
  });
  assert.equal(m.coreTitle, 'blinding lights');
});

test('browser extension manifest & playlist auto-extractor scripts are valid MV3', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('tabs'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.permissions.includes('notifications'));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.equal(fs.existsSync(path.join(ROOT, 'extension', iconPath)), true, `Missing icon ${iconPath}`);
  }

  const contentSrc = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  assert.match(contentSrc, /START_PLAYLIST_EXTRACTION/);
  assert.match(contentSrc, /STOP_PLAYLIST_EXTRACTION/);
  assert.match(contentSrc, /FORCE_STOP_PLAYLIST/);
  assert.match(contentSrc, /CHECK_DUPLICATE/);
  assert.match(contentSrc, /advanceToNextTrack/);
  assert.match(contentSrc, /pauseAndSilencePageMedia/);
  assert.match(contentSrc, /enableMediaAutoPauseTrap/);

  const bgSrc = fs.readFileSync(path.join(ROOT, 'extension/background.js'), 'utf8');
  assert.match(bgSrc, /\/api\/extension\/check-duplicate/);
  assert.match(bgSrc, /NOTIFY_PLAYLIST_DONE/);
  assert.match(bgSrc, /STOP_PLAYLIST_JOB/);
  assert.match(bgSrc, /AbortController/);
});
