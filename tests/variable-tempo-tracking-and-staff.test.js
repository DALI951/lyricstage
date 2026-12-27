import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWordSchedule,
  computeLocalCuePace,
  computeSongPace,
  findActiveCueIndex,
} from '../client/src/lib/karaoke.js';
import {
  buildCueCadenceFromEnvelope,
  buildNoteCadenceFromEnvelope,
  computeVocalEnvelopeFromChannels,
} from '../client/src/lib/audio-cadence.js';
import {
  alignNoteCuesWithAudioOnsets,
  applyPiecewiseOffsetsToCues,
  estimatePiecewiseVocalOffsets,
  refineWordsWithAudioEnvelope,
} from '../server/lib/vocal-cadence.js';
import { alignCuesToTranscriptWords } from '../server/lib/word-aligner.js';
import {
  chooseClefForNotes,
  computeNoteCueProgress,
  findActiveNoteIndex,
  getNoteSeekMs,
  parsePitchForStaff,
} from '../client/src/lib/notes.js';

test('computeLocalCuePace adapts between fast rap verses and slow dramatic choruses without chopping slow lines', () => {
  // 8 fast rap lines (~125ms/syl) followed by 4 slow dramatic held chorus lines (~520ms/syl)
  const cues = [];
  let t = 0;
  for (let i = 0; i < 8; i++) {
    cues.push({
      id: i,
      text: 'Running through the shadows never gonna stop moving fast now',
      startMs: t,
      endMs: t + 1800,
    });
    t += 1900;
  }
  const slowStartIdx = cues.length;
  for (let i = 0; i < 4; i++) {
    cues.push({
      id: slowStartIdx + i,
      text: 'Stay here with me',
      startMs: t,
      endMs: t + 2600,
    });
    t += 2800;
  }

  const globalPace = computeSongPace(cues);
  const rapLocal = computeLocalCuePace(cues, 2, globalPace);
  const slowLocal = computeLocalCuePace(cues, slowStartIdx + 1, globalPace);

  assert.ok(rapLocal.msPerSyllable < 170, `expected fast rap local pace <170ms/syl, got ${rapLocal.msPerSyllable}`);
  assert.ok(slowLocal.msPerSyllable > 340, `expected slow chorus local pace >340ms/syl, got ${slowLocal.msPerSyllable}`);

  // Slow chorus line should sweep across almost its full 2.6s duration instead of being chopped by rap global pace
  const slowCue = cues[slowStartIdx + 1];
  const sched = buildWordSchedule(slowCue, slowCue.text, true, 'en', {
    songPace: globalPace,
    localPace: slowLocal,
    nextCueStartMs: cues[slowStartIdx + 2].startMs,
  });
  const words = sched.lines[0];
  const sweepSpan = words[words.length - 1].endMs - words[0].startMs;
  assert.ok(sweepSpan >= 2100, `expected slow chorus sweep >=2100ms, got ${sweepSpan}ms`);
});

test('findActiveCueIndex and findActiveNoteIndex stay accurate even on unsorted legacy cues', () => {
  const unsortedCues = [
    { id: 0, startMs: 10000, endMs: 15000, text: 'Line 1' },
    { id: 1, startMs: 137000, endMs: 145000, text: 'Out-of-order late chunk' },
    { id: 2, startMs: 109000, endMs: 114000, text: 'Earlier line after late chunk' },
    { id: 3, startMs: 115000, endMs: 120000, text: 'Next line' },
  ];
  assert.equal(findActiveCueIndex(unsortedCues, 111000).activeIdx, 2);
  assert.equal(findActiveCueIndex(unsortedCues, 140000).activeIdx, 1);

  const unsortedNotes = [
    { id: 0, startMs: 20000, endMs: 25000, notes: ['E4', 'G4'] },
    { id: 1, startMs: 5000, endMs: 9000, notes: ['C4', 'E4'] },
  ];
  assert.equal(findActiveNoteIndex(unsortedNotes, 7000).activeIdx, 1);
  assert.equal(findActiveNoteIndex(unsortedNotes, 22000).activeIdx, 0);
});

