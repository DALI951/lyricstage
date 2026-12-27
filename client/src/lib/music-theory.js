/**
 * Pure music-theory & multi-instrument learning engine for LyricStage.
 *
 * Covers 6 genuinely distinct physical instrument systems with ZERO repetition:
 *  - universal : Sheet & Chords (Voice / Any Instrument — 5-line staff + chord voicing + scale + solfège)
 *  - piano     : Piano / Keys / Synth / Organ (2-octave interactive keyboard)
 *  - guitar    : Guitar (Acoustic / Electric / Classical — 6-string E A D G B e chord box + fretboard/TAB)
 *  - ukulele   : Ukulele (4-string G C E A re-entrant chord box + fretboard/TAB)
 *  - bass      : Bass Guitar (Bass clef + 4-string E A D G root/fifth groove neck)
 *  - violin    : Violin / Strings (4-string fretless G D A E 1st-position fingerboard)
 */
import { pitchToMidi } from './notes.js';

export const INSTRUMENT_MODES = [
  {
    id: 'universal',
    label: 'Sheet & Chords',
    shortLabel: 'Sheet',
    covers: 'Voice, general music theory & any instrument',
    clef: 'auto',
  },
  {
    id: 'piano',
    label: 'Piano / Keys',
    shortLabel: 'Piano',
    covers: 'Piano, Keyboard, Synth & Organ',
    clef: 'auto',
  },
  {
    id: 'guitar',
    label: 'Guitar',
    shortLabel: 'Guitar',
    covers: 'Acoustic, Electric & Classical (E A D G B e)',
    clef: 'treble',
  },
  {
    id: 'ukulele',
    label: 'Ukulele',
    shortLabel: 'Uke',
    covers: '4-string G C E A tuning',
    clef: 'treble',
  },
  {
    id: 'bass',
    label: 'Bass',
    shortLabel: 'Bass',
    covers: '4-string E A D G (Bass Clef & Root/5th groove)',
    clef: 'bass',
  },
  {
    id: 'violin',
    label: 'Violin / Strings',
    shortLabel: 'Violin',
    covers: 'Fretless G D A E (1st-position fingers 0–4)',
    clef: 'treble',
  },
];

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_TO_SEMI = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11, 'B#': 0,
};

const FLAT_KEY_ROOTS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

