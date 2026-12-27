/// Pure music-theory & multi-instrument learning engine for LyricStage Android.
/// Parity port of `client/src/lib/music-theory.js` with 6 genuinely distinct
/// physical instrument systems (zero repetition):
///  - universal : Sheet & Chords
///  - piano     : Piano / Keys / Synth / Organ
///  - guitar    : Guitar (6-string E A D G B e)
///  - ukulele   : Ukulele (4-string G C E A)
///  - bass      : Bass Guitar (4-string E A D G + Bass Clef)
///  - violin    : Violin / Strings (4-string fretless G D A E 1st-position fingers)
library;

import '../models/song.dart';

class InstrumentModeSpec {
  final String id;
  final String label;
  final String shortLabel;
  final String covers;

  const InstrumentModeSpec({
    required this.id,
    required this.label,
    required this.shortLabel,
    required this.covers,
  });
}

const List<InstrumentModeSpec> kInstrumentModes = [
  InstrumentModeSpec(
    id: 'universal',
    label: 'Sheet & Chords',
    shortLabel: 'Sheet',
    covers: 'Voice, general music theory & any instrument',
  ),
  InstrumentModeSpec(
    id: 'piano',
    label: 'Piano / Keys',
    shortLabel: 'Piano',
    covers: 'Piano, Keyboard, Synth & Organ',
  ),
  InstrumentModeSpec(
    id: 'guitar',
    label: 'Guitar',
    shortLabel: 'Guitar',
    covers: 'Acoustic, Electric & Classical (E A D G B e)',
  ),
  InstrumentModeSpec(
    id: 'ukulele',
    label: 'Ukulele',
    shortLabel: 'Uke',
    covers: '4-string G C E A tuning',
  ),
  InstrumentModeSpec(
    id: 'bass',
    label: 'Bass',
    shortLabel: 'Bass',
    covers: '4-string E A D G (Bass Clef & Root/5th groove)',
  ),
  InstrumentModeSpec(
    id: 'violin',
    label: 'Violin / Strings',
    shortLabel: 'Violin',
    covers: 'Fretless G D A E (1st-position fingers 0–4)',
  ),
];

const List<String> kSharpNames = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'
];
const List<String> kFlatNames = [
  'C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'
];

const Map<String, int> kNoteToSemi = {
  'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'Fb': 4, 'E#': 5,
  'F': 5, 'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10,
  'B': 11, 'Cb': 11, 'B#': 0,
};

const Set<String> kFlatKeyRoots = {
  'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm'
};

const List<String> kSolfegeSharp = [
  'Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'
];
const List<String> kSolfegeFlat = [
  'Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'
];

String prettyNoteName(String name) {
  var s = name.replaceAll('#', '♯');
  if (s.length >= 2 &&
      RegExp(r'^[A-G]b').hasMatch(s)) {
    s = '${s[0]}♭${s.substring(2)}';
  }
  return s;
}

int noteNameToMidi(String noteName) {
  final clean = noteName.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  final m = RegExp(r'^([A-Ga-g][#b]?)([0-8])?$').firstMatch(clean);
  if (m == null) return 60;
  final rawPc = m.group(1)!;
  final pc = rawPc[0].toUpperCase() + rawPc.substring(1);
  final semi = kNoteToSemi[pc] ?? 0;
  final oct = m.group(2) != null ? int.tryParse(m.group(2)!) ?? 4 : 4;
  return (oct + 1) * 12 + semi;
}

String midiToNoteName(int midi, {bool preferFlats = false}) {
  final m = midi.clamp(0, 127);
  final pc = ((m % 12) + 12) % 12;
  final oct = (m ~/ 12) - 1;
  final table = preferFlats ? kFlatNames : kSharpNames;
  return '${table[pc]}$oct';
}

String noteToSolfege(String noteName) {
  final clean = noteName.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  final m = RegExp(r'^([A-Ga-g])([#b])?([0-8])?$').firstMatch(clean);
  if (m == null) return 'Do';
  final pc = m.group(1)!.toUpperCase() + (m.group(2) ?? '');
  final semi = kNoteToSemi[pc] ?? 0;
  final useFlat = m.group(2) == 'b';
  return (useFlat ? kSolfegeFlat : kSolfegeSharp)[semi];
}

