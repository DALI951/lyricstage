import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lyricstage_mobile/models/song.dart';
import 'package:lyricstage_mobile/services/karaoke_schedule.dart';
import 'package:lyricstage_mobile/widgets/notes_stage.dart';

void main() {
  test('computeLocalCuePace adapts between fast rap verses and slow choruses', () {
    final cues = <LyricCue>[];
    var t = 0;
    for (var i = 0; i < 8; i++) {
      cues.add(LyricCue(
        id: i,
        text: 'Running through the shadows never gonna stop moving fast now',
        startMs: t,
        endMs: t + 1800,
      ));
      t += 1900;
    }
    final slowStart = cues.length;
    for (var i = 0; i < 4; i++) {
      cues.add(LyricCue(
        id: slowStart + i,
        text: 'Stay here with me',
        startMs: t,
        endMs: t + 2600,
      ));
      t += 2800;
    }

    final global = computeSongPace(cues);
    final rapLocal = computeLocalCuePace(cues, 2, globalPace: global);
    final slowLocal =
        computeLocalCuePace(cues, slowStart + 1, globalPace: global);

    expect(rapLocal.msPerSyllable, lessThan(170));
    expect(slowLocal.msPerSyllable, greaterThan(340));

    final sched = buildWordSchedule(
      cue: cues[slowStart + 1],
      displayText: cues[slowStart + 1].text,
      nextCueStartMs: cues[slowStart + 2].startMs,
      songPace: global,
      cues: cues,
      cueIndex: slowStart + 1,
    );
    final flat = sched.flat;
    expect(flat.last.endMs - flat.first.startMs, greaterThanOrEqualTo(2100));
  });

  test('findActiveCueIndex and findActiveNoteIndex handle unsorted cues safely', () {
    final cues = [
      const LyricCue(id: 0, text: 'Line 1', startMs: 10000, endMs: 15000),
      const LyricCue(id: 1, text: 'Late chunk', startMs: 137000, endMs: 145000),
      const LyricCue(id: 2, text: 'Earlier line', startMs: 109000, endMs: 114000),
    ];
    expect(findActiveCueIndex(cues, 111000).activeIdx, 2);
    expect(findActiveCueIndex(cues, 140000).activeIdx, 1);

    final notes = [
      const NoteCue(id: 0, startMs: 20000, endMs: 25000, notes: ['E4', 'G4']),
      const NoteCue(id: 1, startMs: 5000, endMs: 9000, notes: ['C4', 'E4']),
    ];
    expect(findActiveNoteIndex(notes, 7000).activeIdx, 1);
    expect(findActiveNoteIndex(notes, 22000).activeIdx, 0);
  });

  test('parsePitchForStaff matches classic 5-line sheet music engraving (E4, G4, B4, D5, F5)', () {
    final e4 = parsePitchForStaff('E4');
    final g4 = parsePitchForStaff('G4');
    final b4 = parsePitchForStaff('B4');
    final d5 = parsePitchForStaff('D5');
    final f5 = parsePitchForStaff('F5');
    final c4 = parsePitchForStaff('C4');
    final aSharp5 = parsePitchForStaff('A#5');

    expect(e4.step, 0);
    expect(e4.stemUp, isTrue);
    expect(g4.step, 2);
    expect(g4.stemUp, isTrue);
    expect(b4.step, 4);
    expect(b4.stemUp, isFalse);
    expect(d5.step, 6);
    expect(d5.stemUp, isFalse);
    expect(f5.step, 8);
    expect(f5.stemUp, isFalse);

    expect(c4.step, -2);
    expect(c4.ledgerSteps, [-2]);
    expect(aSharp5.step, 10);
    expect(aSharp5.ledgerSteps, [10]);
    expect(aSharp5.accidental, '#');

    expect(shouldUseBassClef(const ['E4', 'G4', 'B4', 'D5', 'F5']), isFalse);
    expect(shouldUseBassClef(const ['E2', 'G2', 'A2', 'B2']), isTrue);

    const nc = NoteCue(
      id: 0,
      startMs: 1000,
      endMs: 5000,
      notes: ['E4', 'G4', 'B4', 'D5'],
      beats: [
        BeatPoint(timeMs: 1000, progress: 0.0),
        BeatPoint(timeMs: 2000, progress: 0.5),
        BeatPoint(timeMs: 5000, progress: 1.0),
      ],
    );
    expect(computeNoteCueProgress(nc, 2000), closeTo(0.5, 0.01));
    expect(getNoteSeekMs(nc, 2, 4), 2000);
  });

  testWidgets('NotesStageFull renders Sheet Music Staff view and toggles to Bars view', (tester) async {
    NotesViewPrefs.mode.value = 'staff';
    final song = SongRecord(
      id: 'staff_test_1',
      source: 'local',
      title: 'Staff Notation Demo',
      musicalKey: 'E minor',
      bpm: 112,
      isInstrumental: true,
      noteCues: const [
        NoteCue(
          id: 0,
          startMs: 0,
          endMs: 4000,
          notes: ['E4', 'G4', 'B4', 'D5', 'F5'],
          chord: 'Em7',
          instrument: 'Piano',
          section: 'Intro',
        ),
      ],
      createdAt: 1000,
      updatedAt: 1000,
    );

    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: NotesStageFull(
          song: song,
          nowMs: 1500,
          pal: const SongPalette(),
        ),
      ),
    ));

    expect(find.byType(MusicalStaffView), findsOneWidget);
    expect(find.text('Staff'), findsOneWidget);
    expect(find.text('Bars'), findsOneWidget);

    await tester.tap(find.text('Bars'));
    await tester.pumpAndSettle();
    expect(find.byType(MusicalStaffView), findsNothing);
    expect(find.text('E4'), findsOneWidget);
  });
}