const SOLFEGE_SHARP = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const SOLFEGE_FLAT = ['Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

export function prettyNote(name) {
  return String(name || '').replace(/#/g, '♯').replace(/(?<=^[A-G])b/g, '♭');
}

export function midiToNoteName(midi, preferFlats = false) {
  const m = Math.max(0, Math.min(127, Math.round(Number(midi) || 60)));
  const pc = ((m % 12) + 12) % 12;
  const oct = Math.floor(m / 12) - 1;
  const table = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  return `${table[pc]}${oct}`;
}

export function noteToSolfege(noteName) {
  const clean = String(noteName || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = /^([A-Ga-g])([#b])?([0-8])?$/.exec(clean);
  if (!m) return 'Do';
  const pc = m[1].toUpperCase() + (m[2] || '');
  const semi = NOTE_TO_SEMI[pc] ?? 0;
  const useFlat = m[2] === 'b';
  return (useFlat ? SOLFEGE_FLAT : SOLFEGE_SHARP)[semi];
}

export function describeInterval(prevMidi, curMidi) {
  if (!Number.isFinite(prevMidi) || !Number.isFinite(curMidi)) return '';
  const diff = Math.round(curMidi - prevMidi);
  if (diff === 0) return '→';
  const dir = diff > 0 ? '↑' : '↓';
  const abs = Math.abs(diff);
  const names = {
    1: 'm2',
    2: '2nd',
    3: 'm3',
    4: '3rd',
    5: '4th',
    6: 'tri',
    7: '5th',
    8: 'm6',
    9: '6th',
    10: 'm7',
    11: '7th',
    12: 'Oct',
  };
  return `${dir}${names[abs] || `${abs}st`}`;
}

// ---------------------------------------------------------------------------
// Key & Scale Intelligence
// ---------------------------------------------------------------------------

export function parseKeyScale(musicalKey = '') {
  const raw = String(musicalKey || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!raw) return null;
  const m = /^([A-Ga-g][#b]?)\s*(major|maj|minor|min|m)?\b/i.exec(raw);
  if (!m) return null;
  const root = m[1][0].toUpperCase() + m[1].slice(1);
  const rootSemi = NOTE_TO_SEMI[root];
  if (rootSemi === undefined) return null;
  const modeToken = (m[2] || '').toLowerCase();
  const isMinor = modeToken === 'm' || modeToken === 'min' || modeToken === 'minor';
  const intervals = isMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const preferFlats = FLAT_KEY_ROOTS.has(isMinor ? `${root}m` : root) || root.includes('b');
  const table = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  const notes = intervals.map((st) => table[(rootSemi + st) % 12]);
  const pitchClasses = new Set(intervals.map((st) => (rootSemi + st) % 12));
  return {
    label: `${prettyNote(root)} ${isMinor ? 'Minor' : 'Major'}`,
    root,
    rootSemi,
    isMinor,
    preferFlats,
    intervals,
    notes,
    prettyNotes: notes.map(prettyNote),
    pitchClasses,
  };
}

// ---------------------------------------------------------------------------
// Chord Parsing, Voicing & Scale Degree (Roman Numerals)
// ---------------------------------------------------------------------------

const CHORD_QUALITIES = [
  { re: /^(?:maj7|Maj7|MAJ7|M7|Δ7?)$/, id: 'maj7', intervals: [0, 4, 7, 11], label: 'Major 7 · dreamy & lush', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:m7b5|min7b5|ø7?)$/i, id: 'm7b5', intervals: [0, 3, 6, 10], label: 'Half-dim · dramatic pull', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:m7|min7|-7)$/, id: 'min7', intervals: [0, 3, 7, 10], label: 'Minor 7 · warm & soulful', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:m9|min9)$/, id: 'min9', intervals: [0, 3, 7, 10, 14], label: 'Minor 9 · silky R&B', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:maj9|Maj9|MAJ9|M9)$/, id: 'maj9', intervals: [0, 4, 7, 11, 14], label: 'Major 9 · floating', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:7|dom7)$/i, id: 'dom7', intervals: [0, 4, 7, 10], label: 'Dominant 7 · tension → resolve', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:9)$/, id: 'dom9', intervals: [0, 4, 7, 10, 14], label: '9th · funky color', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:add9|add2)$/i, id: 'add9', intervals: [0, 4, 7, 14], label: 'Add 9 · shimmering major', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:madd9|minadd9)$/, id: 'madd9', intervals: [0, 3, 7, 14], label: 'Minor add 9 · cinematic', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:sus4|4)$/i, id: 'sus4', intervals: [0, 5, 7], label: 'Sus 4 · open & expectant', fingers: ['1', '3', '5'] },
  { re: /^(?:sus2|2)$/i, id: 'sus2', intervals: [0, 2, 7], label: 'Sus 2 · airy & modern', fingers: ['1', '2', '5'] },
  { re: /^(?:dim7|°7)$/i, id: 'dim7', intervals: [0, 3, 6, 9], label: 'Diminished 7 · suspense', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:dim|°)$/i, id: 'dim', intervals: [0, 3, 6], label: 'Diminished · tense', fingers: ['1', '3', '5'] },
  { re: /^(?:aug|\+)$/i, id: 'aug', intervals: [0, 4, 8], label: 'Augmented · lifted', fingers: ['1', '3', '5'] },
  { re: /^(?:5)$/, id: 'power', intervals: [0, 7], label: 'Power chord · punchy', fingers: ['1', '5'] },
  { re: /^(?:m6|min6)$/, id: 'm6', intervals: [0, 3, 7, 9], label: 'Minor 6 · noir vintage', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:6)$/, id: 'maj6', intervals: [0, 4, 7, 9], label: 'Major 6 · sweet warm', fingers: ['1', '2', '3', '5'] },
  { re: /^(?:m|min|-)$/, id: 'minor', intervals: [0, 3, 7], label: 'Minor · emotional & moody', fingers: ['1', '3', '5'] },
  { re: /^(?:|maj|Maj|MAJ|M)$/, id: 'major', intervals: [0, 4, 7], label: 'Major · bright & stable', fingers: ['1', '3', '5'] },
];

