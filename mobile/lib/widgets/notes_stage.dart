import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/song.dart';

const Map<String, int> _pitchClassSemitone = {
  'C': 0,
  'C#': 1,
  'Db': 1,
  'D': 2,
  'D#': 3,
  'Eb': 3,
  'E': 4,
  'F': 5,
  'F#': 6,
  'Gb': 6,
  'G': 7,
  'G#': 8,
  'Ab': 8,
  'A': 9,
  'A#': 10,
  'Bb': 10,
  'B': 11,
};

const Map<String, int> _diatonicLetterIndex = {
  'C': 0,
  'D': 1,
  'E': 2,
  'F': 3,
  'G': 4,
  'A': 5,
  'B': 6,
};

const int _trebleBottomLineDiatonic = 4 * 7 + 2; // E4 = 30
const int _bassBottomLineDiatonic = 2 * 7 + 4; // G2 = 18

const String _prefNotesViewMode = 'ls_notes_view_mode_v1';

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

/// Parses scientific pitch (e.g. "E4", "F#5", "Bb3") into classic sheet-music
/// 5-line staff coordinates:
///  - Treble bottom line = E4 (step 0), middle line = B4 (step 4), top line = F5 (step 8).
///  - Stems go UP on right below middle line (`step < 4`), DOWN on left on/above (`step >= 4`).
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
  return vals[vals.length ~/ 2] < 27; // median below B3 -> Bass clef
}

/// Computes variable-tempo progress (0..1) inside a [NoteCue] at [nowMs],
/// using real acoustic onset `beats` when present so active noteheads step
/// cleanly with tempo accelerations & slowdowns!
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

/// Hardware-accelerated 60fps Sheet Music 5-Line Staff CustomPainter (matching classic engraving!).
class _MusicalStaffPainter extends CustomPainter {
  final List<StaffPitch> pitches;
  final bool bassClef;
  final double progress;
  final bool isActive;
  final bool isPast;
  final bool compact;
  final bool showLabels;
  final Color activeColor;

  final double topPad;

