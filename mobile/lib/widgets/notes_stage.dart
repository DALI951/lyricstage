import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/song.dart';
import '../services/music_theory.dart';

const Map<String, int> _pitchClassSemitone = {
  'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4,
  'F': 5, 'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11,
};

const Map<String, int> _diatonicLetterIndex = {
  'C': 0, 'D': 1, 'E': 2, 'F': 3, 'G': 4, 'A': 5, 'B': 6,
};

const int _trebleBottomLineDiatonic = 4 * 7 + 2; // E4 = 30
const int _bassBottomLineDiatonic = 2 * 7 + 4; // G2 = 18

const String _prefNotesViewMode = 'ls_notes_view_mode_v1';
const String _prefNotesInstrument = 'ls_notes_instrument_v1';
const String _prefNotesLabelMode = 'ls_notes_label_mode_v1';

int pitchToMidi(String noteName) {
  final clean = noteName.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  final m = RegExp(r'^([A-Ga-g][#b]?)([0-8])?$').firstMatch(clean);
  if (m == null) return 60;
  final rawPc = m.group(1)!;
  final pc = rawPc[0].toUpperCase() + rawPc.substring(1);
  final semi = _pitchClassSemitone[pc] ?? 0;
  final oct = m.group(2) != null ? int.tryParse(m.group(2)!) ?? 4 : 4;
  return (oct + 1) * 12 + semi;
}

class StaffPitch {
  final String rawName;
  final String letter;
  final String accidental; // '#', 'b', ''
  final int octave;
  final int diatonicIndex;
  final int step; // 0 = bottom line 1, 4 = middle line 3, 8 = top line 5
  final bool stemUp;
  final List<int> ledgerSteps;

  const StaffPitch({
    required this.rawName,
    required this.letter,
    required this.accidental,
    required this.octave,
    required this.diatonicIndex,
    required this.step,
    required this.stemUp,
    required this.ledgerSteps,
  });
}

StaffPitch parsePitchForStaff(String noteName, {bool bassClef = false}) {
  final clean = noteName.trim().replaceAll('♯', '#').replaceAll('♭', 'b');
  final m = RegExp(r'^([A-Ga-g])([#b])?([0-8])?$').firstMatch(clean);
  final letter = m != null ? m.group(1)!.toUpperCase() : 'C';
  final accidental = (m != null && m.group(2) != null) ? m.group(2)! : '';
  final octave =
      (m != null && m.group(3) != null) ? (int.tryParse(m.group(3)!) ?? 4) : 4;
  final diatonic = octave * 7 + (_diatonicLetterIndex[letter] ?? 0);
  final base = bassClef ? _bassBottomLineDiatonic : _trebleBottomLineDiatonic;
  final step = (diatonic - base).clamp(-6, 14).toInt();
  final ledgers = <int>[];
  if (step <= -2) {
    for (var s = -2; s >= step; s -= 2) {
      ledgers.add(s);
    }
  } else if (step >= 10) {
    for (var s = 10; s <= step; s += 2) {
      ledgers.add(s);
    }
  }
  return StaffPitch(
    rawName: clean.isNotEmpty ? clean : 'C4',
    letter: letter,
    accidental: accidental,
    octave: octave,
    diatonicIndex: diatonic,
    step: step,
    stemUp: step < 4,
    ledgerSteps: ledgers,
  );
}

bool shouldUseBassClef(List<String> notes) {
  if (notes.isEmpty) return false;
  final vals = notes.map((n) => parsePitchForStaff(n).diatonicIndex).toList()
    ..sort();
  return vals[vals.length ~/ 2] < 27;
}

List<String> _foldNotesForInstrument(List<String> notes, String instrument) {
  if (instrument != 'bass') return notes;
  return [
    for (final n in notes)
      () {
        var m = pitchToMidi(n);
        while (m > 55) {
          m -= 12;
        }
        while (m < 28) {
          m += 12;
        }
        return midiToNoteName(m, preferFlats: n.contains('b') || n.contains('♭'));
      }()
  ];
}

double computeNoteCueProgress(NoteCue? cue, int nowMs) {
  if (cue == null) return 0.0;
  final start = cue.startMs;
  final end = cue.endMs > start + 250 ? cue.endMs : start + 2000;
  if (nowMs <= start) return 0.0;
  if (nowMs >= end) return 1.0;

  final beats = cue.beats;
  if (beats != null && beats.length >= 2) {
    if (nowMs <= beats.first.timeMs) return beats.first.progress.clamp(0.0, 1.0);
    if (nowMs >= beats.last.timeMs) return beats.last.progress.clamp(0.0, 1.0);
    for (var i = 0; i < beats.length - 1; i++) {
      final a = beats[i];
      final b = beats[i + 1];
      if (nowMs >= a.timeMs && nowMs <= b.timeMs) {
        final span = (b.timeMs - a.timeMs).clamp(1, 600000);
        return (a.progress + ((nowMs - a.timeMs) / span) * (b.progress - a.progress))
            .clamp(0.0, 1.0);
      }
    }
  }
  return ((nowMs - start) / (end - start)).clamp(0.0, 1.0);
}

int getNoteSeekMs(NoteCue cue, int noteIdx, int noteCount) {
  final start = cue.startMs;
  final end = cue.endMs > start + 250 ? cue.endMs : start + 2000;
  if (noteCount <= 1 || noteIdx <= 0) return start;
  final p = (noteIdx / noteCount).clamp(0.0, 0.98);
  final beats = cue.beats;
  if (beats != null && beats.length >= 2) {
    for (var i = 0; i < beats.length - 1; i++) {
      final a = beats[i];
      final b = beats[i + 1];
      if (p >= a.progress && p <= b.progress) {
        final span = b.progress - a.progress;
        if (span <= 1e-6) return a.timeMs;
        return (a.timeMs + ((p - a.progress) / span) * (b.timeMs - a.timeMs))
            .round();
      }
    }
  }
  return (start + p * (end - start)).round();
}

/// Shared persisted preferences for Staff/Bars, Instrument ("Machine"), and Label mode.
class NotesViewPrefs {
  static final ValueNotifier<String> mode = ValueNotifier<String>('staff');
  static final ValueNotifier<String> instrument = ValueNotifier<String>('universal');
  static final ValueNotifier<String> labelMode = ValueNotifier<String>('pitch');
  static bool _loaded = false;

  static Future<void> ensureLoaded() async {
    if (_loaded) return;
    _loaded = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      final savedMode = prefs.getString(_prefNotesViewMode);
      if (savedMode == 'staff' || savedMode == 'bars') {
        mode.value = savedMode!;
      }
      final savedInst = prefs.getString(_prefNotesInstrument);
      if (savedInst != null && kInstrumentModes.any((m) => m.id == savedInst)) {
        instrument.value = savedInst;
      }
      final savedLbl = prefs.getString(_prefNotesLabelMode);
      if (savedLbl == 'pitch' ||
          savedLbl == 'solfege' ||
          savedLbl == 'both' ||
          savedLbl == 'off') {
        labelMode.value = savedLbl!;
      }
    } catch (_) {}
  }

  static Future<void> setMode(String next) async {
    if (next != 'staff' && next != 'bars') return;
    mode.value = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefNotesViewMode, next);
    } catch (_) {}
  }

  static Future<void> setInstrument(String next) async {
    if (!kInstrumentModes.any((m) => m.id == next)) return;
    instrument.value = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefNotesInstrument, next);
    } catch (_) {}
  }

  static Future<void> cycleLabelMode() async {
    const order = ['pitch', 'solfege', 'both', 'off'];
    final next = order[(order.indexOf(labelMode.value) + 1) % order.length];
    labelMode.value = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefNotesLabelMode, next);
    } catch (_) {}
  }
}

/// Hardware-accelerated 60fps Mood-Adaptive Dark-Glass 5-Line Musical Staff CustomPainter.
/// Zero white paper — inherits LyricStage's mood palette with embedded beat-1 chord stack!
class _MusicalStaffPainter extends CustomPainter {
  final List<StaffPitch> pitches;
  final List<StaffPitch> chordStack;
  final String chordHeader;
  final bool bassClef;
  final double progress;
  final bool isActive;
  final bool isPast;
  final bool compact;
  final String labelMode;
  final String instrument;
  final SongPalette pal;
  final double topPad;

