import 'package:flutter_test/flutter_test.dart';
import 'package:lyricstage_mobile/services/music_theory.dart';

void main() {
  test('music_theory parses chords, scales, Roman numerals, Solfege & all 6 instruments cleanly', () {
    expect(kInstrumentModes.map((m) => m.id).toList(), [
      'universal',
      'piano',
      'guitar',
      'ukulele',
      'bass',
      'violin',
    ]);

    final am7 = parseChordSymbol('Am7');
    expect(am7, isNotNull);
    expect(am7!.prettyNoteNames, ['A', 'C', 'E', 'G']);
    expect(am7.isMinor, isTrue);

    final key = parseKeyScale('A minor');
    expect(key, isNotNull);
    expect(key!.prettyNotes, ['A', 'B', 'C', 'D', 'E', 'F', 'G']);

    expect(getChordScaleDegree('Am', 'A minor'), 'i');
    expect(getChordScaleDegree('F', 'A minor'), 'VI');
    expect(getChordScaleDegree('G7', 'C major'), 'V');

    expect(noteToSolfege('C4'), 'Do');
    expect(noteToSolfege('E4'), 'Mi');
    expect(noteToSolfege('Bb3'), 'Si♭');

    final gAm = getGuitarChordVoicing('Am');
    expect(gAm?.frets, [-1, 0, 2, 2, 1, 0]);
    final uC = getUkuleleChordVoicing('C');
    expect(uC?.frets, [0, 0, 0, 3]);

    expect(mapMidiToGuitarFret(64).tag, 'e0');
    expect(mapMidiToUkuleleFret(69).tag, 'A0');
    expect(mapMidiToBassFret(31).tag, 'E3');
    expect(mapMidiToViolinPosition(71).tag, 'A1');
    expect(mapMidiToViolinPosition(72).tag, 'A2L');
    expect(mapMidiToViolinPosition(73).tag, 'A2H');

    expect(formatStaffNoteLabel('E4', labelMode: 'pitch', instrument: 'guitar'), 'E4 e0');
    expect(formatStaffNoteLabel('A4', labelMode: 'solfege', instrument: 'violin'), 'La A0');
  });
}