test('variable-tempo audio-cadence waits during silence, glides steadily on held vowels, and accelerates on rapid bursts', () => {
  const sr = 8000;
  const durSec = 6.0;
  const len = sr * durSec;
  const mid = new Float32Array(len);
  const side = new Float32Array(len);

  // 0.0-0.2s: quiet; 0.2-1.8s: rapid articulated syllable bursts (6Hz amplitude modulation);
  // 1.8-3.0s: dead breath silence; 3.0-5.4s: steady sustained held vowel (constant amplitude, zero modulation);
  // 5.4-6.0s: silence
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let env = 0.002;
    if (t >= 0.2 && t <= 1.8) {
      // Rapid crisp syllable bursts at 5.5 syllables/sec
      env = 0.05 + 0.65 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * 5.5 * (t - 0.2))), 2);
    } else if (t >= 3.0 && t <= 5.4) {
      // Steady sustained held note
      env = 0.55;
    }
    mid[i] = env * Math.sin(2 * Math.PI * 880 * t);
    side[i] = 0;
  }

  const env = computeVocalEnvelopeFromChannels(mid, side, sr);
  const cad = buildCueCadenceFromEnvelope(env, {
    id: 0,
    text: 'Rapid syllables then pause then hold the final note',
    startMs: 0,
    endMs: 6000,
  });
  assert.ok(cad && cad.beats.length >= 6);

  const pAt = (ms) => {
    const b = cad.beats;
    for (let i = 0; i < b.length - 1; i++) {
      if (ms >= b[i].timeMs && ms <= b[i + 1].timeMs) {
        const f = (ms - b[i].timeMs) / Math.max(1, b[i + 1].timeMs - b[i].timeMs);
        return b[i].progress + f * (b[i + 1].progress - b[i].progress);
      }
    }
    return ms < b[0].timeMs ? 0 : 1;
  };

  const rapidRate = (pAt(1700) - pAt(300)) / 1.4; // progress per second during rapid bursts
  const silenceRate = (pAt(2850) - pAt(1950)) / 0.9; // progress per second during silence
  const heldRate = (pAt(5100) - pAt(3300)) / 1.8; // progress per second during steady held note

  assert.ok(rapidRate > silenceRate * 3.0, `rapid singing (${rapidRate.toFixed(3)}/s) must far exceed silence (${silenceRate.toFixed(3)}/s)`);
  assert.ok(rapidRate > heldRate * 1.4, `rapid articulated syllables (${rapidRate.toFixed(3)}/s) must advance faster than steady held vowel (${heldRate.toFixed(3)}/s)`);
  assert.ok(heldRate > silenceRate * 1.5, `held vowel (${heldRate.toFixed(3)}/s) must advance faster than silence (${silenceRate.toFixed(3)}/s)`);
});

test('estimatePiecewiseVocalOffsets locks non-linear tempo drift across sections while preserving chronological order', () => {
  const hopMs = 20;
  const totalSec = 70;
  const nFrames = (totalSec * 1000) / hopMs;
  const vocal = new Float32Array(nFrames).fill(0.01);
  const flux = new Float32Array(nFrames).fill(0.002);

  // Build 16 cues spaced every 3.8s:
  // First 8 cues: audio vocals happen right on cue timestamp (0ms drift)
  // Last 8 cues: audio vocals happen +1200ms LATER (simulating tempo slowdown / instrumental break drift!)
  const cues = [];
  for (let i = 0; i < 16; i++) {
    const startMs = 3000 + i * 3800;
    const endMs = startMs + 2400;
    cues.push({ id: i, text: `Lyric phrase number ${i + 1}`, startMs, endMs });
    const trueDrift = i < 8 ? 0 : 1200;
    const f0 = Math.floor((startMs + trueDrift) / hopMs);
    const f1 = Math.min(nFrames - 1, Math.floor((endMs + trueDrift) / hopMs));
    for (let f = f0; f <= f1; f++) vocal[f] = 0.28;
  }

  const env = {
    vocal,
    flux,
    hopMs,
    nFrames,
    durationMs: totalSec * 1000,
    globalP15: 0.01,
    globalP50: 0.06,
    globalP85: 0.28,
  };

  const pw = estimatePiecewiseVocalOffsets(cues, env, { blockSize: 6 });
  assert.equal(pw.applied, true, 'piecewise tracker must detect non-linear section drift');
  assert.ok(Math.abs(pw.offsets[1]) <= 240, `first section should remain near 0ms, got ${pw.offsets[1]}`);
  assert.ok(pw.offsets[13] >= 800 && pw.offsets[13] <= 1500, `second section should shift near +1200ms, got ${pw.offsets[13]}`);

  const shifted = applyPiecewiseOffsetsToCues(cues, pw.offsets, env.durationMs);
  for (let i = 1; i < shifted.length; i++) {
    assert.ok(shifted[i].startMs >= shifted[i - 1].endMs, 'shifted cues must remain strictly chronological');
  }
});

test('refineWordsWithAudioEnvelope trims stretched ASR breath silence and warps linear char runs', () => {
  const hopMs = 20;
  const nFrames = 500; // 10s
  const vocal = new Float32Array(nFrames).fill(0.01);
  const flux = new Float32Array(nFrames).fill(0.002);

  // Word 0: singing active 1000..1700ms, then dead silence 1700..2800ms!
  for (let f = 50; f <= 85; f++) vocal[f] = 0.3;

  const cues = [
    {
      id: 0,
      startMs: 1000,
      endMs: 3000,
      text: 'recognize, but',
      words: [
        { text: 'recognize,', startMs: 1000, endMs: 2800 },
        { text: 'but', startMs: 2800, endMs: 3000 },
      ],
    },
  ];
  const env = { vocal, flux, hopMs, nFrames, durationMs: 10000, globalP15: 0.01, globalP85: 0.3 };
  const refined = refineWordsWithAudioEnvelope(cues, env);
  assert.ok(
    refined[0].words[0].endMs < 2100,
    `expected dead breath silence trimmed off "recognize,", got ${refined[0].words[0].endMs}`
  );
});