export function parseChordSymbol(chordStr = '') {
  const raw = String(chordStr || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!raw || raw === 'N.C.' || raw === 'NC') return null;

  const [mainPart, bassPart] = raw.split('/');
  const m = /^([A-Ga-g])([#b])?(.*)$/.exec(mainPart.trim());
  if (!m) return null;
  const root = m[1].toUpperCase() + (m[2] || '');
  const rootSemi = NOTE_TO_SEMI[root];
  if (rootSemi === undefined) return null;

  const suffix = (m[3] || '').trim();
  let matched = CHORD_QUALITIES.find((q) => q.re.test(suffix));
  if (!matched) {
    // Graceful fallback: minor if starts with 'm' (and not 'maj'), else major
    matched = /^m(?!aj)/i.test(suffix)
      ? CHORD_QUALITIES.find((q) => q.id === 'minor')
      : CHORD_QUALITIES.find((q) => q.id === 'major');
  }

  let bass = root;
  let bassSemi = rootSemi;
  if (bassPart) {
    const bm = /^([A-Ga-g])([#b])?/.exec(bassPart.trim());
    if (bm) {
      const bRoot = bm[1].toUpperCase() + (bm[2] || '');
      if (NOTE_TO_SEMI[bRoot] !== undefined) {
        bass = bRoot;
        bassSemi = NOTE_TO_SEMI[bRoot];
      }
    }
  }

  const preferFlats = root.includes('b') || FLAT_KEY_ROOTS.has(matched.id.startsWith('min') ? `${root}m` : root);
  const table = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  const pitchClasses = Array.from(new Set(matched.intervals.map((i) => (rootSemi + i) % 12)));
  const noteNames = pitchClasses.map((pc) => table[pc]);
  const prettyNoteNames = noteNames.map(prettyNote);

  // Voice cleanly around octave 3-4 for piano & 5-line staff chord stacks
  const rootOct = rootSemi >= 8 ? 3 : 4; // A3..B3 or C4..G#4 so stacks sit nicely on treble staff
  const baseMidi = (rootOct + 1) * 12 + rootSemi;
  const midiNotes = matched.intervals.slice(0, 4).map((st) => baseMidi + st);
  const staffNotes = midiNotes.map((mm) => midiToNoteName(mm, preferFlats));

  // Lower voicing around C3..B3 for rich warm chord audio preview & piano left-hand
  const lhBaseMidi = 48 + rootSemi; // C3..B3
  const previewMidiNotes = [
    bassSemi !== rootSemi ? 36 + bassSemi : lhBaseMidi - 12,
    ...matched.intervals.slice(0, 4).map((st) => lhBaseMidi + st),
  ];

  return {
    raw,
    symbol: `${prettyNote(root)}${suffix}${bassPart ? `/${prettyNote(bass)}` : ''}`,
    root,
    rootSemi,
    bass,
    bassSemi,
    quality: matched.id,
    qualityLabel: matched.label,
    intervals: matched.intervals,
    pitchClasses,
    noteNames,
    prettyNoteNames,
    midiNotes,
    staffNotes,
    previewMidiNotes,
    pianoFingerings: matched.fingers,
    isMinor: matched.id === 'minor' || matched.id === 'min7' || matched.id === 'min9' || matched.id === 'm6' || matched.id === 'madd9' || matched.id === 'm7b5',
  };
}

export function getChordScaleDegree(chordStr, musicalKey) {
  const chord = parseChordSymbol(chordStr);
  const key = parseKeyScale(musicalKey);
  if (!chord || !key) return '';
  const rel = ((chord.rootSemi - key.rootSemi) % 12 + 12) % 12;
  const majorMap = { 0: 'I', 2: 'II', 4: 'III', 5: 'IV', 7: 'V', 9: 'VI', 11: 'VII' };
  const minorMap = { 0: 'I', 2: 'II', 3: 'III', 5: 'IV', 7: 'V', 8: 'VI', 10: 'VII' };
  const base = (key.isMinor ? minorMap : majorMap)[rel];
  if (!base) return '';
  if (chord.quality === 'dim' || chord.quality === 'dim7' || chord.quality === 'm7b5') {
    return `${base.toLowerCase()}°`;
  }
  return chord.isMinor ? base.toLowerCase() : base;
}

export function extractChordProgression(noteCues = []) {
  const out = [];
  for (let i = 0; i < noteCues.length; i++) {
    const ch = String(noteCues[i]?.chord || '').trim();
    if (!ch) continue;
    if (out.length === 0 || out[out.length - 1].chord !== ch) {
      out.push({ chord: ch, cueIndex: i, startMs: noteCues[i].startMs || 0 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Guitar Chord Diagrams & 6-String Melody Fretboard (E A D G B e)
// ---------------------------------------------------------------------------

// Open-position shapes: frets array [E6, A5, D4, G3, B2, e1] (-1 = muted X, 0 = open O)
const GUITAR_OPEN_SHAPES = {
  'C:major': { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], baseFret: 1 },
  'C:maj7': { frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0], baseFret: 1 },
  'C:dom7': { frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0], baseFret: 1 },
  'C:add9': { frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4], baseFret: 1 },
  'D:major': { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], baseFret: 1 },
  'D:minor': { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], baseFret: 1 },
  'D:dom7': { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], baseFret: 1 },
  'D:maj7': { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 2, 3], baseFret: 1 },
  'D:min7': { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], baseFret: 1 },
  'D:sus2': { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0], baseFret: 1 },
  'D:sus4': { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 2, 3], baseFret: 1 },
  'E:major': { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], baseFret: 1 },
  'E:minor': { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], baseFret: 1 },
  'E:dom7': { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], baseFret: 1 },
  'E:min7': { frets: [0, 2, 0, 0, 0, 0], fingers: [0, 2, 0, 0, 0, 0], baseFret: 1 },
  'E:sus4': { frets: [0, 2, 2, 2, 0, 0], fingers: [0, 1, 2, 3, 0, 0], baseFret: 1 },
  'F:maj7': { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], baseFret: 1 },
  'G:major': { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], baseFret: 1 },
  'G:dom7': { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], baseFret: 1 },
  'G:maj7': { frets: [3, 2, 0, 0, 0, 2], fingers: [2, 1, 0, 0, 0, 3], baseFret: 1 },
  'A:major': { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1 },
  'A:minor': { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], baseFret: 1 },
  'A:dom7': { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0], baseFret: 1 },
  'A:min7': { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], baseFret: 1 },
  'A:maj7': { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], baseFret: 1 },
  'A:sus2': { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0], baseFret: 1 },
  'A:sus4': { frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 3, 0], baseFret: 1 },
  'B:dom7': { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], baseFret: 1 },
};