String describeInterval(int prevMidi, int curMidi) {
  final diff = curMidi - prevMidi;
  if (diff == 0) return '→';
  final dir = diff > 0 ? '↑' : '↓';
  final abs = diff.abs();
  const names = {
    1: 'm2', 2: '2nd', 3: 'm3', 4: '3rd', 5: '4th', 6: 'tri',
    7: '5th', 8: 'm6', 9: '6th', 10: 'm7', 11: '7th', 12: 'Oct',
  };
  return '$dir${names[abs] ?? '${abs}st'}';
}

class KeyScaleInfo {
  final String label;
  final String root;
  final int rootSemi;
  final bool isMinor;
  final List<String> notes;
  final List<String> prettyNotes;

  const KeyScaleInfo({
    required this.label,
    required this.root,
    required this.rootSemi,
    required this.isMinor,
    required this.notes,
    required this.prettyNotes,
  });
}

KeyScaleInfo? parseKeyScale(String musicalKey) {
  final raw = musicalKey.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  if (raw.isEmpty) return null;
  final m = RegExp(r'^([A-Ga-g][#b]?)\s*(major|maj|minor|min|m)?\b', caseSensitive: false)
      .firstMatch(raw);
  if (m == null) return null;
  final rawRoot = m.group(1)!;
  final root = rawRoot[0].toUpperCase() + rawRoot.substring(1);
  final rootSemi = kNoteToSemi[root];
  if (rootSemi == null) return null;
  final mode = (m.group(2) ?? '').toLowerCase();
  final isMinor = mode == 'm' || mode == 'min' || mode == 'minor';
  final intervals = isMinor
      ? const [0, 2, 3, 5, 7, 8, 10]
      : const [0, 2, 4, 5, 7, 9, 11];
  final preferFlats =
      kFlatKeyRoots.contains(isMinor ? '${root}m' : root) || root.contains('b');
  final table = preferFlats ? kFlatNames : kSharpNames;
  final notes = [for (final st in intervals) table[(rootSemi + st) % 12]];
  return KeyScaleInfo(
    label: '${prettyNoteName(root)} ${isMinor ? 'Minor' : 'Major'}',
    root: root,
    rootSemi: rootSemi,
    isMinor: isMinor,
    notes: notes,
    prettyNotes: [for (final n in notes) prettyNoteName(n)],
  );
}

class _ChordQualityDef {
  final RegExp re;
  final String id;
  final List<int> intervals;
  final String label;
  final List<String> fingers;

  const _ChordQualityDef(this.re, this.id, this.intervals, this.label, this.fingers);
}

final List<_ChordQualityDef> _chordQualities = [
  _ChordQualityDef(RegExp(r'^(?:maj7|Maj7|MAJ7|M7|Δ7?)$'), 'maj7', [0, 4, 7, 11], 'Major 7 · dreamy & lush', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:m7b5|min7b5|ø7?)$', caseSensitive: false), 'm7b5', [0, 3, 6, 10], 'Half-dim · dramatic pull', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:m7|min7|-7)$'), 'min7', [0, 3, 7, 10], 'Minor 7 · warm & soulful', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:m9|min9)$'), 'min9', [0, 3, 7, 10, 14], 'Minor 9 · silky R&B', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:maj9|Maj9|MAJ9|M9)$'), 'maj9', [0, 4, 7, 11, 14], 'Major 9 · floating', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:7|dom7)$', caseSensitive: false), 'dom7', [0, 4, 7, 10], 'Dominant 7 · tension → resolve', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:9)$'), 'dom9', [0, 4, 7, 10, 14], '9th · funky color', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:add9|add2)$', caseSensitive: false), 'add9', [0, 4, 7, 14], 'Add 9 · shimmering major', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:madd9|minadd9)$'), 'madd9', [0, 3, 7, 14], 'Minor add 9 · cinematic', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:sus4|4)$', caseSensitive: false), 'sus4', [0, 5, 7], 'Sus 4 · open & expectant', ['1', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:sus2|2)$', caseSensitive: false), 'sus2', [0, 2, 7], 'Sus 2 · airy & modern', ['1', '2', '5']),
  _ChordQualityDef(RegExp(r'^(?:dim7|°7)$', caseSensitive: false), 'dim7', [0, 3, 6, 9], 'Diminished 7 · suspense', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:dim|°)$', caseSensitive: false), 'dim', [0, 3, 6], 'Diminished · tense', ['1', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:aug|\+)$', caseSensitive: false), 'aug', [0, 4, 8], 'Augmented · lifted', ['1', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:5)$'), 'power', [0, 7], 'Power chord · punchy', ['1', '5']),
  _ChordQualityDef(RegExp(r'^(?:m6|min6)$'), 'm6', [0, 3, 7, 9], 'Minor 6 · noir vintage', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:6)$'), 'maj6', [0, 4, 7, 9], 'Major 6 · sweet warm', ['1', '2', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:m|min|-)$'), 'minor', [0, 3, 7], 'Minor · emotional & moody', ['1', '3', '5']),
  _ChordQualityDef(RegExp(r'^(?:|maj|Maj|MAJ|M)$'), 'major', [0, 4, 7], 'Major · bright & stable', ['1', '3', '5']),
];

