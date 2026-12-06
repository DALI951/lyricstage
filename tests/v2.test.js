import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  exportSongAss,
  exportSongEnhancedLrc,
  exportSongVtt,
  parseLrcContent,
  parseSrtOrVttContent,
  parseSubtitleAuto,
} from '../server/lib/subtitle-io.js';

describe('LyricStage v2.0 subtitle-io', () => {
  it('parses standard and enhanced word-level LRC with metadata & repeated tags', () => {
    const sample = `[ti:Midnight Glow]
[ar:Dali]
[offset:0]
[00:05.00]<00:05.00>Hello <00:05.40>midnight <00:05.90>sky
[00:10.00][00:25.00]Echoing chorus line
`;
    const parsed = parseLrcContent(sample);
    assert.equal(parsed.meta.title, 'Midnight Glow');
    assert.equal(parsed.meta.artist, 'Dali');
    assert.equal(parsed.cues.length, 3);
    assert.equal(parsed.hasWordTiming, true);
    assert.equal(parsed.cues[0].words.length, 3);
    assert.equal(parsed.cues[0].words[1].text, 'midnight');
    assert.equal(parsed.cues[0].words[1].startMs, 5400);
    assert.equal(parsed.cues[2].startMs, 25000);
  });

  it('parses SRT and WebVTT automatically and strips markup tags', () => {
    const srt = `1
00:00:01,250 --> 00:00:04,500
<i>First line</i>
Second line

2
00:00:05,000 --> 00:00:08,100
Final glow
`;
    const parsed = parseSubtitleAuto(srt, 'track.srt');
    assert.equal(parsed.cues.length, 2);
    assert.equal(parsed.cues[0].startMs, 1250);
    assert.equal(parsed.cues[0].text, 'First line\nSecond line');

    const vtt = `WEBVTT

00:02.000 --> 00:05.000
Hello VTT
`;
    const vp = parseSrtOrVttContent(vtt);
    assert.equal(vp.cues.length, 1);
    assert.equal(vp.cues[0].startMs, 2000);
  });

  it('exports Enhanced LRC, WebVTT, and SubStation Alpha ASS with \\kf karaoke wipes', () => {
    const song = {
      title: 'Neon Drift',
      artist: 'Luna',
      syncOffsetMs: 0,
      mood: { palette: { lit: '#ffb3db', bgDeep: '#120814' } },
      cues: [
        {
          id: 0,
          text: 'Run through stars',
          startMs: 1000,
          endMs: 3200,
          vocalStartMs: 1000,
          vocalEndMs: 3200,
          words: [
            { text: 'Run', startMs: 1000, endMs: 1500 },
            { text: 'through', startMs: 1500, endMs: 2200 },
            { text: 'stars', startMs: 2200, endMs: 3200 },
          ],
        },
      ],
      tracks: {
        english: { 0: 'Fly across the night' },
      },
    };

    const elrc = exportSongEnhancedLrc(song, 'original');
    assert.match(elrc, /<00:01\.00>Run <00:01\.50>through <00:02\.20>stars/);

    const vtt = exportSongVtt(song, 'original', 'english');
    assert.match(vtt, /^WEBVTT/);
    assert.match(vtt, /Fly across the night/);

    const ass = exportSongAss(song, 'original', 'english');
    assert.match(ass, /\[V4\+ Styles\]/);
    assert.match(ass, /\\kf50\}Run/);
    assert.match(ass, /Dialogue: 0,0:00:01\.00,0:00:03\.20,Secondary/);
  });
});

describe('LyricStage v2.0 playlists, search & backup (isolated temp dir)', () => {
  it('supports playlist CRUD, full-library lyric search, and backup/restore', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-v2-test-'));
    process.env.LYRICSTAGE_DATA_DIR = tmpDir;
    const store = await import(`../server/lib/library-store.js?t=${Date.now()}`);
    try {
      const s = store.upsertSong({
        id: 'song_test_1',
        source: 'paste',
        title: 'Starlight Test',
        artist: 'DALI951',
        cues: [{ id: 0, text: 'Dancing under neon rain', startMs: 4200, endMs: 7000 }],
        tracks: { phonetic: { 0: 'dan-sing un-der nee-on rayn' } },
      });
      assert.equal(s.id, 'song_test_1');

      const pl = store.createPlaylist('Late Night');
      const toggled = store.toggleSongInPlaylist(pl.id, s.id);
      assert.equal(toggled.added, true);
      assert.equal(store.listPlaylists()[0].songIds.length, 1);

      const hits = store.searchLibraryLyrics('neon rain');
      assert.equal(hits.lyrics.length, 1);
      assert.equal(hits.lyrics[0].startMs, 4200);

      const backup = store.exportLibraryBackup();
      assert.equal(backup.songCount, 1);
      assert.equal(backup.playlistCount, 1);

      store.deleteSong(s.id);
      assert.equal(store.listSongs().length, 0);

      const restored = store.importLibraryBackup(backup);
      assert.equal(restored.added, 1);
      assert.equal(store.listSongs().length, 1);
    } finally {
      delete process.env.LYRICSTAGE_DATA_DIR;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