// Movable E-shape (root on 6th string E = semi 4) & A-shape (root on 5th string A = semi 9) barre templates
const GUITAR_E_BARRE = {
  major: { rel: [0, 2, 2, 1, 0, 0], fingers: [1, 3, 4, 2, 1, 1], barre: [0, 5] },
  minor: { rel: [0, 2, 2, 0, 0, 0], fingers: [1, 3, 4, 1, 1, 1], barre: [0, 5] },
  dom7: { rel: [0, 2, 0, 1, 0, 0], fingers: [1, 3, 1, 2, 1, 1], barre: [0, 5] },
  min7: { rel: [0, 2, 0, 0, 0, 0], fingers: [1, 3, 1, 1, 1, 1], barre: [0, 5] },
  maj7: { rel: [0, -1, 1, 1, 0, -1], fingers: [1, 0, 3, 4, 2, 0], barre: null },
  sus4: { rel: [0, 2, 2, 2, 0, 0], fingers: [1, 2, 3, 4, 1, 1], barre: [0, 5] },
  power: { rel: [0, 2, 2, -1, -1, -1], fingers: [1, 3, 4, 0, 0, 0], barre: null },
  dim: { rel: [0, 1, 2, 0, -1, -1], fingers: [1, 2, 4, 1, 0, 0], barre: null },
  aug: { rel: [0, 3, 2, 1, 1, -1], fingers: [0, 4, 3, 1, 1, 0], barre: null },
};