class ParsedChord {
  final String raw;
  final String symbol;
  final String root;
  final int rootSemi;
  final String bass;
  final int bassSemi;
  final String quality;
  final String qualityLabel;
  final List<int> pitchClasses;
  final List<String> prettyNoteNames;
  final List<String> staffNotes;
  final List<String> pianoFingerings;
  final bool isMinor;

  const ParsedChord({
    required this.raw,
    required this.symbol,
    required this.root,
    required this.rootSemi,
    required this.bass,
    required this.bassSemi,
    required this.quality,
    required this.qualityLabel,
    required this.pitchClasses,
    required this.prettyNoteNames,
    required this.staffNotes,
    required this.pianoFingerings,
    required this.isMinor,
  });
}

ParsedChord? parseChordSymbol(String chordStr) {
  final raw = chordStr.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  if (raw.isEmpty || raw == 'N.C.' || raw == 'NC') return null;

  final slashParts = raw.split('/');
  final mainPart = slashParts.first.trim();
  final bassPart = slashParts.length > 1 ? slashParts[1].trim() : '';

  final m = RegExp(r'^([A-Ga-g])([#b])?(.*)$').firstMatch(mainPart);
  if (m == null) return null;
  final root = m.group(1)!.toUpperCase() + (m.group(2) ?? '');
  final rootSemi = kNoteToSemi[root];
  if (rootSemi == null) return null;

  final suffix = (m.group(3) ?? '').trim();
  _ChordQualityDef? matched;
  for (final q in _chordQualities) {
    if (q.re.hasMatch(suffix)) {
      matched = q;
      break;
    }
  }
  matched ??= RegExp(r'^m(?!aj)', caseSensitive: false).hasMatch(suffix)
      ? _chordQualities.firstWhere((q) => q.id == 'minor')
      : _chordQualities.firstWhere((q) => q.id == 'major');

  var bass = root;
  var bassSemi = rootSemi;
  if (bassPart.isNotEmpty) {
    final bm = RegExp(r'^([A-Ga-g])([#b])?').firstMatch(bassPart);
    if (bm != null) {
      final bRoot = bm.group(1)!.toUpperCase() + (bm.group(2) ?? '');
      if (kNoteToSemi.containsKey(bRoot)) {
        bass = bRoot;
        bassSemi = kNoteToSemi[bRoot]!;
      }
    }
  }

  final preferFlats = root.contains('b') ||
      kFlatKeyRoots.contains(matched.id.startsWith('min') ? '${root}m' : root);
  final table = preferFlats ? kFlatNames : kSharpNames;

  final pcs = <int>[];
  for (final i in matched.intervals) {
    final pc = (rootSemi + i) % 12;
    if (!pcs.contains(pc)) pcs.add(pc);
  }
  final prettyNames = [for (final pc in pcs) prettyNoteName(table[pc])];

  final rootOct = rootSemi >= 8 ? 3 : 4;
  final baseMidi = (rootOct + 1) * 12 + rootSemi;
  final staffNotes = [
    for (final st in matched.intervals.take(4))
      midiToNoteName(baseMidi + st, preferFlats: preferFlats),
  ];

  final isMinor = const {'minor', 'min7', 'min9', 'm6', 'madd9', 'm7b5'}
      .contains(matched.id);

  return ParsedChord(
    raw: raw,
    symbol:
        '${prettyNoteName(root)}$suffix${bassPart.isNotEmpty ? '/${prettyNoteName(bass)}' : ''}',
    root: root,
    rootSemi: rootSemi,
    bass: bass,
    bassSemi: bassSemi,
    quality: matched.id,
    qualityLabel: matched.label,
    pitchClasses: pcs,
    prettyNoteNames: prettyNames,
    staffNotes: staffNotes,
    pianoFingerings: matched.fingers,
    isMinor: isMinor,
  );
}