test('word-aligner uses local anchor tempo instead of one global speed for variable-tempo songs', () => {
  // Fast verse at start (words 120ms apart), then slow chorus at end (words 800ms apart) with trailing unmatched words
  const cues = [
    { id: 0, text: 'go fast now move quick', startMs: 0, endMs: 2000 },
    { id: 1, text: 'stay slow here forevermore', startMs: 10000, endMs: 16000 },
  ];
  const transcriptWords = [
    { text: 'go', startMs: 100, endMs: 220 },
    { text: 'fast', startMs: 220, endMs: 360 },
    { text: 'now', startMs: 360, endMs: 480 },
    { text: 'move', startMs: 480, endMs: 620 },
    { text: 'quick', startMs: 620, endMs: 780 },
    { text: 'stay', startMs: 10000, endMs: 10900 },
    { text: 'slow', startMs: 11000, endMs: 11900 },
    // 'here' and 'forevermore' unmatched at the end of slow chorus
  ];
  const aligned = alignCuesToTranscriptWords(cues, transcriptWords, 20);
  const wSlow = aligned.cues[1].words;
  const trailingDur = wSlow[3].endMs - wSlow[2].startMs;
  assert.ok(
    trailingDur >= 1400,
    `expected slow-section trailing unmatched words to extrapolate at slow local pace (>=1400ms), got ${trailingDur}ms`
  );
});

test('Sheet Music Staff engraving coordinates match classic 5-line notation (E4, G4, B4, D5, F5 + ledger lines + clef)', () => {
  // Exact 5 notes from the user's reference sheet-music image!
  const e4 = parsePitchForStaff('E4', 'treble');
  const g4 = parsePitchForStaff('G4', 'treble');
  const b4 = parsePitchForStaff('B4', 'treble');
  const d5 = parsePitchForStaff('D5', 'treble');
  const f5 = parsePitchForStaff('F5', 'treble');

  assert.equal(e4.step, 0);
  assert.equal(e4.stemDirection, 'up');
  assert.deepEqual(e4.ledgerSteps, []);

  assert.equal(g4.step, 2);
  assert.equal(g4.stemDirection, 'up');

  assert.equal(b4.step, 4);
  assert.equal(b4.stemDirection, 'down');

  assert.equal(d5.step, 6);
  assert.equal(d5.stemDirection, 'down');

  assert.equal(f5.step, 8);
  assert.equal(f5.stemDirection, 'down');

  // Middle C4 (1 ledger line below) & A5 (1 ledger line above) + sharp/flat accidentals
  const c4 = parsePitchForStaff('C4', 'treble');
  assert.equal(c4.step, -2);
  assert.deepEqual(c4.ledgerSteps, [-2]);
  assert.equal(c4.stemDirection, 'up');

  const a5 = parsePitchForStaff('A#5', 'treble');
  assert.equal(a5.step, 10);
  assert.deepEqual(a5.ledgerSteps, [10]);
  assert.equal(a5.accidental, '#');
  assert.equal(a5.stemDirection, 'down');

  // Clef auto-selection
  assert.equal(chooseClefForNotes(['E4', 'G4', 'B4', 'D5', 'F5']), 'treble');
  assert.equal(chooseClefForNotes(['E2', 'G2', 'A2', 'B2']), 'bass');

  // Variable-tempo NoteCue progress & click-to-seek along acoustic onset beats
  const noteCue = {
    id: 0,
    startMs: 1000,
    endMs: 5000,
    notes: ['E4', 'G4', 'B4', 'D5'],
    beats: [
      { timeMs: 1000, progress: 0 },
      { timeMs: 2000, progress: 0.5 }, // fast first half (1s for 50%)
      { timeMs: 5000, progress: 1.0 }, // slow second half (3s for 50%)
    ],
  };
  assert.ok(Math.abs(computeNoteCueProgress(noteCue, 2000) - 0.5) < 0.01);
  assert.equal(getNoteSeekMs(noteCue, 2, 4), 2000);

  // Audio onset alignment on NoteCues
  const sr = 8000;
  const mid = new Float32Array(sr * 4);
  for (let i = 0; i < mid.length; i++) {
    const t = i / sr;
    mid[i] = (t < 1.2 ? 0.6 : 0.1) * Math.sin(2 * Math.PI * 660 * t);
  }
  const env = computeVocalEnvelopeFromChannels(mid, null, sr);
  const ncCad = buildNoteCadenceFromEnvelope(env, { id: 0, startMs: 0, endMs: 4000, notes: ['E4', 'G4', 'B4', 'D5'] });
  assert.ok(ncCad && ncCad.beats.length >= 3);
  const alignedNotes = alignNoteCuesWithAudioOnsets([{ id: 0, startMs: 0, endMs: 4000, notes: ['E4', 'G4', 'B4', 'D5'] }], env);
  assert.ok(alignedNotes[0].beats && alignedNotes[0].beats.length >= 3);
});