const GUITAR_A_BARRE = {
  major: { rel: [-1, 0, 2, 2, 2, 0], fingers: [0, 1, 3, 3, 3, 1], barre: [1, 5] },
  minor: { rel: [-1, 0, 2, 2, 1, 0], fingers: [0, 1, 3, 4, 2, 1], barre: [1, 5] },
  dom7: { rel: [-1, 0, 2, 0, 2, 0], fingers: [0, 1, 3, 1, 4, 1], barre: [1, 5] },
  min7: { rel: [-1, 0, 2, 0, 1, 0], fingers: [0, 1, 3, 1, 2, 1], barre: [1, 5] },
  maj7: { rel: [-1, 0, 2, 1, 2, 0], fingers: [0, 1, 3, 2, 4, 1], barre: [1, 5] },
  sus2: { rel: [-1, 0, 2, 2, 0, 0], fingers: [0, 1, 3, 4, 1, 1], barre: [1, 5] },
  sus4: { rel: [-1, 0, 2, 2, 3, 0], fingers: [0, 1, 2, 3, 4, 1], barre: [1, 5] },
  power: { rel: [-1, 0, 2, 2, -1, -1], fingers: [0, 1, 3, 4, 0, 0], barre: null },
  dim: { rel: [-1, 0, 1, 2, 1, -1], fingers: [0, 1, 2, 4, 3, 0], barre: null },
};

export function getGuitarChordVoicing(chordStr) {
  const parsed = parseChordSymbol(chordStr);
  if (!parsed) return null;

  // Normalize enharmonic root to sharp name for open-chord table lookup
  const canonicalRoot = SHARP_NAMES[parsed.rootSemi];
  const openKey = `${canonicalRoot}:${parsed.quality}`;
  if (GUITAR_OPEN_SHAPES[openKey]) {
    return {
      symbol: parsed.symbol,
      strings: ['E', 'A', 'D', 'G', 'B', 'e'],
      ...GUITAR_OPEN_SHAPES[openKey],
      barre: null,
    };
  }

  // Pick lowest comfortable movable barre (E-shape vs A-shape)
  const qKey =
    parsed.quality in GUITAR_A_BARRE || parsed.quality in GUITAR_E_BARRE
      ? parsed.quality
      : parsed.isMinor
        ? 'minor'
        : 'major';

  const eFret = ((parsed.rootSemi - 4) + 12) % 12 || 12; // F=1, F#=2, G=3, G#=4, A=5...
  const aFret = ((parsed.rootSemi - 9) + 12) % 12 || 12; // Bb=1, B=2, C=3, C#=4, D=5...

  const useA = GUITAR_A_BARRE[qKey] && (aFret <= eFret || !GUITAR_E_BARRE[qKey]);
  const tpl = useA ? GUITAR_A_BARRE[qKey] : GUITAR_E_BARRE[qKey] || GUITAR_E_BARRE.major;
  const rootFret = useA ? aFret : eFret;
  const frets = tpl.rel.map((r) => (r < 0 ? -1 : rootFret + r));
  const activeFrets = frets.filter((f) => f > 0);
  const minFret = activeFrets.length ? Math.min(...activeFrets) : 1;
  const baseFret = minFret <= 2 ? 1 : minFret;

  return {
    symbol: parsed.symbol,
    strings: ['E', 'A', 'D', 'G', 'B', 'e'],
    frets,
    fingers: tpl.fingers,
    baseFret,
    barre: tpl.barre ? { fret: rootFret, fromString: tpl.barre[0], toString: tpl.barre[1] } : null,
  };
}