String getChordScaleDegree(String chordStr, String musicalKey) {
  final chord = parseChordSymbol(chordStr);
  final key = parseKeyScale(musicalKey);
  if (chord == null || key == null) return '';
  final rel = ((chord.rootSemi - key.rootSemi) % 12 + 12) % 12;
  const majorMap = {0: 'I', 2: 'II', 4: 'III', 5: 'IV', 7: 'V', 9: 'VI', 11: 'VII'};
  const minorMap = {0: 'I', 2: 'II', 3: 'III', 5: 'IV', 7: 'V', 8: 'VI', 10: 'VII'};
  final base = (key.isMinor ? minorMap : majorMap)[rel];
  if (base == null) return '';
  if (chord.quality == 'dim' || chord.quality == 'dim7' || chord.quality == 'm7b5') {
    return '${base.toLowerCase()}°';
  }
  return chord.isMinor ? base.toLowerCase() : base;
}

class ChordProgEntry {
  final String chord;
  final int cueIndex;
  final int startMs;
  const ChordProgEntry(this.chord, this.cueIndex, this.startMs);
}

List<ChordProgEntry> extractChordProgression(List<NoteCue> noteCues) {
  final out = <ChordProgEntry>[];
  for (var i = 0; i < noteCues.length; i++) {
    final ch = noteCues[i].chord.trim();
    if (ch.isEmpty) continue;
    if (out.isEmpty || out.last.chord != ch) {
      out.add(ChordProgEntry(ch, i, noteCues[i].startMs));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fretted & Bowed Instrument Mappers (Guitar, Ukulele, Bass, Violin)
// ---------------------------------------------------------------------------

class StringFretPos {
  final int stringIdx;
  final String stringName;
  final int fret;
  final String tag;
  final int midi;

  const StringFretPos({
    required this.stringIdx,
    required this.stringName,
    required this.fret,
    required this.tag,
    required this.midi,
  });
}

class ChordBoxVoicing {
  final String symbol;
  final List<String> strings;
  final List<int> frets;
  final List<int> fingers;
  final int baseFret;
  final int? barreFret;
  final int? barreFrom;
  final int? barreTo;

  const ChordBoxVoicing({
    required this.symbol,
    required this.strings,
    required this.frets,
    required this.fingers,
    required this.baseFret,
    this.barreFret,
    this.barreFrom,
    this.barreTo,
  });
}

const List<(String, int)> kGuitarStrings = [
  ('E', 40), ('A', 45), ('D', 50), ('G', 55), ('B', 59), ('e', 64),
];
const List<(String, int)> kUkuleleStrings = [
  ('G', 67), ('C', 60), ('E', 64), ('A', 69),
];
const List<(String, int)> kBassStrings = [
  ('E', 28), ('A', 33), ('D', 38), ('G', 43),
];
const List<(String, int)> kViolinStrings = [
  ('G', 55), ('D', 62), ('A', 69), ('E', 76),
];

const Map<String, (List<int>, List<int>)> _guitarOpenShapes = {
  'C:major': ([-1, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]),
  'C:maj7': ([-1, 3, 2, 0, 0, 0], [0, 3, 2, 0, 0, 0]),
  'C:dom7': ([-1, 3, 2, 3, 1, 0], [0, 3, 2, 4, 1, 0]),
  'C:add9': ([-1, 3, 2, 0, 3, 3], [0, 2, 1, 0, 3, 4]),
  'D:major': ([-1, -1, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]),
  'D:minor': ([-1, -1, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1]),
  'D:dom7': ([-1, -1, 0, 2, 1, 2], [0, 0, 0, 2, 1, 3]),
  'D:maj7': ([-1, -1, 0, 2, 2, 2], [0, 0, 0, 1, 2, 3]),
  'D:min7': ([-1, -1, 0, 2, 1, 1], [0, 0, 0, 2, 1, 1]),
  'D:sus2': ([-1, -1, 0, 2, 3, 0], [0, 0, 0, 1, 3, 0]),
  'D:sus4': ([-1, -1, 0, 2, 3, 3], [0, 0, 0, 1, 2, 3]),
  'E:major': ([0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]),
  'E:minor': ([0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]),
  'E:dom7': ([0, 2, 0, 1, 0, 0], [0, 2, 0, 1, 0, 0]),
  'E:min7': ([0, 2, 0, 0, 0, 0], [0, 2, 0, 0, 0, 0]),
  'E:sus4': ([0, 2, 2, 2, 0, 0], [0, 1, 2, 3, 0, 0]),
  'F:maj7': ([-1, -1, 3, 2, 1, 0], [0, 0, 3, 2, 1, 0]),
  'G:major': ([3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3]),
  'G:dom7': ([3, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 1]),
  'G:maj7': ([3, 2, 0, 0, 0, 2], [2, 1, 0, 0, 0, 3]),
  'A:major': ([-1, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]),
  'A:minor': ([-1, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]),
  'A:dom7': ([-1, 0, 2, 0, 2, 0], [0, 0, 2, 0, 3, 0]),
  'A:min7': ([-1, 0, 2, 0, 1, 0], [0, 0, 2, 0, 1, 0]),
  'A:maj7': ([-1, 0, 2, 1, 2, 0], [0, 0, 2, 1, 3, 0]),
  'A:sus2': ([-1, 0, 2, 2, 0, 0], [0, 0, 1, 2, 0, 0]),
  'A:sus4': ([-1, 0, 2, 2, 3, 0], [0, 0, 1, 2, 3, 0]),
  'B:dom7': ([-1, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4]),
};

ChordBoxVoicing? getGuitarChordVoicing(String chordStr) {
  final parsed = parseChordSymbol(chordStr);
  if (parsed == null) return null;
  final canonicalRoot = kSharpNames[parsed.rootSemi];
  final open = _guitarOpenShapes['$canonicalRoot:${parsed.quality}'];
  if (open != null) {
    return ChordBoxVoicing(
      symbol: parsed.symbol,
      strings: const ['E', 'A', 'D', 'G', 'B', 'e'],
      frets: open.$1,
      fingers: open.$2,
      baseFret: 1,
    );
  }

  final eFret = ((parsed.rootSemi - 4) + 12) % 12;
  final aFret = ((parsed.rootSemi - 9) + 12) % 12;
  final effE = eFret == 0 ? 12 : eFret;
  final effA = aFret == 0 ? 12 : aFret;
  final useA = effA <= effE;
  final rootFret = useA ? effA : effE;

  List<int> rel;
  List<int> fingers;
  int barreFrom;
  int barreTo;
  if (useA) {
    barreFrom = 1;
    barreTo = 5;
    if (parsed.quality == 'min7') {
      rel = [-1, 0, 2, 0, 1, 0];
      fingers = [0, 1, 3, 1, 2, 1];
    } else if (parsed.quality == 'dom7') {
      rel = [-1, 0, 2, 0, 2, 0];
      fingers = [0, 1, 3, 1, 4, 1];
    } else if (parsed.isMinor) {
      rel = [-1, 0, 2, 2, 1, 0];
      fingers = [0, 1, 3, 4, 2, 1];
    } else {
      rel = [-1, 0, 2, 2, 2, 0];
      fingers = [0, 1, 3, 3, 3, 1];
    }
  } else {
    barreFrom = 0;
    barreTo = 5;
    if (parsed.quality == 'min7') {
      rel = [0, 2, 0, 0, 0, 0];
      fingers = [1, 3, 1, 1, 1, 1];
    } else if (parsed.quality == 'dom7') {
      rel = [0, 2, 0, 1, 0, 0];
      fingers = [1, 3, 1, 2, 1, 1];
    } else if (parsed.isMinor) {
      rel = [0, 2, 2, 0, 0, 0];
      fingers = [1, 3, 4, 1, 1, 1];
    } else {
      rel = [0, 2, 2, 1, 0, 0];
      fingers = [1, 3, 4, 2, 1, 1];
    }
  }

  final frets = [for (final r in rel) r < 0 ? -1 : rootFret + r];
  final positive = frets.where((f) => f > 0).toList();
  final minF = positive.isEmpty ? 1 : positive.reduce((a, b) => a < b ? a : b);
  return ChordBoxVoicing(
    symbol: parsed.symbol,
    strings: const ['E', 'A', 'D', 'G', 'B', 'e'],
    frets: frets,
    fingers: fingers,
    baseFret: minF <= 2 ? 1 : minF,
    barreFret: rootFret,
    barreFrom: barreFrom,
    barreTo: barreTo,
  );
}

const Map<String, List<int>> _ukuleleOpenShapes = {
  'C:major': [0, 0, 0, 3], 'C:minor': [0, 3, 3, 3], 'C:dom7': [0, 0, 0, 1],
  'D:major': [2, 2, 2, 0], 'D:minor': [2, 2, 1, 0], 'D:dom7': [2, 2, 2, 3],
  'E:major': [1, 4, 0, 2], 'E:minor': [0, 4, 3, 2], 'E:min7': [0, 2, 0, 2],
  'F:major': [2, 0, 1, 0], 'F:minor': [1, 0, 1, 3], 'F:maj7': [2, 4, 1, 3],
  'G:major': [0, 2, 3, 2], 'G:minor': [0, 2, 3, 1], 'G:dom7': [0, 2, 1, 2],
  'A:major': [2, 1, 0, 0], 'A:minor': [2, 0, 0, 0], 'A:min7': [0, 0, 0, 0],
  'A#:major': [3, 2, 1, 1], 'B:minor': [4, 2, 2, 2], 'B:major': [4, 3, 2, 2],
};

ChordBoxVoicing? getUkuleleChordVoicing(String chordStr) {
  final parsed = parseChordSymbol(chordStr);
  if (parsed == null) return null;
  final canonicalRoot = kSharpNames[parsed.rootSemi];
  var frets = _ukuleleOpenShapes['$canonicalRoot:${parsed.quality}'];
  if (frets == null) {
    final targetPcs = parsed.pitchClasses.toSet();
    frets = [
      for (final st in kUkuleleStrings)
        () {
          for (var f = 0; f <= 7; f++) {
            if (targetPcs.contains((st.$2 + f) % 12)) return f;
          }
          return 0;
        }()
    ];
  }
  final pos = frets.where((f) => f > 0).toList();
  final minF = pos.isEmpty ? 1 : pos.reduce((a, b) => a < b ? a : b);
  final maxF = pos.isEmpty ? 1 : pos.reduce((a, b) => a > b ? a : b);
  return ChordBoxVoicing(
    symbol: parsed.symbol,
    strings: const ['G', 'C', 'E', 'A'],
    frets: frets,
    fingers: const [0, 0, 0, 0],
    baseFret: maxF <= 4 ? 1 : minF,
  );
}

StringFretPos mapMidiToGuitarFret(int midi) {
  var m = midi;
  while (m < 40) {
    m += 12;
  }
  while (m > 84) {
    m -= 12;
  }
  var best = StringFretPos(stringIdx: 3, stringName: 'G', fret: 0, tag: 'G0', midi: m);
  var bestScore = double.infinity;
  for (var s = 0; s < kGuitarStrings.length; s++) {
    final fret = m - kGuitarStrings[s].$2;
    if (fret < 0 || fret > 17) continue;
    final score = fret <= 5 ? fret * 0.9 : fret * 1.45;
    if (score < bestScore) {
      bestScore = score;
      best = StringFretPos(
        stringIdx: s,
        stringName: kGuitarStrings[s].$1,
        fret: fret,
        tag: '${kGuitarStrings[s].$1}$fret',
        midi: m,
      );
    }
  }
  return best;
}

StringFretPos mapMidiToUkuleleFret(int midi) {
  var m = midi;
  while (m < 60) {
    m += 12;
  }
  while (m > 84) {
    m -= 12;
  }
  var best = StringFretPos(stringIdx: 1, stringName: 'C', fret: 0, tag: 'C0', midi: m);
  var bestScore = double.infinity;
  for (var s = 0; s < kUkuleleStrings.length; s++) {
    final fret = m - kUkuleleStrings[s].$2;
    if (fret < 0 || fret > 14) continue;
    final score = fret + (s == 0 ? 0.25 : 0.0);
    if (score < bestScore) {
      bestScore = score;
      best = StringFretPos(
        stringIdx: s,
        stringName: kUkuleleStrings[s].$1,
        fret: fret,
        tag: '${kUkuleleStrings[s].$1}$fret',
        midi: m,
      );
    }
  }
  return best;
}

StringFretPos mapMidiToBassFret(int midi) {
  var m = midi;
  while (m > 55) {
    m -= 12;
  }
  while (m < 28) {
    m += 12;
  }
  var best = StringFretPos(stringIdx: 0, stringName: 'E', fret: 0, tag: 'E0', midi: m);
  var bestScore = double.infinity;
  for (var s = 0; s < kBassStrings.length; s++) {
    final fret = m - kBassStrings[s].$2;
    if (fret < 0 || fret > 14) continue;
    final score = fret <= 5 ? fret * 0.9 : fret * 1.4;
    if (score < bestScore) {
      bestScore = score;
      best = StringFretPos(
        stringIdx: s,
        stringName: kBassStrings[s].$1,
        fret: fret,
        tag: '${kBassStrings[s].$1}$fret',
        midi: m,
      );
    }
  }
  return best;
}

class BassGrooveGuide {
  final String symbol;
  final StringFretPos root;
  final StringFretPos fifth;
  final StringFretPos octave;

  const BassGrooveGuide({
    required this.symbol,
    required this.root,
    required this.fifth,
    required this.octave,
  });
}

BassGrooveGuide? getBassGrooveGuide(String chordStr) {
  final parsed = parseChordSymbol(chordStr);
  if (parsed == null) return null;
  final rootMidi = 28 + ((parsed.bassSemi - 4 + 12) % 12);
  return BassGrooveGuide(
    symbol: parsed.symbol,
    root: mapMidiToBassFret(rootMidi),
    fifth: mapMidiToBassFret(rootMidi + 7),
    octave: mapMidiToBassFret(rootMidi + 12),
  );
}

class ViolinPosition {
  final int stringIdx;
  final String stringName;
  final int semi;
  final String finger;
  final String fingerLabel;
  final String tag;
  final int midi;

  const ViolinPosition({
    required this.stringIdx,
    required this.stringName,
    required this.semi,
    required this.finger,
    required this.fingerLabel,
    required this.tag,
    required this.midi,
  });
}

const List<(String, String)> _violinFingerTable = [
  ('0', 'Open'),
  ('1L', 'Low 1'),
  ('1', '1st'),
  ('2L', 'Low 2'),
  ('2H', 'High 2'),
  ('3', '3rd'),
  ('3H', 'High 3'),
  ('4', '4th'),
];

ViolinPosition mapMidiToViolinPosition(int midi) {
  var m = midi;
  while (m < 55) {
    m += 12;
  }
  while (m > 88) {
    m -= 12;
  }
  var stringIdx = 0;
  for (var s = kViolinStrings.length - 1; s >= 0; s--) {
    if (m >= kViolinStrings[s].$2) {
      stringIdx = s;
      break;
    }
  }
  final semi = (m - kViolinStrings[stringIdx].$2).clamp(0, 12);
  final info = semi < _violinFingerTable.length
      ? _violinFingerTable[semi]
      : ('4↑', 'Shift');
  final sName = kViolinStrings[stringIdx].$1;
  return ViolinPosition(
    stringIdx: stringIdx,
    stringName: sName,
    semi: semi,
    finger: info.$1,
    fingerLabel: info.$2,
    tag: '$sName${info.$1}',
    midi: m,
  );
}

String formatStaffNoteLabel(
  String noteName, {
  String labelMode = 'pitch',
  String instrument = 'universal',
}) {
  if (labelMode == 'off' && instrument == 'universal') return '';
  final midi = noteNameToMidi(noteName);
  final parts = <String>[];
  if (labelMode == 'pitch') {
    parts.add(prettyNoteName(noteName));
  } else if (labelMode == 'solfege') {
    parts.add(noteToSolfege(noteName));
  } else if (labelMode == 'both') {
    parts.add('${prettyNoteName(noteName)}·${noteToSolfege(noteName)}');
  }
  if (instrument == 'guitar') {
    parts.add(mapMidiToGuitarFret(midi).tag);
  } else if (instrument == 'ukulele') {
    parts.add(mapMidiToUkuleleFret(midi).tag);
  } else if (instrument == 'bass') {
    parts.add(mapMidiToBassFret(midi).tag);
  } else if (instrument == 'violin') {
    parts.add(mapMidiToViolinPosition(midi).tag);
  }
  return parts.join(' ');
}