  const _MusicalStaffPainter({
    required this.pitches,
    required this.bassClef,
    required this.progress,
    required this.isActive,
    required this.isPast,
    required this.compact,
    required this.showLabels,
    required this.activeColor,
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

    final staffPaint = Paint()
      ..color = const Color(0xFF26262C)
      ..strokeWidth = 1.25
      ..isAntiAlias = true;

    // 5 crisp horizontal staff lines
    for (final s in const [0, 2, 4, 6, 8]) {
      final y = stepToY(s);
      canvas.drawLine(Offset(8, y), Offset(size.width - 8, y), staffPaint);
    }

    // Left & right barlines
    final barPaint = Paint()
      ..color = const Color(0xFF26262C)
      ..strokeWidth = 1.7;
    canvas.drawLine(Offset(8, stepToY(8)), Offset(8, stepToY(0)), barPaint);
    canvas.drawLine(
      Offset(size.width - 8, stepToY(8)),
      Offset(size.width - 8, stepToY(0)),
      barPaint,
    );

    // Clef glyph
    final clefTp = TextPainter(
      text: TextSpan(
        text: bassClef ? '𝄢' : '𝄞',
        style: TextStyle(
          color: const Color(0xFF18181F),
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

    final leftPad = compact ? 34.0 : 44.0;
    final rightPad = compact ? 14.0 : 20.0;
    final usableW = math.max(60.0, size.width - leftPad - rightPad);
    final stepX = usableW / pitches.length;
    final rx = compact ? 5.0 : 6.8;
    final ry = compact ? 3.5 : 4.8;
    final stemLen = lineGap * 3.45;
    final clampedProg = progress.clamp(0.0, 1.0);

    // Live vertical playhead cursor
    if (isActive) {
      final firstX = leftPad + stepX * 0.5;
      final lastX = leftPad + stepX * (pitches.length - 0.5);
      final px = pitches.length == 1
          ? firstX
          : firstX + clampedProg * (lastX - firstX);
      final phPaint = Paint()
        ..color = activeColor.withValues(alpha: 0.78)
        ..strokeWidth = 2.0;
      canvas.drawLine(Offset(px, topPad - 8), Offset(px, bottomLineY + 10), phPaint);
    }

    // Individual engraved notes
    for (var i = 0; i < pitches.length; i++) {
      final n = pitches[i];
      final cx = leftPad + stepX * (i + 0.5);
      final cy = stepToY(n.step);
      final segStart = i / pitches.length;
      final segEnd = (i + 1) / pitches.length;
      final isCurrent =
          isActive && clampedProg >= segStart && clampedProg < segEnd;
      final isLit = isActive ? clampedProg >= segEnd : isPast;

      final Color ink = isCurrent
          ? activeColor
          : isLit
              ? const Color(0xFF6D2859)
              : const Color(0xFF0C0C10);

      // Ledger lines above/below staff
      for (final ls in n.ledgerSteps) {
        final ly = stepToY(ls);
        canvas.drawLine(
          Offset(cx - rx * 1.65, ly),
          Offset(cx + rx * 1.65, ly),
          staffPaint,
        );
      }

      // Active note glow halo
      if (isCurrent) {
        canvas.save();
        canvas.translate(cx, cy);
        canvas.rotate(-20 * math.pi / 180);
        canvas.drawOval(
          Rect.fromCenter(center: Offset.zero, width: rx * 3.4, height: ry * 3.5),
          Paint()..color = activeColor.withValues(alpha: 0.22),
        );
        canvas.restore();
      }

      // Accidental (♯ / ♭)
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

      // Stem: UP on right edge when below middle line, DOWN on left edge on/above middle line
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

      // Tilted solid elliptical notehead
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

      // Optional pitch label underneath
      if (showLabels) {
        final lblTp = TextPainter(
          text: TextSpan(
            text: n.rawName,
            style: TextStyle(
              color: isCurrent ? activeColor : const Color(0xFF52525B),
              fontSize: compact ? 9.0 : 10.5,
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

  @override
  bool shouldRepaint(covariant _MusicalStaffPainter old) {
    return old.pitches != pitches ||
        old.bassClef != bassClef ||
        (old.progress - progress).abs() > 0.002 ||
        old.isActive != isActive ||
        old.isPast != isPast ||
        old.compact != compact ||
        old.showLabels != showLabels ||
        old.activeColor != activeColor ||
        (old.topPad - topPad).abs() > 0.5;
  }
}

class MusicalStaffView extends StatelessWidget {
  final NoteCue noteCue;
  final double progress;
  final bool isActive;
  final bool isPast;
  final SongPalette pal;
  final bool compact;
  final bool showLabels;
  final void Function(int ms)? onSeekMs;

  const MusicalStaffView({
    super.key,
    required this.noteCue,
    required this.progress,
    required this.isActive,
    this.isPast = false,
    required this.pal,
    this.compact = false,
    this.showLabels = true,
    this.onSeekMs,
  });

  @override
  Widget build(BuildContext context) {
    if (noteCue.notes.isEmpty) return const SizedBox.shrink();
    final bassClef = shouldUseBassClef(noteCue.notes);
    final pitches = [
      for (final n in noteCue.notes) parsePitchForStaff(n, bassClef: bassClef),
    ];
    final lineGap = compact ? 8.5 : 12.0;
    final halfStep = lineGap / 2.0;
    final ry = compact ? 3.5 : 4.8;
    final stemLen = lineGap * 3.45;
    var maxUp = 0.0;
    var maxDown = 0.0;
    for (final n in pitches) {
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
    final topPad = math.max(compact ? 18.0 : 28.0, maxUp + 12.0);
    final labelFoot = showLabels ? (compact ? 16.0 : 20.0) : 8.0;
    final bottomPad = math.max(
      compact ? (showLabels ? 26.0 : 16.0) : (showLabels ? 38.0 : 24.0),
      maxDown + labelFoot + 4.0,
    );
    final height = topPad + lineGap * 4.0 + bottomPad;
    final minW = math.max(compact ? 220.0 : 280.0, 56.0 + pitches.length * (compact ? 38.0 : 50.0));

    return Container(
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFFCFAF6), Color(0xFFF5F1E8)],
        ),
        borderRadius: BorderRadius.circular(compact ? 10 : 12),
        border: Border.all(
          color: isActive ? pal.accent : Colors.white.withValues(alpha: 0.22),
          width: isActive ? 1.6 : 1.0,
        ),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: GestureDetector(
          onTapUp: (details) {
            if (onSeekMs == null) return;
            final leftPad = compact ? 34.0 : 44.0;
            final rightPad = compact ? 14.0 : 20.0;
            final usableW = math.max(60.0, minW - leftPad - rightPad);
            final rel = ((details.localPosition.dx - leftPad) / usableW).clamp(0.0, 0.999);
            final noteIdx = (rel * pitches.length).floor().clamp(0, pitches.length - 1);
            onSeekMs!(getNoteSeekMs(noteCue, noteIdx, pitches.length));
          },
          child: RepaintBoundary(
            child: CustomPaint(
              size: Size(minW, height),
              painter: _MusicalStaffPainter(
                pitches: pitches,
                bassClef: bassClef,
                progress: progress,
                isActive: isActive,
                isPast: isPast,
                compact: compact,
                showLabels: showLabels,
                activeColor: const Color(0xFFDB2777),
                topPad: topPad,
              ),
            ),
          ),
        ),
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

  const _PitchContourRow({
    required this.notes,
    required this.progress,
    required this.isActive,
    required this.pal,
    this.compact = false,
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
                      notes[i],
                      style: TextStyle(
                        fontSize: compact ? 10 : 11.5,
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

/// Shared persisted notation-style notifier (`'staff'` | `'bars'`) so both the
/// Full Notes view and the compact Both-mode strip stay in sync!
class NotesViewPrefs {
  static final ValueNotifier<String> mode = ValueNotifier<String>('staff');
  static bool _loaded = false;

  static Future<void> ensureLoaded() async {
    if (_loaded) return;
    _loaded = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_prefNotesViewMode);
      if (saved == 'staff' || saved == 'bars') {
        mode.value = saved!;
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

/// Compact pinned live chord + Staff/Bars strip shown above lyrics in "Both" mode.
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

    return ValueListenableBuilder<String>(
      valueListenable: NotesViewPrefs.mode,
      builder: (_, viewMode, __) => GestureDetector(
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
                        display.chord,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w900,
                          fontFamily: 'monospace',
                          color: pal.lit,
                        ),
                      ),
                    ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${display.instrument}${widget.song.musicalKey.isNotEmpty ? ' · ${widget.song.musicalKey}' : ''}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 11.5,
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
                    progress: progress,
                    isActive: active != null,
                    pal: pal,
                    compact: true,
                    onSeekMs: widget.onSeekMs,
                  )
                else
                  _PitchContourRow(
                    notes: display.notes,
                    progress: progress,
                    isActive: active != null,
                    pal: pal,
                    compact: true,
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Full scrolling synced Musical Notes Stage (Sheet Music Staff OR Pitch Contour Bars).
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
  bool _showLabels = true;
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
          alignment: 0.42,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        );
      }
    });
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
                'Gemini AI listens directly to the audio to extract synced melody notes, chords, instruments & key — displayed as Sheet Music Staff or Pitch Bars.',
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
    final targetIdx = idxInfo.activeIdx >= 0
        ? idxInfo.activeIdx
        : (idxInfo.nextIdx > 0 ? idxInfo.nextIdx - 1 : idxInfo.nextIdx);
    _maybeAutoScroll(targetIdx);

    return ValueListenableBuilder<String>(
      valueListenable: NotesViewPrefs.mode,
      builder: (_, viewMode, __) => Column(
        children: [
          // Key / BPM / Staff-vs-Bars Toggle / Regenerate Header
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 2, 14, 6),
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
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: const Color(0x3310B981),
                            borderRadius: BorderRadius.circular(99),
                            border: Border.all(color: const Color(0x6610B981)),
                          ),
                          child: const Text(
                            'Instrumental · Notes Only',
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              color: Color(0xFF6EE7B7),
                            ),
                          ),
                        ),
                      if (song.musicalKey.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Text(
                            'Key: ${song.musicalKey}',
                            style: const TextStyle(
                                fontSize: 10.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                      if (song.bpm != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Text(
                            '${song.bpm} BPM',
                            style: const TextStyle(
                                fontSize: 10.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                    ],
                  ),
                ),
                _buildNotationToggle(viewMode, pal),
                if (viewMode == 'staff')
                  IconButton(
                    tooltip: _showLabels ? 'Hide note labels' : 'Show note labels',
                    onPressed: () => setState(() => _showLabels = !_showLabels),
                    icon: Icon(
                      _showLabels ? Icons.label_rounded : Icons.label_off_rounded,
                      size: 18,
                      color: _showLabels ? pal.lit : Colors.white54,
                    ),
                    visualDensity: VisualDensity.compact,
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
                        : Icon(Icons.refresh_rounded, size: 19, color: pal.lit),
                    visualDensity: VisualDensity.compact,
                  ),
              ],
            ),
          ),
          Expanded(
            child: NotificationListener<UserScrollNotification>(
              onNotification: (_) {
                _userScrollUntil =
                    DateTime.now().add(const Duration(seconds: 4));
                return false;
              },
              child: ListView.builder(
                controller: _scroll,
                padding: const EdgeInsets.fromLTRB(14, 16, 14, 120),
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
                          opacity: isActive ? 1.0 : (isPast ? 0.52 : 0.82),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(12),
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
                                  : Colors.white.withValues(alpha: 0.045),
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
                                          color:
                                              pal.accent.withValues(alpha: 0.22),
                                          borderRadius: BorderRadius.circular(7),
                                          border: Border.all(
                                            color: pal.accent
                                                .withValues(alpha: 0.45),
                                          ),
                                        ),
                                        child: Text(
                                          nc.chord,
                                          style: TextStyle(
                                            fontSize: 13,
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
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xCCFFE0F0),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                if (nc.motif.isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text(
                                    nc.motif,
                                    style: const TextStyle(
                                      fontSize: 11.5,
                                      fontStyle: FontStyle.italic,
                                      color: Color(0x99FFE0F0),
                                    ),
                                  ),
                                ],
                                if (nc.notes.isNotEmpty) ...[
                                  const SizedBox(height: 9),
                                  if (viewMode == 'staff')
                                    MusicalStaffView(
                                      noteCue: nc,
                                      progress: progress,
                                      isActive: isActive,
                                      isPast: isPast,
                                      pal: pal,
                                      showLabels: _showLabels,
                                      onSeekMs: widget.onSeekMs,
                                    )
                                  else
                                    _PitchContourRow(
                                      notes: nc.notes,
                                      progress: progress,
                                      isActive: isActive,
                                      pal: pal,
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
    );
  }
}