export const GUITAR_STRINGS = [
  { name: 'E', midi: 40 },
  { name: 'A', midi: 45 },
  { name: 'D', midi: 50 },
  { name: 'G', midi: 55 },
  { name: 'B', midi: 59 },
  { name: 'e', midi: 64 },
];

export function mapMidiToGuitarFret(midi) {
  let m = Math.round(Number(midi) || 60);
  while (m < 40) m += 12;
  while (m > 84) m -= 12;

  let best = { stringIdx: 3, stringName: 'G', fret: 0, tag: 'G0', midi: m };
  let bestScore = Infinity;
  for (let s = 0; s < GUITAR_STRINGS.length; s++) {
    const fret = m - GUITAR_STRINGS[s].midi;
    if (fret < 0 || fret > 17) continue;
    // Prefer open & frets 0..7 (beginner-friendly 1st-to-5th position)
    const score = fret <= 5 ? fret * 0.9 : fret * 1.45;
    if (score < bestScore) {
      bestScore = score;
      best = {
        stringIdx: s,
        stringName: GUITAR_STRINGS[s].name,
        fret,
        tag: `${GUITAR_STRINGS[s].name}${fret}`,
        midi: m,
      };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Ukulele Chord Diagrams & 4-String Melody Fretboard (G C E A)
// ---------------------------------------------------------------------------

const UKULELE_OPEN_SHAPES = {
  'C:major': [0, 0, 0, 3],
  'C:minor': [0, 3, 3, 3],
  'C:dom7': [0, 0, 0, 1],
  'C:maj7': [0, 0, 0, 2],
  'C:min7': [3, 3, 3, 3],
  'D:major': [2, 2, 2, 0],
  'D:minor': [2, 2, 1, 0],
  'D:dom7': [2, 2, 2, 3],
  'D:min7': [2, 2, 1, 3],
  'E:major': [1, 4, 0, 2],
  'E:minor': [0, 4, 3, 2],
  'E:dom7': [1, 2, 0, 2],
  'E:min7': [0, 2, 0, 2],
  'F:major': [2, 0, 1, 0],
  'F:minor': [1, 0, 1, 3],
  'F:maj7': [2, 4, 1, 3],
  'F:dom7': [2, 3, 1, 0],
  'G:major': [0, 2, 3, 2],
  'G:minor': [0, 2, 3, 1],
  'G:dom7': [0, 2, 1, 2],
  'G:maj7': [0, 2, 2, 2],
  'G:min7': [0, 2, 1, 1],
  'A:major': [2, 1, 0, 0],
  'A:minor': [2, 0, 0, 0],
  'A:dom7': [0, 1, 0, 0],
  'A:min7': [0, 0, 0, 0],
  'A:maj7': [1, 1, 0, 0],
  'A#:major': [3, 2, 1, 1],
  'A#:minor': [3, 1, 1, 1],
  'B:major': [4, 3, 2, 2],
  'B:minor': [4, 2, 2, 2],
  'B:dom7': [2, 3, 2, 2],
  'B:min7': [2, 2, 2, 2],
};

export const UKULELE_STRINGS = [
  { name: 'G', midi: 67 },
  { name: 'C', midi: 60 },
  { name: 'E', midi: 64 },
  { name: 'A', midi: 69 },
];

export function getUkuleleChordVoicing(chordStr) {
  const parsed = parseChordSymbol(chordStr);
  if (!parsed) return null;
  const canonicalRoot = SHARP_NAMES[parsed.rootSemi];
  const open = UKULELE_OPEN_SHAPES[`${canonicalRoot}:${parsed.quality}`];
  let frets = open;

  if (!frets) {
    // Dynamic 4-string voicing solver: find lowest playable fret per string belonging to chord tones
    const targetPcs = new Set(parsed.pitchClasses);
    frets = UKULELE_STRINGS.map((st) => {
      for (let f = 0; f <= 7; f++) {
        if (targetPcs.has((st.midi + f) % 12)) return f;
      }
      return 0;
    });
  }

  const pos = frets.filter((f) => f > 0);
  const minFret = pos.length ? Math.min(...pos) : 1;
  const maxFret = pos.length ? Math.max(...pos) : 1;
  const baseFret = maxFret <= 4 ? 1 : minFret;
  return {
    symbol: parsed.symbol,
    strings: ['G', 'C', 'E', 'A'],
    frets,
    baseFret,
  };
}

export function mapMidiToUkuleleFret(midi) {
  let m = Math.round(Number(midi) || 64);
  while (m < 60) m += 12;
  while (m > 84) m -= 12;

  let best = { stringIdx: 1, stringName: 'C', fret: 0, tag: 'C0', midi: m };
  let bestScore = Infinity;
  for (let s = 0; s < UKULELE_STRINGS.length; s++) {
    const fret = m - UKULELE_STRINGS[s].midi;
    if (fret < 0 || fret > 14) continue;
    const score = fret + (s === 0 ? 0.25 : 0); // Slight preference for C/E/A linear ascending order
    if (score < bestScore) {
      bestScore = score;
      best = {
        stringIdx: s,
        stringName: UKULELE_STRINGS[s].name,
        fret,
        tag: `${UKULELE_STRINGS[s].name}${fret}`,
        midi: m,
      };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Bass Guitar 4-String Groove & Fretboard (E1 A1 D2 G2)
// ---------------------------------------------------------------------------

export const BASS_STRINGS = [
  { name: 'E', midi: 28 },
  { name: 'A', midi: 33 },
  { name: 'D', midi: 38 },
  { name: 'G', midi: 43 },
];

export function mapMidiToBassFret(midi) {
  let m = Math.round(Number(midi) || 40);
  while (m > 55) m -= 12; // Fold high vocal/melody notes cleanly into bass register (E1..G3)
  while (m < 28) m += 12;

  let best = { stringIdx: 0, stringName: 'E', fret: 0, tag: 'E0', midi: m };
  let bestScore = Infinity;
  for (let s = 0; s < BASS_STRINGS.length; s++) {
    const fret = m - BASS_STRINGS[s].midi;
    if (fret < 0 || fret > 14) continue;
    const score = fret <= 5 ? fret * 0.9 : fret * 1.4;
    if (score < bestScore) {
      bestScore = score;
      best = {
        stringIdx: s,
        stringName: BASS_STRINGS[s].name,
        fret,
        tag: `${BASS_STRINGS[s].name}${fret}`,
        midi: m,
      };
    }
  }
  return best;
}

export function getBassGrooveGuide(chordStr) {
  const parsed = parseChordSymbol(chordStr);
  if (!parsed) return null;
  const rootMidi = 28 + ((parsed.bassSemi - 4 + 12) % 12); // E1..D#2
  const fifthMidi = rootMidi + 7;
  const octaveMidi = rootMidi + 12;
  const thirdOffset = parsed.isMinor ? 3 : 4;
  const thirdMidi = rootMidi + thirdOffset;
  return {
    symbol: parsed.symbol,
    root: mapMidiToBassFret(rootMidi),
    third: mapMidiToBassFret(thirdMidi),
    fifth: mapMidiToBassFret(fifthMidi),
    octave: mapMidiToBassFret(octaveMidi),
  };
}

// ---------------------------------------------------------------------------
// Violin / Bowed Strings 1st-Position Fingerboard (G3 D4 A4 E5)
// ---------------------------------------------------------------------------

export const VIOLIN_STRINGS = [
  { name: 'G', midi: 55 },
  { name: 'D', midi: 62 },
  { name: 'A', midi: 69 },
  { name: 'E', midi: 76 },
];

const VIOLIN_FINGER_BY_SEMI = [
  { finger: '0', label: 'Open', pos: 0 },
  { finger: '1L', label: 'Low 1', pos: 1 },
  { finger: '1', label: '1st', pos: 2 },
  { finger: '2L', label: 'Low 2', pos: 3 },
  { finger: '2H', label: 'High 2', pos: 4 },
  { finger: '3', label: '3rd', pos: 5 },
  { finger: '3H', label: 'High 3', pos: 6 },
  { finger: '4', label: '4th', pos: 7 },
];

export function mapMidiToViolinPosition(midi) {
  let m = Math.round(Number(midi) || 69);
  while (m < 55) m += 12;
  while (m > 88) m -= 12;

  // Choose highest open string <= m so semi offset stays in 1st position (0..7)
  let stringIdx = 0;
  for (let s = VIOLIN_STRINGS.length - 1; s >= 0; s--) {
    if (m >= VIOLIN_STRINGS[s].midi) {
      stringIdx = s;
      break;
    }
  }
  const semi = Math.max(0, m - VIOLIN_STRINGS[stringIdx].midi);
  const info =
    semi < VIOLIN_FINGER_BY_SEMI.length
      ? VIOLIN_FINGER_BY_SEMI[semi]
      : { finger: `${Math.min(4, Math.ceil(semi / 2))}↑`, label: 'Shift', pos: Math.min(9, semi) };
  const stringName = VIOLIN_STRINGS[stringIdx].name;
  return {
    stringIdx,
    stringName,
    semi,
    finger: info.finger,
    fingerLabel: info.label,
    pos: info.pos,
    tag: `${stringName}${info.finger}`,
    midi: m,
  };
}

/**
 * Formats the concise per-note label directly underneath a notehead on the 5-line staff,
 * combining the user's chosen notation label mode AND the selected instrument's unique position!
 */
export function formatStaffNoteLabel(noteName, { labelMode = 'pitch', instrument = 'universal' } = {}) {
  if (labelMode === 'off' && instrument === 'universal') return '';
  const midi = pitchToMidi(noteName);
  const parts = [];

  if (labelMode === 'pitch') {
    parts.push(prettyNote(noteName));
  } else if (labelMode === 'solfege') {
    parts.push(noteToSolfege(noteName));
  } else if (labelMode === 'both') {
    parts.push(`${prettyNote(noteName)}·${noteToSolfege(noteName)}`);
  }

  // Append unique instrument playing position (no duplicate labels for universal/piano!)
  if (instrument === 'guitar') {
    const pos = mapMidiToGuitarFret(midi);
    parts.push(pos.tag);
  } else if (instrument === 'ukulele') {
    const pos = mapMidiToUkuleleFret(midi);
    parts.push(pos.tag);
  } else if (instrument === 'bass') {
    const pos = mapMidiToBassFret(midi);
    parts.push(pos.tag);
  } else if (instrument === 'violin') {
    const pos = mapMidiToViolinPosition(midi);
    parts.push(pos.tag);
  }

  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Lightweight Web Audio Warm Electric-Piano Sound Preview (PC learners)
// ---------------------------------------------------------------------------

let _previewCtx = null;

function getPreviewAudioCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!_previewCtx) _previewCtx = new Ctx();
  if (_previewCtx.state === 'suspended') {
    _previewCtx.resume().catch(() => {});
  }
  return _previewCtx;
}

export function playMidiPreview(midiList = [], { durationSec = 0.85, strumMs = 28 } = {}) {
  try {
    const ctx = getPreviewAudioCtx();
    if (!ctx) return false;
    const list = Array.isArray(midiList) ? midiList : [midiList];
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.22 / Math.max(1, Math.sqrt(list.length)), now);
    master.connect(ctx.destination);

    list.forEach((midi, idx) => {
      const freq = 440 * Math.pow(2, (Number(midi) - 69) / 12);
      if (!Number.isFinite(freq) || freq < 25 || freq > 4500) return;
      const start = now + (idx * strumMs) / 1000;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const env = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(freq, start);
      osc2.frequency.setValueAtTime(freq * 2, start);

      const overtone = ctx.createGain();
      overtone.gain.setValueAtTime(0.18, start);

      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(0.95, start + 0.018);
      env.gain.exponentialRampToValueAtTime(0.28, start + 0.22);
      env.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc1.connect(env);
      osc2.connect(overtone);
      overtone.connect(env);
      env.connect(master);

      osc1.start(start);
      osc2.start(start);
      osc1.stop(start + durationSec + 0.04);
      osc2.stop(start + durationSec + 0.04);
    });
    return true;
  } catch {
    return false;
  }
}