  const _MusicalStaffPainter({
    required this.pitches,
    required this.chordStack,
    required this.chordHeader,
    required this.bassClef,
    required this.progress,
    required this.isActive,
    required this.isPast,
    required this.compact,
    required this.labelMode,
    required this.instrument,
    required this.pal,
    required this.topPad,
  });

  @override
  void paint(Canvas canvas, Size size) {
    if (pitches.isEmpty) return;

    final lineGap = compact ? 8.5 : 12.0;
    final halfStep = lineGap / 2.0;
    final staffH = lineGap * 4.0;
    final bottomLineY = topPad + staffH;
    double stepToY(num step) => bottomLineY - step * halfStep;

    // Optional chord + Roman numeral header cleanly above staff
    if (chordHeader.isNotEmpty && !compact) {
      final chTp = TextPainter(
        text: TextSpan(
          text: chordHeader,
          style: TextStyle(
            color: pal.lit,
            fontSize: 12,
            fontWeight: FontWeight.w900,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      chTp.paint(canvas, const Offset(44, 5));
    }

    final staffPaint = Paint()
      ..color = Colors.white.withValues(alpha: isActive ? 0.34 : 0.22)
      ..strokeWidth = 1.15
      ..isAntiAlias = true;

    for (final s in const [0, 2, 4, 6, 8]) {
      final y = stepToY(s);
      canvas.drawLine(Offset(8, y), Offset(size.width - 8, y), staffPaint);
    }

    final barPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.34)
      ..strokeWidth = 1.6;
    canvas.drawLine(Offset(8, stepToY(8)), Offset(8, stepToY(0)), barPaint);
    canvas.drawLine(
      Offset(size.width - 8, stepToY(8)),
      Offset(size.width - 8, stepToY(0)),
      barPaint,
    );

    final clefTp = TextPainter(
      text: TextSpan(
        text: bassClef ? '𝄢' : '𝄞',
        style: TextStyle(
          color: Colors.white.withValues(alpha: 0.74),
          fontSize: compact ? 28 : 40,
          height: 1.0,
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    clefTp.paint(
      canvas,
      Offset(12, bassClef ? stepToY(7.8) : stepToY(9.2)),
    );

    final hasChordStack = chordStack.isNotEmpty && !compact;
    final leftClefPad = compact ? 34.0 : 44.0;
    final chordColW = hasChordStack ? 36.0 : 0.0;
    final melodyStartX = leftClefPad + chordColW;
    final rightPad = compact ? 14.0 : 20.0;
    final usableW = math.max(60.0, size.width - melodyStartX - rightPad);
    final stepX = usableW / pitches.length;
    final rx = compact ? 5.0 : 6.8;
    final ry = compact ? 3.5 : 4.8;
    final stemLen = lineGap * 3.45;
    final clampedProg = progress.clamp(0.0, 1.0);

    // Embedded beat-1 stacked chord voicing right on the 5-line staff!
    if (hasChordStack) {
      final chordX = leftClefPad + 16.0;
      final dividerPaint = Paint()
        ..color = Colors.white.withValues(alpha: 0.14)
        ..strokeWidth = 1.0;
      canvas.drawLine(
        Offset(melodyStartX - 3, stepToY(8) - 3),
        Offset(melodyStartX - 3, stepToY(0) + 3),
        dividerPaint,
      );
      final chordFill = Paint()
        ..color = pal.orb2.withValues(alpha: isActive ? 0.42 : 0.26)
        ..isAntiAlias = true;
      final chordStroke = Paint()
        ..color = Color.lerp(pal.orb2, Colors.white, 0.35)!
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4
        ..isAntiAlias = true;
      for (final cn in chordStack) {
        final cy = stepToY(cn.step);
        for (final ls in cn.ledgerSteps) {
          canvas.drawLine(
            Offset(chordX - rx * 1.4, stepToY(ls)),
            Offset(chordX + rx * 1.4, stepToY(ls)),
            chordStroke,
          );
        }
        canvas.save();
        canvas.translate(chordX, cy);
        canvas.rotate(-20 * math.pi / 180);
        final rect = Rect.fromCenter(
          center: Offset.zero,
          width: rx * 1.75,
          height: ry * 1.7,
        );
        canvas.drawOval(rect, chordFill);
        canvas.drawOval(rect, chordStroke);
        canvas.restore();
      }
    }

    // Live vertical mood-accent playhead beam
    if (isActive) {
      final firstX = melodyStartX + stepX * 0.5;
      final lastX = melodyStartX + stepX * (pitches.length - 0.5);
      final px = pitches.length == 1
          ? firstX
          : firstX + clampedProg * (lastX - firstX);
      final phPaint = Paint()
        ..color = pal.accent.withValues(alpha: 0.85)
        ..strokeWidth = 2.0;
      canvas.drawLine(Offset(px, topPad - 8), Offset(px, bottomLineY + 10), phPaint);
    }

    final showBottomLabels = labelMode != 'off' ||
        (!compact && const {'guitar', 'ukulele', 'bass', 'violin'}.contains(instrument));

    // Individual melody noteheads & stems
    for (var i = 0; i < pitches.length; i++) {
      final n = pitches[i];
      final cx = melodyStartX + stepX * (i + 0.5);
      final cy = stepToY(n.step);
      final segStart = i / pitches.length;
      final segEnd = (i + 1) / pitches.length;
      final isCurrent =
          isActive && clampedProg >= segStart && clampedProg < segEnd;
      final isLit = isActive ? clampedProg >= segEnd : isPast;

      final Color ink = isCurrent
          ? pal.accent
          : isLit
              ? pal.lit
              : const Color(0xFFF6EFF9);

      for (final ls in n.ledgerSteps) {
        final ly = stepToY(ls);
        canvas.drawLine(
          Offset(cx - rx * 1.65, ly),
          Offset(cx + rx * 1.65, ly),
          Paint()
            ..color = Colors.white.withValues(alpha: 0.45)
            ..strokeWidth = 1.35,
        );
      }

      if (isCurrent) {
        canvas.save();
        canvas.translate(cx, cy);
        canvas.rotate(-20 * math.pi / 180);
        canvas.drawOval(
          Rect.fromCenter(center: Offset.zero, width: rx * 3.6, height: ry * 3.7),
          Paint()..color = pal.accent.withValues(alpha: 0.28),
        );
        canvas.restore();
      }

      if (n.accidental.isNotEmpty) {
        final accTp = TextPainter(
          text: TextSpan(
            text: n.accidental == '#' ? '♯' : '♭',
            style: TextStyle(
              color: ink,
              fontSize: compact ? 11 : 14,
              fontWeight: FontWeight.w700,
              height: 1.0,
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        accTp.paint(canvas, Offset(cx - rx * 2.2, cy - accTp.height * 0.55));
      }

      final stemX = n.stemUp ? cx + rx * 0.86 : cx - rx * 0.86;
      final stemY1 = n.stemUp ? cy - ry * 0.2 : cy + ry * 0.2;
      final stemY2 = n.stemUp ? cy - stemLen : cy + stemLen;
      canvas.drawLine(
        Offset(stemX, stemY1),
        Offset(stemX, stemY2),
        Paint()
          ..color = ink
          ..strokeWidth = compact ? 1.55 : 2.0
          ..strokeCap = StrokeCap.round,
      );

      canvas.save();
      canvas.translate(cx, cy);
      canvas.rotate(-20 * math.pi / 180);
      canvas.drawOval(
        Rect.fromCenter(center: Offset.zero, width: rx * 2, height: ry * 2),
        Paint()
          ..color = ink
          ..isAntiAlias = true,
      );
      canvas.restore();

      if (showBottomLabels) {
        final lblText = formatStaffNoteLabel(
          n.rawName,
          labelMode: labelMode,
          instrument: compact ? 'universal' : instrument,
        );
        if (lblText.isNotEmpty) {
          final lblTp = TextPainter(
            text: TextSpan(
              text: lblText,
              style: TextStyle(
                color: isCurrent
                    ? pal.accent
                    : isLit
                        ? pal.lit
                        : Colors.white.withValues(alpha: 0.66),
                fontSize: compact ? 9.0 : 10.0,
                fontWeight: isCurrent ? FontWeight.w900 : FontWeight.w700,
                fontFamily: 'monospace',
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout();
          lblTp.paint(
            canvas,
            Offset(cx - lblTp.width / 2, size.height - lblTp.height - 2),
          );
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _MusicalStaffPainter old) {
    return old.pitches != pitches ||
        old.chordStack != chordStack ||
        old.chordHeader != chordHeader ||
        old.bassClef != bassClef ||
        (old.progress - progress).abs() > 0.002 ||
        old.isActive != isActive ||
        old.isPast != isPast ||
        old.compact != compact ||
        old.labelMode != labelMode ||
        old.instrument != instrument ||
        old.pal.accent != pal.accent ||
        (old.topPad - topPad).abs() > 0.5;
  }
}

class MusicalStaffView extends StatelessWidget {
  final NoteCue noteCue;
  final String musicalKey;
  final double progress;
  final bool isActive;
  final bool isPast;
  final SongPalette pal;
  final bool compact;
  final bool showLabels;
  final String labelMode;
  final String instrument;
  final void Function(int ms)? onSeekMs;

  const MusicalStaffView({
    super.key,
    required this.noteCue,
    this.musicalKey = '',
    required this.progress,
    required this.isActive,
    this.isPast = false,
    required this.pal,
    this.compact = false,
    this.showLabels = true,
    this.labelMode = 'pitch',
    this.instrument = 'universal',
    this.onSeekMs,
  });

  @override
  Widget build(BuildContext context) {
    if (noteCue.notes.isEmpty) return const SizedBox.shrink();
    final effNotes = _foldNotesForInstrument(noteCue.notes, instrument);
    final bassClef = instrument == 'bass'
        ? true
        : (instrument == 'guitar' || instrument == 'ukulele' || instrument == 'violin')
            ? false
            : shouldUseBassClef(effNotes);
    final pitches = [
      for (final n in effNotes) parsePitchForStaff(n, bassClef: bassClef),
    ];

    final chordInfo = parseChordSymbol(noteCue.chord);
    final degree = getChordScaleDegree(noteCue.chord, musicalKey);
    final chordStack = <StaffPitch>[];
    if (chordInfo != null && !compact) {
      final baseNotes = chordInfo.staffNotes.take(3).toList();
      final foldedChord = bassClef ? _foldNotesForInstrument(baseNotes, 'bass') : baseNotes;
      for (final cn in foldedChord) {
        chordStack.add(parsePitchForStaff(cn, bassClef: bassClef));
      }
    }
    final chordHeader = (chordInfo != null && !compact)
        ? '${chordInfo.symbol}${degree.isNotEmpty ? ' ($degree)' : ''}  ${chordInfo.prettyNoteNames.join(' · ')}'
        : '';

    final effLabelMode = showLabels ? labelMode : 'off';
    final hasBottomLabels = effLabelMode != 'off' ||
        (!compact && const {'guitar', 'ukulele', 'bass', 'violin'}.contains(instrument));

    final lineGap = compact ? 8.5 : 12.0;
    final halfStep = lineGap / 2.0;
    final ry = compact ? 3.5 : 4.8;
    final stemLen = lineGap * 3.45;
    var maxUp = 0.0;
    var maxDown = 0.0;
    for (final n in [...pitches, ...chordStack]) {
      final above = math.max(0.0, (n.step - 8) * halfStep + ry + 3);
      final stemUpExt = n.stemUp
          ? math.max(0.0, (n.step - 8) * halfStep + stemLen + 4)
          : 0.0;
      maxUp = math.max(maxUp, math.max(above, stemUpExt));

      final below = math.max(0.0, (0 - n.step) * halfStep + ry + 4);
      final stemDownExt = !n.stemUp
          ? math.max(0.0, (0 - n.step) * halfStep + stemLen + 4)
          : 0.0;
      maxDown = math.max(maxDown, math.max(below, stemDownExt));
    }
    final headerPad = chordHeader.isNotEmpty ? 20.0 : 8.0;
    final topPad = math.max(compact ? 18.0 : 30.0, maxUp + headerPad);
    final labelFoot = hasBottomLabels ? (compact ? 16.0 : 21.0) : 8.0;
    final bottomPad = math.max(
      compact ? (hasBottomLabels ? 26.0 : 16.0) : (hasBottomLabels ? 38.0 : 24.0),
      maxDown + labelFoot + 4.0,
    );
    final height = topPad + lineGap * 4.0 + bottomPad;
    final slotW = compact ? 38.0 : (effLabelMode == 'both' ? 66.0 : 54.0);
    final leftTotal = (compact ? 34.0 : 44.0) + (chordStack.isNotEmpty ? 36.0 : 0.0);
    final minW = math.max(compact ? 220.0 : 300.0, leftTotal + 22.0 + pitches.length * slotW);

    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: isActive
              ? [
                  Color.lerp(const Color(0xFF0E0818), pal.orb1, 0.14)!,
                  Color.lerp(const Color(0xFF130B1F), pal.orb2, 0.12)!,
                ]
              : const [Color(0x990A0612), Color(0xBD0F091A)],
        ),
        borderRadius: BorderRadius.circular(compact ? 11 : 14),
        border: Border.all(
          color: isActive
              ? pal.accent.withValues(alpha: 0.72)
              : Colors.white.withValues(alpha: 0.11),
          width: isActive ? 1.4 : 1.0,
        ),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: GestureDetector(
          onTapUp: (details) {
            if (onSeekMs == null) return;
            final rightPad = compact ? 14.0 : 20.0;
            final usableW = math.max(60.0, minW - leftTotal - rightPad);
            final rel = ((details.localPosition.dx - leftTotal) / usableW).clamp(0.0, 0.999);
            final noteIdx = (rel * pitches.length).floor().clamp(0, pitches.length - 1);
            onSeekMs!(getNoteSeekMs(noteCue, noteIdx, pitches.length));
          },
          child: RepaintBoundary(
            child: CustomPaint(
              size: Size(minW, height),
              painter: _MusicalStaffPainter(
                pitches: pitches,
                chordStack: chordStack,
                chordHeader: chordHeader,
                bassClef: bassClef,
                progress: progress,
                isActive: isActive,
                isPast: isPast,
                compact: compact,
                labelMode: effLabelMode,
                instrument: instrument,
                pal: pal,
                topPad: topPad,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Hardware-Accelerated Mobile Instrument Visual Painters (Zero Repetition!)
// ---------------------------------------------------------------------------

class _PianoGuidePainter extends CustomPainter {
  final Set<int> chordPcs;
  final int rootSemi;
  final int activeMidi;
  final int startMidi;
  final SongPalette pal;

  const _PianoGuidePainter({
    required this.chordPcs,
    required this.rootSemi,
    required this.activeMidi,
    required this.startMidi,
    required this.pal,
  });

  static const Set<int> _blackSemis = {1, 3, 6, 8, 10};

  @override
  void paint(Canvas canvas, Size size) {
    final whites = <int>[];
    final blacks = <(int, int)>[];
    for (var m = startMidi; m < startMidi + 24; m++) {
      final semi = ((m % 12) + 12) % 12;
      if (_blackSemis.contains(semi)) {
        blacks.add((m, whites.length - 1));
      } else {
        whites.add(m);
      }
    }
    if (whites.isEmpty) return;
    final wKeyW = size.width / whites.length;
    final bKeyW = wKeyW * 0.62;
    final bKeyH = size.height * 0.58;
    final activeSemi = activeMidi >= 0 ? ((activeMidi % 12) + 12) % 12 : -1;

    for (var i = 0; i < whites.length; i++) {
      final m = whites[i];
      final semi = ((m % 12) + 12) % 12;
      final isAct = m == activeMidi ||
          (activeMidi >= 0 &&
              semi == activeSemi &&
              (activeMidi < startMidi || activeMidi >= startMidi + 24));
      final isChord = chordPcs.contains(semi);
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(i * wKeyW + 0.8, 0.5, wKeyW - 1.6, size.height - 1),
        const Radius.circular(4),
      );
      final fill = isAct
          ? pal.accent
          : isChord
              ? Color.lerp(const Color(0xFFF6F0FC), pal.orb2, 0.45)!
              : const Color(0xE8F6F0FC);
      canvas.drawRRect(rect, Paint()..color = fill);
      canvas.drawRRect(
        rect,
        Paint()
          ..color = const Color(0xAA120814)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1,
      );
      if (isAct || isChord || semi == 0) {
        final lbl = prettyNoteName(midiToNoteName(m)).replaceAll(RegExp(r'\d+$'), '');
        final tp = TextPainter(
          text: TextSpan(
            text: lbl,
            style: const TextStyle(
              color: Color(0xFF140B1D),
              fontSize: 8.5,
              fontWeight: FontWeight.w900,
              fontFamily: 'monospace',
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(i * wKeyW + (wKeyW - tp.width) / 2, size.height - tp.height - 4));
      }
    }

    for (final (m, leftIdx) in blacks) {
      final semi = ((m % 12) + 12) % 12;
      final isAct = m == activeMidi ||
          (activeMidi >= 0 &&
              semi == activeSemi &&
              (activeMidi < startMidi || activeMidi >= startMidi + 24));
      final isChord = chordPcs.contains(semi);
      final x = (leftIdx + 1) * wKeyW - bKeyW / 2;
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(x, 0.5, bKeyW, bKeyH),
        const Radius.circular(3.5),
      );
      final fill = isAct
          ? pal.accent
          : isChord
              ? Color.lerp(const Color(0xFF140B1D), pal.orb2, 0.72)!
              : const Color(0xFF140B1D);
      canvas.drawRRect(rect, Paint()..color = fill);
      canvas.drawRRect(
        rect,
        Paint()
          ..color = Colors.white.withValues(alpha: 0.16)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.8,
      );
      if (isAct || isChord) {
        canvas.drawCircle(
          Offset(x + bKeyW / 2, bKeyH - 7),
          2.6,
          Paint()..color = Colors.white,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _PianoGuidePainter old) =>
      old.activeMidi != activeMidi ||
      old.startMidi != startMidi ||
      old.rootSemi != rootSemi ||
      old.pal.accent != pal.accent ||
      old.chordPcs.length != chordPcs.length;
}

class _ChordBoxPainter extends CustomPainter {
  final ChordBoxVoicing voicing;
  final SongPalette pal;

  const _ChordBoxPainter({required this.voicing, required this.pal});

  @override
  void paint(Canvas canvas, Size size) {
    final nStr = voicing.strings.length;
    const nFrets = 5;
    const leftPad = 18.0;
    const topPad = 16.0;
    const bottomPad = 15.0;
    const rightPad = 10.0;
    final gridW = size.width - leftPad - rightPad;
    final gridH = size.height - topPad - bottomPad;
    final sGap = gridW / (nStr - 1);
    final fGap = gridH / nFrets;

    if (voicing.baseFret > 1) {
      final tp = TextPainter(
        text: TextSpan(
          text: '${voicing.baseFret}fr',
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.7),
            fontSize: 8.5,
            fontWeight: FontWeight.w700,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(2, topPad + 2));
    } else {
      canvas.drawLine(
        Offset(leftPad - 1, topPad),
        Offset(leftPad + gridW + 1, topPad),
        Paint()
          ..color = Colors.white.withValues(alpha: 0.85)
          ..strokeWidth = 2.8,
      );
    }

    final fretPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.24)
      ..strokeWidth = 1.0;
    for (var f = 0; f <= nFrets; f++) {
      final y = topPad + f * fGap;
      canvas.drawLine(Offset(leftPad, y), Offset(leftPad + gridW, y), fretPaint);
    }

    final strPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.35)
      ..strokeWidth = 1.0;
    for (var s = 0; s < nStr; s++) {
      final x = leftPad + s * sGap;
      canvas.drawLine(Offset(x, topPad), Offset(x, topPad + gridH), strPaint);
      final fret = voicing.frets[s];
      if (fret < 0) {
        final tp = TextPainter(
          text: TextSpan(
            text: '×',
            style: TextStyle(color: Colors.white.withValues(alpha: 0.55), fontSize: 10),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(x - tp.width / 2, topPad - tp.height - 2));
      } else if (fret == 0) {
        canvas.drawCircle(
          Offset(x, topPad - 7),
          3.0,
          Paint()
            ..color = pal.lit
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.3,
        );
      }
      final sTp = TextPainter(
        text: TextSpan(
          text: voicing.strings[s],
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.68),
            fontSize: 8.5,
            fontWeight: FontWeight.w700,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      sTp.paint(canvas, Offset(x - sTp.width / 2, topPad + gridH + 3));
    }

    if (voicing.barreFret != null && voicing.barreFrom != null && voicing.barreTo != null) {
      final rel = voicing.barreFret! - voicing.baseFret + 1;
      if (rel >= 1 && rel <= nFrets) {
        final y = topPad + (rel - 0.5) * fGap;
        final x1 = leftPad + voicing.barreFrom! * sGap - 4;
        final x2 = leftPad + voicing.barreTo! * sGap + 4;
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTRB(x1, y - 4, x2, y + 4),
            const Radius.circular(4),
          ),
          Paint()..color = pal.accent.withValues(alpha: 0.85),
        );
      }
    }

    for (var s = 0; s < nStr; s++) {
      final fret = voicing.frets[s];
      if (fret <= 0) continue;
      final rel = fret - voicing.baseFret + 1;
      if (rel < 1 || rel > nFrets) continue;
      final x = leftPad + s * sGap;
      final y = topPad + (rel - 0.5) * fGap;
      canvas.drawCircle(Offset(x, y), 4.8, Paint()..color = pal.accent);
      final fing = s < voicing.fingers.length ? voicing.fingers[s] : 0;
      if (fing > 0) {
        final tp = TextPainter(
          text: TextSpan(
            text: '$fing',
            style: const TextStyle(
              color: Color(0xFF120814),
              fontSize: 7.5,
              fontWeight: FontWeight.w900,
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(x - tp.width / 2, y - tp.height / 2));
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ChordBoxPainter old) =>
      old.voicing.symbol != voicing.symbol || old.pal.accent != pal.accent;
}

class _TabStripPainter extends CustomPainter {
  final List<(String, int)> strings;
  final List<StringFretPos> positions;
  final int activeIdx;
  final SongPalette pal;

  const _TabStripPainter({
    required this.strings,
    required this.positions,
    required this.activeIdx,
    required this.pal,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rev = strings.reversed.toList();
    final nStr = rev.length;
    const topPad = 10.0;
    const bottomPad = 10.0;
    const leftPad = 24.0;
    const rightPad = 10.0;
    final rowGap = (size.height - topPad - bottomPad) / math.max(1, nStr - 1);

    final linePaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.2)
      ..strokeWidth = 1.0;

    for (var r = 0; r < nStr; r++) {
      final y = topPad + r * rowGap;
      final tp = TextPainter(
        text: TextSpan(
          text: rev[r].$1,
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.72),
            fontSize: 9.5,
            fontWeight: FontWeight.w800,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(6, y - tp.height / 2));
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), linePaint);
    }

    if (positions.isEmpty) return;
    final usableW = math.max(60.0, size.width - leftPad - rightPad);
    final stepX = usableW / positions.length;

    for (var i = 0; i < positions.length; i++) {
      final pos = positions[i];
      final rowIdx = nStr - 1 - pos.stringIdx;
      final y = topPad + rowIdx * rowGap;
      final x = leftPad + (i + 0.5) * stepX;
      final isCurrent = i == activeIdx;
      final isLit = activeIdx >= 0 && i < activeIdx;

      final pillRect = RRect.fromRectAndRadius(
        Rect.fromCenter(center: Offset(x, y), width: 19, height: 13),
        const Radius.circular(4),
      );
      canvas.drawRRect(
        pillRect,
        Paint()
          ..color = isCurrent
              ? pal.accent
              : isLit
                  ? Color.lerp(const Color(0xFF140B1D), pal.orb2, 0.45)!
                  : const Color(0xEA140B1D),
      );
      canvas.drawRRect(
        pillRect,
        Paint()
          ..color = isCurrent
              ? Colors.white
              : isLit
                  ? pal.lit
                  : Colors.white.withValues(alpha: 0.28)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.9,
      );
      final tp = TextPainter(
        text: TextSpan(
          text: '${pos.fret}',
          style: TextStyle(
            color: isCurrent ? const Color(0xFF120814) : const Color(0xFFF6EFF9),
            fontSize: 9.0,
            fontWeight: FontWeight.w900,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(x - tp.width / 2, y - tp.height / 2));
    }
  }

  @override
  bool shouldRepaint(covariant _TabStripPainter old) =>
      old.activeIdx != activeIdx ||
      old.positions.length != positions.length ||
      old.pal.accent != pal.accent;
}

class _ViolinBoardPainter extends CustomPainter {
  final ViolinPosition? activePos;
  final Set<int> chordPcs;
  final SongPalette pal;

  const _ViolinBoardPainter({
    required this.activePos,
    required this.chordPcs,
    required this.pal,
  });

  @override
  void paint(Canvas canvas, Size size) {
    const leftPad = 24.0;
    const rightPad = 10.0;
    const topPad = 22.0;
    const bottomPad = 10.0;
    const headers = ['0', '1L', '1', '2L', '2H', '3', '3H', '4'];
    final colW = (size.width - leftPad - rightPad) / headers.length;
    final rowGap = (size.height - topPad - bottomPad) / 3.0;

    for (var i = 0; i < headers.length; i++) {
      final x = leftPad + (i + 0.5) * colW;
      final isTape = i == 2 || i == 4 || i == 5 || i == 7;
      if (isTape) {
        canvas.drawLine(
          Offset(x, topPad - 2),
          Offset(x, topPad + 3 * rowGap + 2),
          Paint()
            ..color = Colors.white.withValues(alpha: 0.14)
            ..strokeWidth = 1.0,
        );
      }
      final tp = TextPainter(
        text: TextSpan(
          text: headers[i],
          style: TextStyle(
            color: Colors.white.withValues(alpha: isTape ? 0.82 : 0.45),
            fontSize: 8.5,
            fontWeight: FontWeight.w800,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(x - tp.width / 2, 2));
    }

    final rev = kViolinStrings.reversed.toList();
    for (var r = 0; r < rev.length; r++) {
      final origIdx = kViolinStrings.length - 1 - r;
      final y = topPad + r * rowGap;
      final tp = TextPainter(
        text: TextSpan(
          text: rev[r].$1,
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.75),
            fontSize: 9.5,
            fontWeight: FontWeight.w800,
            fontFamily: 'monospace',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(6, y - tp.height / 2));
      canvas.drawLine(
        Offset(leftPad, y),
        Offset(size.width - rightPad, y),
        Paint()
          ..color = Colors.white.withValues(alpha: 0.22)
          ..strokeWidth = 1.0,
      );

      for (var semi = 0; semi < headers.length; semi++) {
        final noteMidi = rev[r].$2 + semi;
        final isAct = activePos != null &&
            activePos!.stringIdx == origIdx &&
            activePos!.semi == semi;
        final isChord = chordPcs.contains(noteMidi % 12);
        if (!isAct && !isChord) continue;
        final cx = leftPad + (semi + 0.5) * colW;
        canvas.drawCircle(
          Offset(cx, y),
          isAct ? 7.0 : 4.5,
          Paint()..color = isAct ? pal.accent : pal.orb2.withValues(alpha: 0.55),
        );
        if (isAct) {
          final fTp = TextPainter(
            text: TextSpan(
              text: activePos!.finger,
              style: const TextStyle(
                color: Color(0xFF120814),
                fontSize: 8.0,
                fontWeight: FontWeight.w900,
                fontFamily: 'monospace',
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout();
          fTp.paint(canvas, Offset(cx - fTp.width / 2, y - fTp.height / 2));
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ViolinBoardPainter old) =>
      old.activePos?.tag != activePos?.tag || old.pal.accent != pal.accent;
}

class _InstrumentGuideDeck extends StatelessWidget {
  final String instrument;
  final String chord;
  final String musicalKey;
  final List<String> phraseNotes;
  final int activeNoteIdx;
  final SongPalette pal;

  const _InstrumentGuideDeck({
    required this.instrument,
    required this.chord,
    required this.musicalKey,
    required this.phraseNotes,
    required this.activeNoteIdx,
    required this.pal,
  });

  @override
  Widget build(BuildContext context) {
    final chordInfo = parseChordSymbol(chord);
    final degree = getChordScaleDegree(chord, musicalKey);
    if (chordInfo == null && phraseNotes.isEmpty) return const SizedBox.shrink();

    final activeNote = (activeNoteIdx >= 0 && activeNoteIdx < phraseNotes.length)
        ? phraseNotes[activeNoteIdx]
        : (phraseNotes.isNotEmpty ? phraseNotes.first : '');
    final activeMidi = activeNote.isNotEmpty ? pitchToMidi(activeNote) : -1;

    return Container(
      margin: const EdgeInsets.fromLTRB(14, 0, 14, 6),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color.lerp(const Color(0xD90A0612), pal.orb1, 0.14)!,
            Color.lerp(const Color(0xD90F091A), pal.orb2, 0.16)!,
          ],
        ),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.white.withValues(alpha: 0.13)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: pal.accent.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(9),
                  border: Border.all(color: pal.accent.withValues(alpha: 0.55)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      chordInfo?.symbol ?? '♪',
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w900,
                        fontFamily: 'monospace',
                        color: Colors.white,
                      ),
                    ),
                    if (degree.isNotEmpty) ...[
                      const SizedBox(width: 5),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.16),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          degree,
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            fontFamily: 'monospace',
                            color: pal.lit,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 9),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (chordInfo != null) ...[
                      Text(
                        'Notes: ${chordInfo.prettyNoteNames.join(' · ')}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w800,
                          fontFamily: 'monospace',
                          color: Colors.white,
                        ),
                      ),
                      Text(
                        chordInfo.qualityLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10.5,
                          color: Colors.white.withValues(alpha: 0.62),
                        ),
                      ),
                    ] else
                      const Text(
                        'Melody phrase',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                      ),
                  ],
                ),
              ),
              if (activeNote.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(99),
                    border: Border.all(color: Colors.white12),
                  ),
                  child: Text(
                    '${prettyNoteName(activeNote)} · ${noteToSolfege(activeNote)}',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      fontFamily: 'monospace',
                      color: pal.accent,
                    ),
                  ),
                ),
            ],
          ),
          if (instrument == 'piano') ...[
            const SizedBox(height: 8),
            Builder(builder: (_) {
              final ref = phraseNotes.isNotEmpty
                  ? (phraseNotes.map(pitchToMidi).toList()..sort())[phraseNotes.length ~/ 2]
                  : (activeMidi > 0 ? activeMidi : 60);
              final baseOct = (((ref - 7) ~/ 12) - 1).clamp(2, 5);
              final startMidi = (baseOct + 1) * 12;
              return RepaintBoundary(
                child: SizedBox(
                  height: 68,
                  width: double.infinity,
                  child: CustomPaint(
                    painter: _PianoGuidePainter(
                      chordPcs: (chordInfo?.pitchClasses ?? const <int>[]).toSet(),
                      rootSemi: chordInfo?.rootSemi ?? -1,
                      activeMidi: activeMidi,
                      startMidi: startMidi,
                      pal: pal,
                    ),
                  ),
                ),
              );
            }),
          ] else if (instrument == 'guitar' || instrument == 'ukulele') ...[
            const SizedBox(height: 8),
            Builder(builder: (_) {
              final isUke = instrument == 'ukulele';
              final voicing = isUke
                  ? getUkuleleChordVoicing(chord)
                  : getGuitarChordVoicing(chord);
              final mapped = [
                for (final n in phraseNotes)
                  isUke
                      ? mapMidiToUkuleleFret(pitchToMidi(n))
                      : mapMidiToGuitarFret(pitchToMidi(n)),
              ];
              return Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  if (voicing != null) ...[
                    Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.045),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.white12),
                      ),
                      child: RepaintBoundary(
                        child: CustomPaint(
                          size: Size(isUke ? 84 : 102, 96),
                          painter: _ChordBoxPainter(voicing: voicing, pal: pal),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                  ],
                  Expanded(
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.035),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.white12),
                      ),
                      child: RepaintBoundary(
                        child: SizedBox(
                          height: isUke ? 72 : 88,
                          child: CustomPaint(
                            painter: _TabStripPainter(
                              strings: isUke ? kUkuleleStrings : kGuitarStrings,
                              positions: mapped,
                              activeIdx: activeNoteIdx,
                              pal: pal,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
            }),
          ] else if (instrument == 'bass') ...[
            const SizedBox(height: 8),
            Builder(builder: (_) {
              final groove = getBassGrooveGuide(chord);
              final mapped = [
                for (final n in phraseNotes) mapMidiToBassFret(pitchToMidi(n)),
              ];
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (groove != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Text(
                        'Bass Groove · Root ${groove.root.tag} · 5th ${groove.fifth.tag} · Oct ${groove.octave.tag}',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          fontFamily: 'monospace',
                          color: pal.lit,
                        ),
                      ),
                    ),
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.035),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.white12),
                    ),
                    child: RepaintBoundary(
                      child: SizedBox(
                        height: 68,
                        width: double.infinity,
                        child: CustomPaint(
                          painter: _TabStripPainter(
                            strings: kBassStrings,
                            positions: mapped,
                            activeIdx: activeNoteIdx,
                            pal: pal,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
            }),
          ] else if (instrument == 'violin') ...[
            const SizedBox(height: 8),
            Builder(builder: (_) {
              final pos = activeMidi > 0 ? mapMidiToViolinPosition(activeMidi) : null;
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.035),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.white12),
                    ),
                    child: RepaintBoundary(
                      child: SizedBox(
                        height: 76,
                        width: double.infinity,
                        child: CustomPaint(
                          painter: _ViolinBoardPainter(
                            activePos: pos,
                            chordPcs: (chordInfo?.pitchClasses ?? const <int>[]).toSet(),
                            pal: pal,
                          ),
                        ),
                      ),
                    ),
                  ),
                  if (pos != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        'Live Finger: ${pos.stringName} string · ${pos.fingerLabel} (${pos.tag})',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          color: pal.lit,
                        ),
                      ),
                    ),
                ],
              );
            }),
          ],
        ],
      ),
    );
  }
}

class _PitchContourRow extends StatelessWidget {
  final List<String> notes;
  final double progress;
  final bool isActive;
  final SongPalette pal;
  final bool compact;
  final String labelMode;
  final String instrument;

  const _PitchContourRow({
    required this.notes,
    required this.progress,
    required this.isActive,
    required this.pal,
    this.compact = false,
    this.labelMode = 'pitch',
    this.instrument = 'universal',
  });

  @override
  Widget build(BuildContext context) {
    if (notes.isEmpty) return const SizedBox.shrink();
    final midis = notes.map(pitchToMidi).toList();
    var minM = midis.first;
    var maxM = midis.first;
    for (final v in midis) {
      if (v < minM) minM = v;
      if (v > maxM) maxM = v;
    }
    final span = (maxM - minM) < 4 ? 4 : (maxM - minM);

    return Wrap(
      spacing: compact ? 4 : 6,
      runSpacing: compact ? 4 : 6,
      children: [
        for (var i = 0; i < notes.length; i++)
          Builder(
            builder: (_) {
              final segStart = i / notes.length;
              final segEnd = (i + 1) / notes.length;
              final isCurrent =
                  isActive && progress >= segStart && progress < segEnd;
              final isLit = isActive && progress >= segEnd;
              final frac =
                  (0.28 + ((midis[i] - minM) / span) * 0.72).clamp(0.25, 1.0);
              final barH = compact ? 15.0 : 22.0;
              final lbl = formatStaffNoteLabel(
                notes[i],
                labelMode: labelMode == 'off' ? 'pitch' : labelMode,
                instrument: compact ? 'universal' : instrument,
              );

              return AnimatedContainer(
                duration: const Duration(milliseconds: 120),
                padding: EdgeInsets.symmetric(
                  horizontal: compact ? 6 : 8,
                  vertical: compact ? 3 : 5,
                ),
                decoration: BoxDecoration(
                  color: isCurrent
                      ? pal.accent
                      : isLit
                          ? pal.accent.withValues(alpha: 0.22)
                          : Colors.white.withValues(alpha: 0.06),
                  borderRadius: BorderRadius.circular(compact ? 8 : 10),
                  border: Border.all(
                    color: isCurrent
                        ? Colors.white
                        : isLit
                            ? pal.accent.withValues(alpha: 0.55)
                            : Colors.white.withValues(alpha: 0.12),
                  ),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: compact ? 4.5 : 6,
                      height: barH,
                      alignment: Alignment.bottomCenter,
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(99),
                      ),
                      child: Container(
                        width: double.infinity,
                        height: barH * frac,
                        decoration: BoxDecoration(
                          color: isCurrent
                              ? const Color(0xFF120814)
                              : isLit
                                  ? pal.lit
                                  : Colors.white54,
                          borderRadius: BorderRadius.circular(99),
                        ),
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      lbl.isNotEmpty ? lbl : notes[i],
                      style: TextStyle(
                        fontSize: compact ? 10 : 11,
                        fontWeight: FontWeight.w800,
                        fontFamily: 'monospace',
                        color: isCurrent
                            ? const Color(0xFF120814)
                            : isLit
                                ? pal.lit
                                : Colors.white70,
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
      ],
    );
  }
}

Widget _buildNotationToggle(String currentMode, SongPalette pal) {
  return Container(
    padding: const EdgeInsets.all(2),
    decoration: BoxDecoration(
      color: Colors.white.withValues(alpha: 0.07),
      borderRadius: BorderRadius.circular(99),
      border: Border.all(color: Colors.white12),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final opt in const [('staff', 'Staff'), ('bars', 'Bars')])
          GestureDetector(
            onTap: () => NotesViewPrefs.setMode(opt.$1),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 140),
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                color: currentMode == opt.$1 ? pal.accent : Colors.transparent,
                borderRadius: BorderRadius.circular(99),
              ),
              child: Text(
                opt.$2,
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w800,
                  color: currentMode == opt.$1
                      ? const Color(0xFF120814)
                      : Colors.white70,
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

/// Compact pinned live chord + mood-adaptive dark Staff/Bars strip shown above lyrics in "Both" mode.
class NotesStageStrip extends StatefulWidget {
  final SongRecord song;
  final int nowMs;
  final SongPalette pal;
  final bool busyNotes;
  final bool canGenerate;
  final void Function(int startMs)? onSeekMs;
  final VoidCallback? onGenerateNotes;

  const NotesStageStrip({
    super.key,
    required this.song,
    required this.nowMs,
    required this.pal,
    this.busyNotes = false,
    this.canGenerate = false,
    this.onSeekMs,
    this.onGenerateNotes,
  });

  @override
  State<NotesStageStrip> createState() => _NotesStageStripState();
}

class _NotesStageStripState extends State<NotesStageStrip> {
  @override
  void initState() {
    super.initState();
    NotesViewPrefs.ensureLoaded();
  }

  @override
  Widget build(BuildContext context) {
    final notes = widget.song.noteCues;
    final pal = widget.pal;
    if (notes.isEmpty) {
      return Container(
        margin: const EdgeInsets.fromLTRB(14, 2, 14, 6),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.05),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.white12),
        ),
        child: Row(
          children: [
            Icon(Icons.music_note_rounded, size: 16, color: pal.accent),
            const SizedBox(width: 8),
            const Expanded(
              child: Text(
                'No AI musical notes yet',
                style: TextStyle(fontSize: 12, color: Color(0xBBFFE0F0)),
              ),
            ),
            if (widget.canGenerate && widget.onGenerateNotes != null)
              FilledButton.tonalIcon(
                onPressed: widget.busyNotes ? null : widget.onGenerateNotes,
                icon: widget.busyNotes
                    ? const SizedBox(
                        width: 12,
                        height: 12,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.auto_awesome_rounded, size: 14),
                label: Text(
                  widget.busyNotes ? 'Extracting…' : 'Generate Notes',
                  style: const TextStyle(fontSize: 11.5),
                ),
                style: FilledButton.styleFrom(
                  visualDensity: VisualDensity.compact,
                ),
              ),
          ],
        ),
      );
    }

    final idxInfo = findActiveNoteIndex(notes, widget.nowMs);
    final active = idxInfo.activeIdx >= 0 ? notes[idxInfo.activeIdx] : null;
    final next = idxInfo.nextIdx >= 0 ? notes[idxInfo.nextIdx] : null;
    final display = active ?? next ?? notes.first;
    final progress = active != null ? computeNoteCueProgress(active, widget.nowMs) : 0.0;
    final chordInfo = parseChordSymbol(display.chord);
    final degree = getChordScaleDegree(display.chord, widget.song.musicalKey);

    return ValueListenableBuilder<String>(
      valueListenable: NotesViewPrefs.mode,
      builder: (_, viewMode, __) => ValueListenableBuilder<String>(
        valueListenable: NotesViewPrefs.labelMode,
        builder: (_, labelMode, __) => GestureDetector(
          onTap: () => widget.onSeekMs?.call(display.startMs),
          child: Container(
            margin: const EdgeInsets.fromLTRB(14, 2, 14, 6),
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(
              gradient: active != null
                  ? LinearGradient(
                      colors: [
                        pal.orb1.withValues(alpha: 0.16),
                        pal.orb2.withValues(alpha: 0.16),
                      ],
                    )
                  : null,
              color: active == null ? Colors.white.withValues(alpha: 0.05) : null,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: active != null
                    ? pal.accent.withValues(alpha: 0.45)
                    : Colors.white12,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    if (display.chord.isNotEmpty)
                      Container(
                        padding:
                            const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: pal.accent.withValues(alpha: 0.22),
                          borderRadius: BorderRadius.circular(7),
                          border:
                              Border.all(color: pal.accent.withValues(alpha: 0.45)),
                        ),
                        child: Text(
                          '${chordInfo?.symbol ?? display.chord}${degree.isNotEmpty ? ' ($degree)' : ''}',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w900,
                            fontFamily: 'monospace',
                            color: pal.lit,
                          ),
                        ),
                      ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        chordInfo != null
                            ? '${chordInfo.prettyNoteNames.join(' · ')} · ${display.instrument}'
                            : '${display.instrument}${widget.song.musicalKey.isNotEmpty ? ' · ${widget.song.musicalKey}' : ''}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: Color(0xCCFFE0F0),
                        ),
                      ),
                    ),
                    _buildNotationToggle(viewMode, pal),
                  ],
                ),
                if (display.notes.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  if (viewMode == 'staff')
                    MusicalStaffView(
                      noteCue: display,
                      musicalKey: widget.song.musicalKey,
                      progress: progress,
                      isActive: active != null,
                      pal: pal,
                      compact: true,
                      showLabels: labelMode != 'off',
                      labelMode: labelMode,
                      onSeekMs: widget.onSeekMs,
                    )
                  else
                    _PitchContourRow(
                      notes: display.notes,
                      progress: progress,
                      isActive: active != null,
                      pal: pal,
                      labelMode: labelMode,
                      compact: true,
                    ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Full scrolling synced Musical Notes & Multi-Instrument Learning Stage (Android).
class NotesStageFull extends StatefulWidget {
  final SongRecord song;
  final int nowMs;
  final SongPalette pal;
  final bool busySync;
  final bool busyNotes;
  final bool canGenerate;
  final void Function(int startMs)? onSeekMs;
  final VoidCallback? onGenerateNotes;
  final VoidCallback? onRunAiSync;

  const NotesStageFull({
    super.key,
    required this.song,
    required this.nowMs,
    required this.pal,
    this.busySync = false,
    this.busyNotes = false,
    this.canGenerate = false,
    this.onSeekMs,
    this.onGenerateNotes,
    this.onRunAiSync,
  });

  @override
  State<NotesStageFull> createState() => _NotesStageFullState();
}

class _NotesStageFullState extends State<NotesStageFull> {
  final ScrollController _scroll = ScrollController();
  final Map<int, GlobalKey> _itemKeys = {};
  int _lastScrolledIdx = -99;
  String _lastSongId = '';
  DateTime _userScrollUntil = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    NotesViewPrefs.ensureLoaded();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _maybeAutoScroll(int targetIdx) {
    if (targetIdx < 0 || targetIdx == _lastScrolledIdx) return;
    if (DateTime.now().isBefore(_userScrollUntil)) return;
    _lastScrolledIdx = targetIdx;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final key = _itemKeys[targetIdx];
      final ctx = key?.currentContext;
      if (ctx != null) {
        Scrollable.ensureVisible(
          ctx,
          alignment: 0.36,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        );
      }
    });
  }

  String _labelModeChipText(String mode) {
    switch (mode) {
      case 'solfege':
        return 'Do Re';
      case 'both':
        return 'Both';
      case 'off':
        return 'Off';
      default:
        return 'C4';
    }
  }

  @override
  Widget build(BuildContext context) {
    final song = widget.song;
    final pal = widget.pal;
    final notes = song.noteCues;

    if (_lastSongId != song.id) {
      _lastSongId = song.id;
      _lastScrolledIdx = -99;
      _itemKeys.clear();
    }

    if (notes.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.music_note_rounded, size: 48, color: pal.accent),
              const SizedBox(height: 12),
              Text(
                song.isInstrumental
                    ? 'Instrumental Track — Ready for AI Notes'
                    : 'No AI musical notes yet',
                style: const TextStyle(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w800,
                  color: Color(0xEEFFE0F0),
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 6),
              const Text(
                'Gemini AI listens directly to the audio to extract synced melody notes, chords, instruments & key — displayed as mood-adaptive 5-line Staff notation with Piano, Guitar, Ukulele, Bass & Violin guides.',
                style: TextStyle(fontSize: 12.5, color: Color(0x88FFE0F0)),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 18),
              Wrap(
                spacing: 10,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: [
                  if (widget.canGenerate && widget.onGenerateNotes != null)
                    FilledButton.icon(
                      onPressed: (widget.busyNotes || widget.busySync)
                          ? null
                          : widget.onGenerateNotes,
                      icon: widget.busyNotes
                          ? const SizedBox(
                              width: 15,
                              height: 15,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.music_note_rounded, size: 17),
                      label: Text(
                        widget.busyNotes
                            ? 'AI Extracting Notes…'
                            : 'Generate Musical Notes (AI)',
                      ),
                    ),
                  if (widget.canGenerate && widget.onRunAiSync != null)
                    OutlinedButton.icon(
                      onPressed: (widget.busySync || widget.busyNotes)
                          ? null
                          : widget.onRunAiSync,
                      icon: widget.busySync
                          ? const SizedBox(
                              width: 15,
                              height: 15,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.auto_awesome_rounded, size: 17),
                      label: Text(
                        widget.busySync
                            ? 'AI Analyzing…'
                            : 'AI Full Scan (Lyrics + Notes)',
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      );
    }

    final idxInfo = findActiveNoteIndex(notes, widget.nowMs);
    final activeCue = idxInfo.activeIdx >= 0 ? notes[idxInfo.activeIdx] : null;
    final nextCue = idxInfo.nextIdx >= 0 ? notes[idxInfo.nextIdx] : null;
    final spotlightCue = activeCue ?? nextCue ?? notes.first;
    final activeProgress = activeCue != null
        ? computeNoteCueProgress(activeCue, widget.nowMs)
        : 0.0;
    final activeNoteIdx = (activeCue != null && activeCue.notes.isNotEmpty)
        ? (activeProgress * activeCue.notes.length)
            .floor()
            .clamp(0, activeCue.notes.length - 1)
        : -1;

    final targetIdx = idxInfo.activeIdx >= 0
        ? idxInfo.activeIdx
        : (idxInfo.nextIdx > 0 ? idxInfo.nextIdx - 1 : idxInfo.nextIdx);
    _maybeAutoScroll(targetIdx);

    final keyScale = parseKeyScale(song.musicalKey);
    final progression = extractChordProgression(notes);

    return ValueListenableBuilder<String>(
      valueListenable: NotesViewPrefs.mode,
      builder: (_, viewMode, __) => ValueListenableBuilder<String>(
        valueListenable: NotesViewPrefs.instrument,
        builder: (_, instrument, __) => ValueListenableBuilder<String>(
          valueListenable: NotesViewPrefs.labelMode,
          builder: (_, labelMode, __) => Column(
            children: [
              // 1. Key / Scale / BPM / Staff-vs-Bars / Labels Header
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 2, 14, 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (song.isInstrumental)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: const Color(0x3310B981),
                                borderRadius: BorderRadius.circular(99),
                                border: Border.all(color: const Color(0x6610B981)),
                              ),
                              child: const Text(
                                'Instrumental · Notes Only',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  color: Color(0xFF6EE7B7),
                                ),
                              ),
                            ),
                          if (keyScale != null)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: Text(
                                '${keyScale.label} · ${keyScale.prettyNotes.join(' ')}',
                                style: const TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  fontFamily: 'monospace',
                                ),
                              ),
                            )
                          else if (song.musicalKey.isNotEmpty)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: Text(
                                'Key: ${song.musicalKey}',
                                style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700),
                              ),
                            ),
                          if (song.bpm != null)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: Text(
                                '${song.bpm} BPM',
                                style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700),
                              ),
                            ),
                        ],
                      ),
                    ),
                    _buildNotationToggle(viewMode, pal),
                    const SizedBox(width: 4),
                    GestureDetector(
                      onTap: () => NotesViewPrefs.cycleLabelMode(),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: labelMode != 'off'
                              ? pal.accent.withValues(alpha: 0.16)
                              : Colors.white.withValues(alpha: 0.07),
                          borderRadius: BorderRadius.circular(99),
                          border: Border.all(
                            color: labelMode != 'off'
                                ? pal.accent.withValues(alpha: 0.45)
                                : Colors.white12,
                          ),
                        ),
                        child: Text(
                          _labelModeChipText(labelMode),
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: labelMode != 'off' ? pal.lit : Colors.white60,
                          ),
                        ),
                      ),
                    ),
                    if (widget.canGenerate && widget.onGenerateNotes != null)
                      IconButton(
                        tooltip: 'Regenerate AI Musical Notes',
                        onPressed: widget.busyNotes ? null : widget.onGenerateNotes,
                        icon: widget.busyNotes
                            ? const SizedBox(
                                width: 15,
                                height: 15,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : Icon(Icons.refresh_rounded, size: 18, color: pal.lit),
                        visualDensity: VisualDensity.compact,
                      ),
                  ],
                ),
              ),

              // 2. Zero-Repetition Instrument ("Machine") Selector Bar
              SizedBox(
                height: 34,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  itemCount: kInstrumentModes.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 6),
                  itemBuilder: (_, i) {
                    final m = kInstrumentModes[i];
                    final sel = instrument == m.id;
                    return GestureDetector(
                      onTap: () => NotesViewPrefs.setInstrument(m.id),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 140),
                        alignment: Alignment.center,
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
                        decoration: BoxDecoration(
                          color: sel ? pal.accent : Colors.white.withValues(alpha: 0.06),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: sel ? pal.accent : Colors.white.withValues(alpha: 0.12),
                          ),
                        ),
                        child: Text(
                          m.label,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color: sel ? const Color(0xFF120814) : Colors.white70,
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),

              // 3. Chord Progression Quick-Jump Strip
              if (progression.isNotEmpty) ...[
                const SizedBox(height: 5),
                SizedBox(
                  height: 26,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    itemCount: math.min(20, progression.length),
                    separatorBuilder: (_, __) => const SizedBox(width: 5),
                    itemBuilder: (_, pIdx) {
                      final entry = progression[pIdx];
                      final parsed = parseChordSymbol(entry.chord);
                      final deg = getChordScaleDegree(entry.chord, song.musicalKey);
                      final isCur = idxInfo.activeIdx >= 0 &&
                          notes[idxInfo.activeIdx].chord.trim() == entry.chord;
                      return GestureDetector(
                        onTap: () => widget.onSeekMs?.call(entry.startMs),
                        child: Container(
                          alignment: Alignment.center,
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          decoration: BoxDecoration(
                            color: isCur
                                ? pal.accent.withValues(alpha: 0.24)
                                : Colors.white.withValues(alpha: 0.045),
                            borderRadius: BorderRadius.circular(7),
                            border: Border.all(
                              color: isCur ? pal.accent : Colors.white12,
                            ),
                          ),
                          child: Text(
                            '${parsed?.symbol ?? entry.chord}${deg.isNotEmpty ? ' $deg' : ''}',
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              fontFamily: 'monospace',
                              color: isCur ? pal.lit : Colors.white70,
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],

              const SizedBox(height: 6),

              // 4. Pinned Live Instrument & Chord Coach Deck (rendered ONCE — zero repetition!)
              _InstrumentGuideDeck(
                instrument: instrument,
                chord: spotlightCue.chord,
                musicalKey: song.musicalKey,
                phraseNotes: spotlightCue.notes,
                activeNoteIdx: activeCue != null ? activeNoteIdx : -1,
                pal: pal,
              ),

              // 5. Scrolling Synced Musical Note Measures
              Expanded(
                child: NotificationListener<UserScrollNotification>(
                  onNotification: (_) {
                    _userScrollUntil =
                        DateTime.now().add(const Duration(seconds: 4));
                    return false;
                  },
                  child: ListView.builder(
                    controller: _scroll,
                    padding: const EdgeInsets.fromLTRB(14, 6, 14, 120),
                    itemCount: notes.length,
                    itemBuilder: (_, idx) {
                      final nc = notes[idx];
                      final prevSec = idx > 0 ? notes[idx - 1].section : '';
                      final showSec = nc.section.isNotEmpty && nc.section != prevSec;
                      final isActive = idx == idxInfo.activeIdx;
                      final isPast = idxInfo.activeIdx >= 0
                          ? idx < idxInfo.activeIdx
                          : widget.nowMs > nc.endMs;
                      final progress = isActive
                          ? computeNoteCueProgress(nc, widget.nowMs)
                          : (isPast ? 1.0 : 0.0);
                      final key = _itemKeys.putIfAbsent(idx, () => GlobalKey());
                      final ncChord = parseChordSymbol(nc.chord);
                      final ncDeg = getChordScaleDegree(nc.chord, song.musicalKey);

                      return Column(
                        key: key,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (showSec)
                            Padding(
                              padding: const EdgeInsets.only(top: 10, bottom: 6),
                              child: Row(
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 9, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: pal.accent.withValues(alpha: 0.16),
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      nc.section.toUpperCase(),
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w900,
                                        letterSpacing: 0.8,
                                        color: pal.lit,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  const Expanded(
                                    child: Divider(color: Color(0x22FFFFFF)),
                                  ),
                                ],
                              ),
                            ),
                          GestureDetector(
                            onTap: () => widget.onSeekMs?.call(nc.startMs),
                            child: AnimatedOpacity(
                              duration: const Duration(milliseconds: 180),
                              opacity: isActive ? 1.0 : (isPast ? 0.56 : 0.88),
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 180),
                                margin: const EdgeInsets.only(bottom: 10),
                                padding: const EdgeInsets.all(11),
                                decoration: BoxDecoration(
                                  gradient: isActive
                                      ? LinearGradient(
                                          colors: [
                                            pal.orb1.withValues(alpha: 0.2),
                                            pal.orb2.withValues(alpha: 0.2),
                                          ],
                                        )
                                      : null,
                                  color: isActive
                                      ? null
                                      : Colors.white.withValues(alpha: 0.04),
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(
                                    color: isActive
                                        ? pal.accent
                                        : Colors.white.withValues(alpha: 0.09),
                                    width: isActive ? 1.4 : 1.0,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Text(
                                          formatDuration(nc.startMs / 1000.0),
                                          style: const TextStyle(
                                            fontSize: 11,
                                            fontFamily: 'monospace',
                                            color: Color(0x88FFE0F0),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        if (nc.chord.isNotEmpty) ...[
                                          Container(
                                            padding: const EdgeInsets.symmetric(
                                                horizontal: 8, vertical: 2),
                                            decoration: BoxDecoration(
                                              color: pal.accent.withValues(alpha: 0.22),
                                              borderRadius: BorderRadius.circular(7),
                                              border: Border.all(
                                                color: pal.accent.withValues(alpha: 0.45),
                                              ),
                                            ),
                                            child: Text(
                                              '${ncChord?.symbol ?? nc.chord}${ncDeg.isNotEmpty ? ' ($ncDeg)' : ''}',
                                              style: TextStyle(
                                                fontSize: 12.5,
                                                fontWeight: FontWeight.w900,
                                                fontFamily: 'monospace',
                                                color: pal.lit,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                        ],
                                        Expanded(
                                          child: Text(
                                            nc.instrument,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontSize: 11.5,
                                              fontWeight: FontWeight.w700,
                                              color: Color(0xCCFFE0F0),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    if (nc.motif.isNotEmpty) ...[
                                      const SizedBox(height: 3),
                                      Text(
                                        nc.motif,
                                        style: const TextStyle(
                                          fontSize: 11,
                                          fontStyle: FontStyle.italic,
                                          color: Color(0x99FFE0F0),
                                        ),
                                      ),
                                    ],
                                    if (nc.notes.isNotEmpty) ...[
                                      const SizedBox(height: 8),
                                      if (viewMode == 'staff')
                                        MusicalStaffView(
                                          noteCue: nc,
                                          musicalKey: song.musicalKey,
                                          progress: progress,
                                          isActive: isActive,
                                          isPast: isPast,
                                          pal: pal,
                                          showLabels: labelMode != 'off',
                                          labelMode: labelMode,
                                          instrument: instrument,
                                          onSeekMs: widget.onSeekMs,
                                        )
                                      else
                                        _PitchContourRow(
                                          notes: nc.notes,
                                          progress: progress,
                                          isActive: isActive,
                                          pal: pal,
                                          labelMode: labelMode,
                                          instrument: instrument,
                                        ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
