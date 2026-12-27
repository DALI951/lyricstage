const PITCH_CLASS_SEMITONE = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const DIATONIC_LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const TREBLE_BOTTOM_LINE_DIATONIC = 4 * 7 + DIATONIC_LETTER_INDEX.E; // E4 = 30
const BASS_BOTTOM_LINE_DIATONIC = 2 * 7 + DIATONIC_LETTER_INDEX.G;   // G2 = 18

/**
 * Converts a scientific pitch name (e.g. "E4", "C#5", "Bb3") to a MIDI note number
 * so we can plot a real rising/falling melody contour.
 */
export function pitchToMidi(noteName) {
  const clean = String(noteName || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = /^([A-Ga-g][#b]?)([0-8])?$/.exec(clean);
  if (!m) return 60;
  const pc = m[1][0].toUpperCase() + m[1].slice(1);
  const semi = PITCH_CLASS_SEMITONE[pc] ?? 0;
  const oct = m[2] !== undefined ? parseInt(m[2], 10) : 4;
  return (oct + 1) * 12 + semi;
}

/**
 * Parses a musical pitch (e.g. "E4", "F#5", "Bb3") into exact classic sheet-music
 * staff engraving coordinates:
 *  - `step`: diatonic half-spaces above the bottom staff line (0 = line 1, 2 = line 2,
 *    4 = middle line 3, 6 = line 4, 8 = top line 5).
 *  - `stemDirection`: 'up' when below middle line (`step < 4`), 'down' on/above (`step >= 4`).
 *  - `ledgerSteps`: even steps requiring horizontal ledger lines (e.g. [-2] for C4, [10] for A5).
 */
export function parsePitchForStaff(noteName, clef = 'treble') {
  const clean = String(noteName || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = /^([A-Ga-g])([#b])?([0-8])?$/.exec(clean);
  const letter = m ? m[1].toUpperCase() : 'C';
  const accidental = m && m[2] ? m[2] : '';
  const octave = m && m[3] !== undefined ? parseInt(m[3], 10) : 4;
  const diatonicIndex = octave * 7 + (DIATONIC_LETTER_INDEX[letter] ?? 0);
  const baseDiatonic = clef === 'bass' ? BASS_BOTTOM_LINE_DIATONIC : TREBLE_BOTTOM_LINE_DIATONIC;
  const rawStep = diatonicIndex - baseDiatonic;
  // Clamp extreme out-of-range pitches softly so engraving never clips off-canvas
  const step = Math.max(-6, Math.min(14, rawStep));
  const ledgerSteps = [];
  if (step <= -2) {
    for (let s = -2; s >= step; s -= 2) ledgerSteps.push(s);
  } else if (step >= 10) {
    for (let s = 10; s <= step; s += 2) ledgerSteps.push(s);
  }
  return {
    name: `${letter}${accidental === '#' ? '♯' : accidental === 'b' ? '♭' : ''}${octave}`,
    rawName: clean || 'C4',
    letter,
    accidental,
    octave,
    midi: pitchToMidi(clean || 'C4'),
    diatonicIndex,
    step,
    stemDirection: step < 4 ? 'up' : 'down',
    ledgerSteps,
  };
}

/**
 * Picks `'bass'` clef automatically if a phrase sits predominantly below Middle C (C4),
 * otherwise classic `'treble'` clef.
 */
export function chooseClefForNotes(notes = []) {
  if (!Array.isArray(notes) || notes.length === 0) return 'treble';
  const diatonics = notes.map((n) => parsePitchForStaff(n, 'treble').diatonicIndex).sort((a, b) => a - b);
  const median = diatonics[Math.floor(diatonics.length * 0.5)];
  return median < 27 ? 'bass' : 'treble'; // below B3 -> bass clef
}

/**
 * Computes variable-tempo progress (0..1) inside a `NoteCue` at `nowMs`,
 * honoring acoustic onset `beats` (from either `noteCue.beats` or live `noteCadence.beats`)
 * so active noteheads & staff playhead track speed changes cleanly!
 */
export function computeNoteCueProgress(noteCue, nowMs = 0, noteCadence = null) {
  if (!noteCue) return 0;
  const startMs = Number(noteCue.startMs) || 0;
  const endMs = Math.max(startMs + 250, Number(noteCue.endMs) || startMs + 2000);
  if (nowMs <= startMs) return 0;
  if (nowMs >= endMs) return 1;

  const beats =
    Array.isArray(noteCue.beats) && noteCue.beats.length >= 2
      ? noteCue.beats
      : Array.isArray(noteCadence?.beats) && noteCadence.beats.length >= 2
        ? noteCadence.beats
        : null;

  if (beats) {
    if (nowMs <= beats[0].timeMs) return beats[0].progress || 0;
    const last = beats[beats.length - 1];
    if (nowMs >= last.timeMs) return last.progress ?? 1;
    for (let i = 0; i < beats.length - 1; i++) {
      const a = beats[i];
      const b = beats[i + 1];
      if (nowMs >= a.timeMs && nowMs <= b.timeMs) {
        const span = Math.max(1, b.timeMs - a.timeMs);
        return Math.min(1, Math.max(0, a.progress + ((nowMs - a.timeMs) / span) * (b.progress - a.progress)));
      }
    }
  }

  return Math.min(1, Math.max(0, (nowMs - startMs) / (endMs - startMs)));
}

/**
 * Computes the exact timestamp (ms) of an individual note inside a phrase for click-to-seek on the staff.
 */
export function getNoteSeekMs(noteCue, noteIdx, noteCount, noteCadence = null) {
  if (!noteCue) return 0;
  const startMs = Number(noteCue.startMs) || 0;
  const endMs = Math.max(startMs + 250, Number(noteCue.endMs) || startMs + 2000);
  if (noteCount <= 1 || noteIdx <= 0) return startMs;
  const p = Math.min(0.98, Math.max(0, noteIdx / noteCount));
  const beats =
    Array.isArray(noteCue.beats) && noteCue.beats.length >= 2
      ? noteCue.beats
      : Array.isArray(noteCadence?.beats) && noteCadence.beats.length >= 2
        ? noteCadence.beats
        : null;
  if (beats) {
    for (let i = 0; i < beats.length - 1; i++) {
      const a = beats[i];
      const b = beats[i + 1];
      if (p >= a.progress && p <= b.progress) {
        const span = b.progress - a.progress;
        if (span <= 1e-6) return a.timeMs;
        return Math.round(a.timeMs + ((p - a.progress) / span) * (b.timeMs - a.timeMs));
      }
    }
  }
  return Math.round(startMs + p * (endMs - startMs));
}

/**
 * Unsorted-safe binary search for active musical note cue at `nowMs` (with 55ms lookahead).
 */
export function findActiveNoteIndex(noteCues = [], nowMs = 0) {
  if (!Array.isArray(noteCues) || noteCues.length === 0) {
    return { activeIdx: -1, nextIdx: -1 };
  }
  let isSorted = true;
  for (let i = 1; i < noteCues.length; i++) {
    if ((noteCues[i]?.startMs || 0) < (noteCues[i - 1]?.startMs || 0)) {
      isSorted = false;
      break;
    }
  }
  if (!isSorted) {
    let bestActive = -1;
    let bestStart = -1;
    let nextIdx = -1;
    let nextStart = Infinity;
    for (let i = 0; i < noteCues.length; i++) {
      const s = noteCues[i]?.startMs || 0;
      const e = noteCues[i]?.endMs || s + 2000;
      if (s <= nowMs && nowMs <= e) {
        if (s >= bestStart) {
          bestActive = i;
          bestStart = s;
        }
      } else if (s > nowMs && s < nextStart) {
        nextStart = s;
        nextIdx = i;
      }
    }
    if (bestActive >= 0) return { activeIdx: bestActive, nextIdx };
    if (nextIdx >= 0 && nextStart - nowMs <= 55 && nextStart - nowMs >= 0) {
      return { activeIdx: nextIdx, nextIdx: -1 };
    }
    return { activeIdx: -1, nextIdx };
  }

  let lo = 0;
  let hi = noteCues.length - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((noteCues[mid]?.startMs || 0) <= nowMs) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (candidate >= 0 && nowMs <= (noteCues[candidate]?.endMs || 0)) {
    return {
      activeIdx: candidate,
      nextIdx: candidate + 1 < noteCues.length ? candidate + 1 : -1,
    };
  }
  const nextIdx = candidate + 1 < noteCues.length ? candidate + 1 : -1;
  if (nextIdx >= 0) {
    const nextStart = noteCues[nextIdx].startMs || 0;
    if (nextStart - nowMs <= 55 && nextStart - nowMs >= 0) {
      return {
        activeIdx: nextIdx,
        nextIdx: nextIdx + 1 < noteCues.length ? nextIdx + 1 : -1,
      };
    }
  }
  return { activeIdx: -1, nextIdx };
}
