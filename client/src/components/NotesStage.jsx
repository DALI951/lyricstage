import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart2, Gauge, Music, Music2, Repeat, Sparkles, Volume2, Wand2 } from 'lucide-react';
import { formatTime } from '../lib/karaoke.js';
import {
  chooseClefForNotes,
  computeNoteCueProgress,
  findActiveNoteIndex,
  getNoteSeekMs,
  parsePitchForStaff,
  pitchToMidi,
} from '../lib/notes.js';
import {
  INSTRUMENT_MODES,
  describeInterval,
  extractChordProgression,
  formatStaffNoteLabel,
  getChordScaleDegree,
  midiToNoteName,
  parseChordSymbol,
  parseKeyScale,
  playMidiPreview,
  prettyNote,
} from '../lib/music-theory.js';
import InstrumentGuide from './InstrumentGuide.jsx';

export { findActiveNoteIndex, pitchToMidi, parsePitchForStaff, chooseClefForNotes };

const NOTES_VIEW_STORAGE_KEY = 'lyricstage_notes_view_mode';
const NOTES_LABEL_MODE_KEY = 'lyricstage_staff_label_mode';
const NOTES_INSTRUMENT_KEY = 'lyricstage_notes_instrument';

const LABEL_MODES = [
  { id: 'pitch', label: 'C4', title: 'Show pitch names (C4, D♯4)' },
  { id: 'solfege', label: 'Do Re', title: 'Show Solfège (Do, Re, Mi)' },
  { id: 'both', label: 'Both', title: 'Show both pitch names & Solfège' },
  { id: 'off', label: 'Off', title: 'Hide note text labels' },
];

function readSavedNotesView() {
  try {
    const v = localStorage.getItem(NOTES_VIEW_STORAGE_KEY);
    return v === 'bars' || v === 'staff' ? v : 'staff';
  } catch {
    return 'staff';
  }
}

function readSavedLabelMode() {
  try {
    const v = localStorage.getItem(NOTES_LABEL_MODE_KEY);
    if (v === 'pitch' || v === 'solfege' || v === 'both' || v === 'off') return v;
    return 'pitch';
  } catch {
    return 'pitch';
  }
}

function readSavedInstrument() {
  try {
    const v = localStorage.getItem(NOTES_INSTRUMENT_KEY);
    if (INSTRUMENT_MODES.some((m) => m.id === v)) return v;
    return 'universal';
  } catch {
    return 'universal';
  }
}

function foldNotesForInstrument(notes = [], instrument = 'universal') {
  if (!Array.isArray(notes)) return [];
  if (instrument === 'bass') {
    return notes.map((n) => {
      let m = pitchToMidi(n);
      while (m > 55) m -= 12;
      while (m < 28) m += 12;
      return midiToNoteName(m, String(n).includes('b') || String(n).includes('♭'));
    });
  }
  return notes;
}

function PitchContourPills({
  notes = [],
  progress = 0,
  isActive = false,
  compact = false,
  labelMode = 'pitch',
  instrument = 'universal',
  isPlaying = false,
  noteCue = null,
  noteCadence = null,
  onSeekNoteMs = null,
}) {
  const items = useMemo(() => {
    if (!Array.isArray(notes) || notes.length === 0) return [];
    const midis = notes.map(pitchToMidi);
    const minM = Math.min(...midis);
    const maxM = Math.max(...midis);
    const span = Math.max(4, maxM - minM);
    return notes.map((n, i) => ({
      raw: n,
      midi: midis[i],
      label: formatStaffNoteLabel(n, { labelMode: labelMode === 'off' ? 'pitch' : labelMode, instrument }) || prettyNote(n),
      heightPct: Math.round(28 + ((midis[i] - minM) / span) * 72),
    }));
  }, [notes, labelMode, instrument]);

  if (items.length === 0) return null;

  return (
    <div className={`notes-contour-row ${compact ? 'is-compact' : ''}`}>
      {items.map((item, idx) => {
        const segStart = idx / items.length;
        const segEnd = (idx + 1) / items.length;
        const state = !isActive
          ? 'idle'
          : progress >= segEnd
            ? 'lit'
            : progress >= segStart
              ? 'current'
              : 'dim';
        return (
          <div
            key={`${item.raw}-${idx}`}
            className={`note-pill-col state-${state}`}
            onClick={(e) => {
              e.stopPropagation();
              if (!isPlaying) playMidiPreview([item.midi], { durationSec: 0.65 });
              if (onSeekNoteMs && noteCue) {
                onSeekNoteMs(getNoteSeekMs(noteCue, idx, items.length, noteCadence));
              }
            }}
          >
            <div className="note-pitch-bar-wrap" aria-hidden="true">
              <div className="note-pitch-bar" style={{ height: `${item.heightPct}%` }} />
            </div>
            <span className="note-pitch-label">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Mood-Adaptive Dark-Glass 5-Line Musical Staff Renderer (crisp vector SVG engraving):
 *  - Inherits the whole LyricStage dark glass mood palette (zero white paper!)
 *  - Authentic 5 horizontal staff lines with Treble or Bass clef + ledger lines
 *  - Stacked translucent CHORD voicing right on beat 1 of the staff + chord symbol & Roman numeral above
 *  - Tilted solid elliptical melody noteheads with proper UP/DOWN stem geometry & accidentals
 *  - Instrument-aware labels underneath (pitch / Solfège / Guitar frets / Uke frets / Bass frets / Violin fingers)
 *  - Live 60fps mood-accent playhead cursor + active note glow halo + click-any-note to seek/preview!
 */
export function MusicalStaffSvg({
  noteCue,
  notes = [],
  chord = '',
  musicalKey = '',
  progress = 0,
  isActive = false,
  isPast = false,
  isPlaying = false,
  compact = false,
  showLabels = true,
  labelMode = 'pitch',
  instrument = 'universal',
  noteCadence = null,
  onSeekNoteMs = null,
}) {
  const effectiveNotes = useMemo(
    () => foldNotesForInstrument(notes, instrument),
    [notes, instrument]
  );

  const clef = useMemo(() => {
    if (instrument === 'bass') return 'bass';
    if (instrument === 'guitar' || instrument === 'ukulele' || instrument === 'violin') return 'treble';
    return chooseClefForNotes(effectiveNotes);
  }, [effectiveNotes, instrument]);

  const parsedNotes = useMemo(
    () => effectiveNotes.map((n) => parsePitchForStaff(n, clef)),
    [effectiveNotes, clef]
  );

  const chordInfo = useMemo(() => parseChordSymbol(chord), [chord]);
  const scaleDegree = useMemo(() => getChordScaleDegree(chord, musicalKey), [chord, musicalKey]);

  // Parse the chord's stacked noteheads for the staff (folded to bass register when in bass clef!)
  const chordStackNotes = useMemo(() => {
    if (!chordInfo || compact) return [];
    const baseStaff = chordInfo.staffNotes.slice(0, 3);
    const folded = clef === 'bass'
      ? baseStaff.map((n) => {
          let m = pitchToMidi(n);
          while (m > 52) m -= 12;
          while (m < 36) m += 12;
          return midiToNoteName(m, chordInfo.root.includes('b'));
        })
      : baseStaff;
    return folded.map((n) => parsePitchForStaff(n, clef));
  }, [chordInfo, clef, compact]);

  if (parsedNotes.length === 0) return null;

  const effLabelMode = showLabels ? labelMode : 'off';
  const showBottomLabels =
    effLabelMode !== 'off' ||
    (!compact && (instrument === 'guitar' || instrument === 'ukulele' || instrument === 'bass' || instrument === 'violin'));

  const lineGap = compact ? 9.5 : 13.5;
  const halfStep = lineGap / 2;
  const rx = compact ? 5.6 : 7.6;
  const ry = compact ? 4.0 : 5.4;
  const stemHeight = lineGap * 3.45;
  const stemStroke = compact ? 1.65 : 2.15;

  // Dynamic headroom & footroom across both melody notes AND embedded chord stack
  let maxUpExtent = 0;
  let maxDownExtent = 0;
  for (const n of [...parsedNotes, ...chordStackNotes]) {
    const aboveTop = Math.max(0, (n.step - 8) * halfStep + ry + 3);
    const stemAboveTop = n.stemDirection === 'up'
      ? Math.max(0, (n.step - 8) * halfStep + stemHeight + 4)
      : 0;
    maxUpExtent = Math.max(maxUpExtent, aboveTop, stemAboveTop);

    const belowBot = Math.max(0, (0 - n.step) * halfStep + ry + 4);
    const stemBelowBot = n.stemDirection === 'down'
      ? Math.max(0, (0 - n.step) * halfStep + stemHeight + 4)
      : 0;
    maxDownExtent = Math.max(maxDownExtent, belowBot, stemBelowBot);
  }

  const chordHeadroom = chordInfo && !compact ? 22 : 6;
  const labelFootroom = showBottomLabels ? (compact ? 17 : 24) : 8;
  const topPad = Math.max(compact ? 22 : 36, Math.ceil(chordHeadroom + maxUpExtent + 8));
  const bottomPad = Math.max(
    compact ? (showBottomLabels ? 28 : 18) : (showBottomLabels ? 44 : 26),
    Math.ceil(maxDownExtent + labelFootroom + 6)
  );
  const staffHeight = lineGap * 4;
  const svgHeight = topPad + staffHeight + bottomPad;

  const bottomLineY = topPad + staffHeight;
  const stepToY = (step) => bottomLineY - step * halfStep;

  const hasChordStack = chordStackNotes.length > 0;
  const leftClefPad = compact ? 34 : 48;
  const chordColW = hasChordStack ? 44 : 0;
  const melodyStartX = leftClefPad + chordColW;
  const rightPad = compact ? 18 : 26;
  const noteSlotW = compact ? 44 : effLabelMode === 'both' ? 76 : 62;
  const minWidth = compact ? 260 : 400;
  const contentW = Math.max(minWidth - melodyStartX - rightPad, parsedNotes.length * noteSlotW);
  const svgWidth = melodyStartX + contentW + rightPad;
  const stepX = contentW / parsedNotes.length;

  const firstNoteX = melodyStartX + stepX * 0.5;
  const lastNoteX = melodyStartX + stepX * (parsedNotes.length - 0.5);
  const clampedProg = Math.min(1, Math.max(0, progress));
  const playheadX =
    parsedNotes.length === 1
      ? firstNoteX
      : firstNoteX + clampedProg * (lastNoteX - firstNoteX);

  const chordX = leftClefPad + 20;

  return (
    <div className={`staff-sheet-wrap ${compact ? 'is-compact' : ''} ${isActive ? 'is-live' : ''}`}>
      <svg
        className="staff-svg"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width="100%"
        height={svgHeight}
        preserveAspectRatio="xMinYMid meet"
        role="img"
        aria-label={`Musical staff notation: ${parsedNotes.map((n) => n.rawName).join(', ')}`}
      >
        {/* Lead-sheet chord symbol + Roman numeral degree + chord tones above staff */}
        {chordInfo && !compact && (
          <g
            className="staff-chord-header-group"
            onClick={(e) => {
              e.stopPropagation();
              playMidiPreview(chordInfo.previewMidiNotes, { durationSec: 1.0, strumMs: 34 });
            }}
            style={{ cursor: 'pointer' }}
          >
            <text x={leftClefPad + 2} y={18} className="staff-chord-text">
              {chordInfo.symbol}
              {scaleDegree ? `  (${scaleDegree})` : ''}
            </text>
            <text x={leftClefPad + 2 + (chordInfo.symbol.length + (scaleDegree ? scaleDegree.length + 4 : 0)) * 8.2 + 10} y={18} className="staff-chord-tones-inline">
              {chordInfo.prettyNoteNames.join(' · ')}
            </text>
          </g>
        )}

        {/* 5 Crisp Luminous Horizontal Staff Lines floating openly across the stage */}
        {[0, 2, 4, 6, 8].map((lineStep) => {
          const y = stepToY(lineStep);
          return (
            <line
              key={lineStep}
              x1={4}
              y1={y}
              x2={svgWidth - 4}
              y2={y}
              className="staff-line"
            />
          );
        })}

        {/* Treble or Bass Clef */}
        <text
          x={compact ? 14 : 16}
          y={clef === 'bass' ? stepToY(2.2) : stepToY(1.1)}
          fontSize={compact ? 34 : 48}
          className="staff-clef"
          aria-hidden="true"
        >
          {clef === 'bass' ? '𝄢' : '𝄞'}
        </text>

        {/* Embedded Stacked Chord Voicing on Beat 1 (shows exact chord harmony right on the staff!) */}
        {hasChordStack && (
          <g
            className={`staff-chord-stack ${isActive ? 'is-live' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              playMidiPreview(chordInfo.previewMidiNotes, { durationSec: 1.0, strumMs: 34 });
            }}
            style={{ cursor: 'pointer' }}
          >
            {/* Subtle dashed divider separating chord stack from melody notes */}
            <line
              x1={melodyStartX - 4}
              y1={stepToY(8) - 4}
              x2={melodyStartX - 4}
              y2={stepToY(0) + 4}
              className="staff-chord-divider"
            />
            {chordStackNotes.map((cn, cIdx) => {
              const cy = stepToY(cn.step);
              return (
                <g key={`ch-${cn.rawName}-${cIdx}`}>
                  {cn.ledgerSteps.map((ls) => (
                    <line
                      key={ls}
                      x1={chordX - rx * 1.4}
                      y1={stepToY(ls)}
                      x2={chordX + rx * 1.4}
                      y2={stepToY(ls)}
                      className="staff-chord-ledger"
                    />
                  ))}
                  <ellipse
                    cx={chordX}
                    cy={cy}
                    rx={rx * 0.88}
                    ry={ry * 0.86}
                    transform={`rotate(-20 ${chordX} ${cy})`}
                    className="staff-chord-notehead"
                  />
                </g>
              );
            })}
            {showBottomLabels && (
              <text x={chordX} y={svgHeight - 8} textAnchor="middle" className="staff-chord-foot">
                Chord
              </text>
            )}
          </g>
        )}

        {/* Live 60fps Vertical Playhead Beam */}
        {isActive && (
          <line
            x1={playheadX}
            y1={topPad - 10}
            x2={playheadX}
            y2={bottomLineY + 12}
            className="staff-playhead"
          />
        )}

        {/* Individual Engraved Melody Notes */}
        {parsedNotes.map((n, idx) => {
          const cx = melodyStartX + stepX * (idx + 0.5);
          const cy = stepToY(n.step);
          const segStart = idx / parsedNotes.length;
          const segEnd = (idx + 1) / parsedNotes.length;
          const state = isActive
            ? clampedProg >= segEnd
              ? 'lit'
              : clampedProg >= segStart
                ? 'current'
                : 'upcoming'
            : isPast
              ? 'lit'
              : 'upcoming';

          const stemUp = n.stemDirection === 'up';
          const stemX = stemUp ? cx + rx * 0.86 : cx - rx * 0.86;
          const stemY1 = stemUp ? cy - ry * 0.25 : cy + ry * 0.25;
          const stemY2 = stemUp ? cy - stemHeight : cy + stemHeight;

          const noteLabel = showBottomLabels
            ? formatStaffNoteLabel(n.rawName, {
                labelMode: effLabelMode,
                instrument: compact ? 'universal' : instrument,
              })
            : '';

          const intervalTag =
            !compact && isActive && idx > 0
              ? describeInterval(parsedNotes[idx - 1].midi, n.midi)
              : '';

          return (
            <g
              key={`${n.rawName}-${idx}`}
              className={`staff-note-group state-${state}`}
              onClick={(e) => {
                e.stopPropagation();
                if (!isPlaying) playMidiPreview([n.midi], { durationSec: 0.65 });
                if (onSeekNoteMs && noteCue) {
                  onSeekNoteMs(getNoteSeekMs(noteCue, idx, parsedNotes.length, noteCadence));
                }
              }}
              style={{ cursor: onSeekNoteMs ? 'pointer' : 'default' }}
            >
              {/* Ledger lines above or below the 5-line staff */}
              {n.ledgerSteps.map((ls) => (
                <line
                  key={ls}
                  x1={cx - rx * 1.65}
                  y1={stepToY(ls)}
                  x2={cx + rx * 1.65}
                  y2={stepToY(ls)}
                  className="staff-ledger-line"
                />
              ))}

              {/* Luminous radial halo behind the currently sounding notehead */}
              {state === 'current' && (
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx * 1.9}
                  ry={ry * 2.0}
                  transform={`rotate(-20 ${cx} ${cy})`}
                  className="staff-note-halo"
                />
              )}

              {/* Accidental (♯ or ♭) cleanly left of the notehead */}
              {n.accidental && (
                <text
                  x={cx - rx * 2.15}
                  y={cy + (compact ? 4 : 5.5)}
                  fontSize={compact ? 12 : 16}
                  className="staff-accidental"
                >
                  {n.accidental === '#' ? '♯' : '♭'}
                </text>
              )}

              {/* Stem (UP on right below middle line, DOWN on left on/above middle line) */}
              <line
                x1={stemX}
                y1={stemY1}
                x2={stemX}
                y2={stemY2}
                strokeWidth={stemStroke}
                strokeLinecap="round"
                className="staff-stem"
              />

              {/* Classic Tilted Solid Elliptical Notehead */}
              <ellipse
                cx={cx}
                cy={cy}
                rx={rx}
                ry={ry}
                transform={`rotate(-20 ${cx} ${cy})`}
                className="staff-notehead"
              />

              {/* Subtle interval hint on active phrase leaps (e.g. ↑3rd, ↓5th) */}
              {intervalTag && intervalTag !== '→' && (
                <text
                  x={cx - stepX * 0.48}
                  y={topPad - 4}
                  textAnchor="middle"
                  className="staff-interval-hint"
                >
                  {intervalTag}
                </text>
              )}

              {/* Note / Solfège / Instrument Position Label Underneath */}
              {noteLabel && (
                <text
                  x={cx}
                  y={svgHeight - (compact ? 5 : 8)}
                  textAnchor="middle"
                  className="staff-note-label"
                >
                  {noteLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Live Synced Musical Notes & Multi-Instrument Learning Stage:
 *  - Follows the full mood-adaptive dark glass design of LyricStage (zero white paper!)
 *  - Shows classical 5-line sheet music engraving WITH embedded stacked chord voicings,
 *    chord symbols, Roman numeral scale degrees, key scale notes, Solfège, intervals,
 *    beat pulse, 0.75× Slow Practice, per-phrase Loop, and click-to-hear audio previews!
 *  - Lets learners pick from 6 genuinely distinct instrument systems with ZERO repetition:
 *      Sheet & Chords · Piano / Keys · Guitar · Ukulele · Bass · Violin / Strings
 */
export default function NotesStage({
  song,
  nowMs = 0,
  isPlaying = false,
  hasAudio = false,
  noteCadenceMap = null,
  busyAction = null,
  lowEndMode = false,
  playbackRate = 1,
  onPlaybackRateChange = null,
  onLoopSection = null,
  variant = 'full', // 'full' | 'strip'
  onSeekMs,
  onGenerateNotes,
  onRunAiSync,
}) {
  const listRef = useRef(null);
  const rowRefs = useRef(new Map());
  const userScrollLockUntil = useRef(0);
  const lastScrolledIdx = useRef(-99);

  const [notesViewMode, setNotesViewMode] = useState(readSavedNotesView);
  const [labelMode, setLabelMode] = useState(readSavedLabelMode);
  const [instrument, setInstrument] = useState(readSavedInstrument);

  const changeNotesView = (next) => {
    setNotesViewMode(next);
    try {
      localStorage.setItem(NOTES_VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const cycleLabelMode = () => {
    const idx = LABEL_MODES.findIndex((m) => m.id === labelMode);
    const next = LABEL_MODES[(idx + 1) % LABEL_MODES.length].id;
    setLabelMode(next);
    try {
      localStorage.setItem(NOTES_LABEL_MODE_KEY, next);
    } catch {
      // ignore
    }
  };

  const changeInstrument = (nextId) => {
    setInstrument(nextId);
    try {
      localStorage.setItem(NOTES_INSTRUMENT_KEY, nextId);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onExternalDisplay = (ev) => {
      const detail = ev?.detail || {};
      if (detail.notesView === 'staff' || detail.notesView === 'bars') {
        changeNotesView(detail.notesView);
      }
      if (typeof detail.instrument === 'string' && detail.instrument) {
        const mapped = detail.instrument === 'sheet' ? 'universal' : detail.instrument;
        if (INSTRUMENT_MODES.some((m) => m.id === mapped)) {
          changeInstrument(mapped);
        }
      }
    };
    window.addEventListener('lyricstage:notes-display', onExternalDisplay);
    return () => window.removeEventListener('lyricstage:notes-display', onExternalDisplay);
  }, []);

  const noteCues = Array.isArray(song?.noteCues) ? song.noteCues : [];
  const { activeIdx, nextIdx } = useMemo(
    () => findActiveNoteIndex(noteCues, nowMs),
    [noteCues, nowMs]
  );

  const activeCue = activeIdx >= 0 ? noteCues[activeIdx] : null;
  const nextCue = nextIdx >= 0 ? noteCues[nextIdx] : null;
  const spotlightCue = activeCue || nextCue || noteCues[0] || null;

  const activeCadence = activeCue
    ? noteCadenceMap?.get(activeCue.id ?? activeIdx) || null
    : null;

  const activeProgress = useMemo(
    () => computeNoteCueProgress(activeCue, nowMs, activeCadence),
    [activeCue, nowMs, activeCadence]
  );

  const activeNoteIdxInPhrase = useMemo(() => {
    if (!activeCue || !Array.isArray(activeCue.notes) || activeCue.notes.length === 0) return -1;
    return Math.min(
      activeCue.notes.length - 1,
      Math.max(0, Math.floor(activeProgress * activeCue.notes.length))
    );
  }, [activeCue, activeProgress]);

  const activeSoundingSemi = useMemo(() => {
    if (!activeCue || activeNoteIdxInPhrase < 0) return -1;
    const n = activeCue.notes?.[activeNoteIdxInPhrase];
    return n ? ((pitchToMidi(n) % 12) + 12) % 12 : -1;
  }, [activeCue, activeNoteIdxInPhrase]);

  const keyScale = useMemo(() => parseKeyScale(song?.musicalKey || ''), [song?.musicalKey]);
  const chordProgression = useMemo(() => extractChordProgression(noteCues), [noteCues]);

  // Live 4-beat pulse dot driven by song BPM
  const beatIndex = useMemo(() => {
    const bpm = Number(song?.bpm) || 100;
    if (!isPlaying || bpm <= 0) return -1;
    const beatDurMs = 60000 / bpm;
    return Math.floor(Math.max(0, nowMs) / beatDurMs) % 4;
  }, [song?.bpm, nowMs, isPlaying]);

  const targetIdx = activeIdx >= 0 ? activeIdx : nextIdx >= 0 && nextIdx > 0 ? nextIdx - 1 : nextIdx;

  useEffect(() => {
    if (variant !== 'full' || targetIdx < 0) return;
    if (targetIdx === lastScrolledIdx.current) return;
    if (performance.now() < userScrollLockUntil.current) return;
    const container = listRef.current;
    const el = rowRefs.current.get(targetIdx);
    if (!container || !el) return;
    lastScrolledIdx.current = targetIdx;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const desiredTop =
      elRect.top - containerRect.top + container.scrollTop - container.clientHeight * 0.34 + el.clientHeight * 0.5;
    container.scrollTo({
      top: Math.max(0, desiredTop),
      behavior: lowEndMode ? 'auto' : 'smooth',
    });
  }, [targetIdx, variant, lowEndMode]);

  useEffect(() => {
    lastScrolledIdx.current = -99;
    userScrollLockUntil.current = 0;
    if (listRef.current) listRef.current.scrollTo({ top: 0, behavior: 'auto' });
  }, [song?.id, variant]);

  const canGenerate = Boolean(hasAudio || (song?.source === 'youtube' && song?.youtubeId));
  const currentLabelMeta = LABEL_MODES.find((m) => m.id === labelMode) || LABEL_MODES[0];
  const currentInstMeta = INSTRUMENT_MODES.find((m) => m.id === instrument) || INSTRUMENT_MODES[0];
  const isSlowPractice = Math.abs((playbackRate || 1) - 0.75) < 0.04;

  const viewToggle = (
    <div className="notes-view-toggle" role="tablist" aria-label="Note notation style">
      <button
        type="button"
        role="tab"
        aria-selected={notesViewMode === 'staff'}
        className={`notes-view-pill ${notesViewMode === 'staff' ? 'is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          changeNotesView('staff');
        }}
        title="5-Line Musical Staff Notation"
      >
        <Music size={11} />
        <span>Staff</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={notesViewMode === 'bars'}
        className={`notes-view-pill ${notesViewMode === 'bars' ? 'is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          changeNotesView('bars');
        }}
        title="Pitch Contour Bars"
      >
        <BarChart2 size={11} />
        <span>Bars</span>
      </button>
    </div>
  );

  // Compact live pinned strip for "Both" mode
  if (variant === 'strip') {
    if (noteCues.length === 0) {
      return (
        <div className="notes-live-strip is-empty">
          <div className="notes-strip-empty-info">
            <Music2 size={14} />
            <span>No AI musical notes generated yet for this track.</span>
          </div>
          {canGenerate && onGenerateNotes && (
            <button
              type="button"
              className="btn-accent btn-xs"
              disabled={Boolean(busyAction)}
              onClick={onGenerateNotes}
            >
              <Sparkles size={12} />
              {busyAction === 'notes' ? 'Listening & mapping notes…' : 'Generate Notes (AI)'}
            </button>
          )}
        </div>
      );
    }

    const displayCue = activeCue || nextCue || noteCues[0];
    const displayIdx = activeCue ? activeIdx : nextCue ? nextIdx : 0;
    const displayCadence = noteCadenceMap?.get(displayCue?.id ?? displayIdx) || null;
    const isNowActive = Boolean(activeCue);
    const stripChord = parseChordSymbol(displayCue?.chord || '');
    const stripDegree = getChordScaleDegree(displayCue?.chord || '', song?.musicalKey || '');

    return (
      <div
        className={`notes-live-strip ${isNowActive ? 'is-live' : ''} view-${notesViewMode}`}
        onClick={() => displayCue && onSeekMs?.(displayCue.startMs)}
        title="Live AI musical notes & chords (click any note to jump)"
      >
        <div className="notes-strip-meta">
          <div className="notes-chord-badge">
            {stripChord?.symbol || displayCue?.chord || (song?.musicalKey ? song.musicalKey : '♪')}
            {stripDegree ? <span className="notes-degree-mini">{stripDegree}</span> : null}
          </div>
          <div className="notes-strip-sub">
            {stripChord && (
              <span className="notes-strip-tones">{stripChord.prettyNoteNames.join(' · ')}</span>
            )}
            <span className="notes-inst-tag">{displayCue?.instrument || 'Melody'}</span>
            {song?.musicalKey && <span className="notes-key-pill">{song.musicalKey}</span>}
          </div>
          {viewToggle}
          {nextCue && nextCue !== displayCue && (
            <div className="notes-strip-next">
              <span>Next:</span>
              <strong>{nextCue.chord || nextCue.notes?.[0] || '♪'}</strong>
            </div>
          )}
        </div>
        {notesViewMode === 'staff' ? (
          <MusicalStaffSvg
            noteCue={displayCue}
            notes={displayCue?.notes || []}
            chord={displayCue?.chord || ''}
            musicalKey={song?.musicalKey || ''}
            progress={isNowActive ? activeProgress : 0}
            isActive={isNowActive}
            isPlaying={isPlaying}
            compact
            showLabels={labelMode !== 'off'}
            labelMode={labelMode}
            instrument={instrument}
            noteCadence={displayCadence}
            onSeekNoteMs={onSeekMs}
          />
        ) : (
          <PitchContourPills
            notes={displayCue?.notes || []}
            progress={isNowActive ? activeProgress : 0}
            isActive={isNowActive}
            isPlaying={isPlaying}
            labelMode={labelMode}
            instrument={instrument}
            noteCue={displayCue}
            noteCadence={displayCadence}
            onSeekNoteMs={onSeekMs}
            compact
          />
        )}
      </div>
    );
  }

  // Empty state
  if (noteCues.length === 0) {
    return (
      <div className="lyrics-empty-state">
        <div className="empty-orb">♫</div>
        <h3>{song?.isInstrumental ? 'Instrumental Track — Ready for AI Notes' : 'No musical notes generated yet'}</h3>
        <p>
          Gemini AI listens directly to the audio and extracts synchronized melody notes, chords,
          musical key, and tempo — complete with mood-adaptive 5-line staff notation and interactive
          Piano, Guitar, Ukulele, Bass &amp; Violin guides.
        </p>
        <div className="empty-actions">
          {canGenerate && onGenerateNotes && (
            <button
              type="button"
              className="btn-accent"
              onClick={onGenerateNotes}
              disabled={Boolean(busyAction)}
            >
              <Music size={15} />
              {busyAction === 'notes' ? 'Listening & extracting notes…' : 'Generate Musical Notes (AI)'}
            </button>
          )}
          {canGenerate && onRunAiSync && (
            <button
              type="button"
              className="btn-ghost"
              onClick={onRunAiSync}
              disabled={Boolean(busyAction)}
            >
              <Wand2 size={15} />
              {busyAction === 'sync' ? 'Analyzing audio…' : 'AI Full Audio Scan (Lyrics + Notes)'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="notes-full-wrap">
      {/* 1. Compact Music Theory Header (Key + Scale Notes + BPM Beat Pulse + Practice Controls) */}
      <div className="notes-header-bar">
        <div className="notes-header-pills">
          {song?.isInstrumental && (
            <span className="meta-pill meta-pill-good">Instrumental · Notes Only</span>
          )}
          {keyScale ? (
            <span className="notes-scale-chip" title="Notes that belong in this song's scale">
              <strong>{keyScale.label}</strong>
              <span className="notes-scale-dots">
                {keyScale.notes.map((sn, sIdx) => {
                  const snSemi = ((pitchToMidi(`${sn}4`) % 12) + 12) % 12;
                  const lit = activeSoundingSemi === snSemi;
                  return (
                    <span key={`${sn}-${sIdx}`} className={`scale-note-pill ${lit ? 'is-sounding' : ''}`}>
                      {prettyNote(sn)}
                    </span>
                  );
                })}
              </span>
            </span>
          ) : song?.musicalKey ? (
            <span className="meta-pill meta-pill-neutral">Key: {song.musicalKey}</span>
          ) : null}

          {song?.bpm && (
            <span className="notes-bpm-pulse-pill" title="Song tempo & live 4-beat pulse">
              <span>{song.bpm} BPM</span>
              <span className="beat-dots" aria-hidden="true">
                {[0, 1, 2, 3].map((b) => (
                  <span
                    key={b}
                    className={`beat-dot ${b === 0 ? 'is-downbeat' : ''} ${beatIndex === b ? 'is-lit' : ''}`}
                  />
                ))}
              </span>
            </span>
          )}
        </div>

        <div className="notes-header-controls">
          {onPlaybackRateChange && (
            <button
              type="button"
              className={`btn-ghost btn-xs ${isSlowPractice ? 'is-active-chip' : ''}`}
              onClick={() => onPlaybackRateChange(isSlowPractice ? 1 : 0.75)}
              title="Toggle 0.75× slow practice speed for learning notes"
            >
              <Gauge size={12} />
              <span>{isSlowPractice ? '0.75× Practice' : 'Slow 0.75×'}</span>
            </button>
          )}
          {viewToggle}
          <button
            type="button"
            className={`btn-ghost btn-xs ${labelMode !== 'off' ? 'is-active-chip' : ''}`}
            onClick={cycleLabelMode}
            title={`Note labels: ${currentLabelMeta.title} (click to switch)`}
          >
            <span>Labels: {currentLabelMeta.label}</span>
          </button>
          {canGenerate && onGenerateNotes && (
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={Boolean(busyAction)}
              onClick={onGenerateNotes}
              title="Re-analyze audio with AI to refresh musical notes"
            >
              <Sparkles size={12} />
              {busyAction === 'notes' ? 'Generating…' : 'Regenerate'}
            </button>
          )}
        </div>
      </div>

      {/* 2. Zero-Repetition Instrument ("Machine") Selector */}
      <div className="notes-instrument-bar" role="tablist" aria-label="Choose your instrument">
        <div className="notes-inst-pills">
          {INSTRUMENT_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={instrument === m.id}
              className={`notes-inst-pill ${instrument === m.id ? 'is-active' : ''}`}
              onClick={() => changeInstrument(m.id)}
              title={m.covers}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className="notes-inst-covers">{currentInstMeta.covers}</span>
      </div>

      {/* 3. Interactive Chord Progression Flow Strip (click any chord to jump there!) */}
      {chordProgression.length > 0 && (
        <div className="notes-progression-bar" aria-label="Song chord progression">
          <span className="notes-prog-label">Chords</span>
          <div className="notes-prog-chips">
            {chordProgression.slice(0, 24).map((item, pIdx) => {
              const parsed = parseChordSymbol(item.chord);
              const deg = getChordScaleDegree(item.chord, song?.musicalKey || '');
              const isCurrent =
                activeIdx >= 0 &&
                activeIdx >= item.cueIndex &&
                activeIdx < (chordProgression[pIdx + 1]?.cueIndex ?? noteCues.length);
              return (
                <button
                  key={`${item.chord}-${item.cueIndex}`}
                  type="button"
                  className={`notes-prog-chip ${isCurrent ? 'is-current' : ''}`}
                  onClick={() => onSeekMs?.(item.startMs)}
                  title={`Jump to ${parsed?.symbol || item.chord}${deg ? ` (${deg})` : ''}`}
                >
                  <span>{parsed?.symbol || item.chord}</span>
                  {deg && <small>{deg}</small>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Pinned Live Instrument & Chord Learning Deck (rendered ONCE — zero repetition!) */}
      {spotlightCue && (
        <InstrumentGuide
          instrument={instrument}
          chord={spotlightCue.chord || ''}
          musicalKey={song?.musicalKey || ''}
          phraseNotes={spotlightCue.notes || []}
          activeNoteIdx={activeCue ? activeNoteIdxInPhrase : -1}
        />
      )}

      {/* 5. Scrolling Synced Musical Note Measures (Mood-Adaptive Dark Staff OR Pitch Bars) */}
      <div
        ref={listRef}
        className="lyrics-scroll notes-scroll"
        onWheel={() => {
          userScrollLockUntil.current = performance.now() + 4200;
        }}
        onTouchStart={() => {
          userScrollLockUntil.current = performance.now() + 4200;
        }}
      >
        <div className="lyrics-inner notes-inner">
          <div className="lyrics-spacer-top notes-spacer-compact" />
          {noteCues.map((nc, idx) => {
            const prevSec = idx > 0 ? noteCues[idx - 1].section : '';
            const showSection = nc.section && nc.section !== prevSec;
            const isActive = idx === activeIdx;
            const isPast = activeIdx >= 0 ? idx < activeIdx : nowMs > (nc.endMs || 0);
            const status = isActive ? 'active' : isPast ? 'past' : 'upcoming';
            const dist =
              activeIdx >= 0
                ? Math.abs(idx - activeIdx)
                : nextIdx >= 0
                  ? Math.abs(idx - nextIdx)
                  : idx;
            const depthClass =
              isActive ? 'depth-0' : dist <= 1 ? 'depth-1' : dist === 2 ? 'depth-2' : 'depth-3';
            const ncCadence = noteCadenceMap?.get(nc.id ?? idx) || null;
            const cueProg = isActive ? activeProgress : isPast ? 1 : 0;
            const ncChord = parseChordSymbol(nc.chord || '');
            const ncDegree = getChordScaleDegree(nc.chord || '', song?.musicalKey || '');

            return (
              <React.Fragment key={nc.id ?? idx}>
                {showSection && (
                  <div
                    className={`lyric-section-divider intensity-${nc.intensity || 'normal'} ${
                      activeCue?.section === nc.section ? 'is-current-section' : ''
                    }`}
                  >
                    <span className="sec-pill">{nc.section}</span>
                    <span className="sec-rule" />
                  </div>
                )}
                <div
                  ref={(el) => {
                    if (el) rowRefs.current.set(idx, el);
                    else rowRefs.current.delete(idx);
                  }}
                  className={`note-cue-card view-${notesViewMode} ${depthClass} status-${status} intensity-${nc.intensity || 'normal'}`}
                  onClick={() => onSeekMs?.(nc.startMs)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSeekMs?.(nc.startMs);
                    }
                  }}
                >
                  <div className="note-cue-top">
                    <span className="lyric-time-tag">{formatTime((nc.startMs || 0) / 1000)}</span>
                    {notesViewMode !== 'staff' && nc.chord && (
                      <span className="notes-chord-badge">
                        {ncChord?.symbol || nc.chord}
                        {ncDegree ? <span className="notes-degree-mini">{ncDegree}</span> : null}
                      </span>
                    )}
                    {notesViewMode !== 'staff' && ncChord && (
                      <span className="notes-chord-tones-pill">
                        {ncChord.prettyNoteNames.join(' · ')}
                      </span>
                    )}
                    <span className="notes-inst-tag">{nc.instrument || 'Melody'}</span>
                    {nc.motif && <span className="notes-motif-text">{nc.motif}</span>}

                    <div className="note-cue-actions">
                      {ncChord && (
                        <button
                          type="button"
                          className="note-mini-action"
                          title={`Hear ${ncChord.symbol} chord`}
                          onClick={(e) => {
                            e.stopPropagation();
                            playMidiPreview(ncChord.previewMidiNotes, { durationSec: 0.95, strumMs: 34 });
                          }}
                        >
                          <Volume2 size={12} />
                        </button>
                      )}
                      {onLoopSection && (
                        <button
                          type="button"
                          className="note-mini-action"
                          title="Loop this musical phrase for practice"
                          onClick={(e) => {
                            e.stopPropagation();
                            const s = (nc.startMs || 0) / 1000;
                            const end = Math.max(s + 1.2, (nc.endMs || (nc.startMs || 0) + 3000) / 1000);
                            onLoopSection(s, end, nc.chord ? `${nc.chord} phrase` : 'note phrase');
                          }}
                        >
                          <Repeat size={12} />
                          <span>Loop</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {notesViewMode === 'staff' ? (
                    <MusicalStaffSvg
                      noteCue={nc}
                      notes={nc.notes || []}
                      chord={nc.chord || ''}
                      musicalKey={song?.musicalKey || ''}
                      progress={cueProg}
                      isActive={isActive}
                      isPast={isPast}
                      isPlaying={isPlaying}
                      showLabels={labelMode !== 'off'}
                      labelMode={labelMode}
                      instrument={instrument}
                      noteCadence={ncCadence}
                      onSeekNoteMs={onSeekMs}
                    />
                  ) : (
                    <PitchContourPills
                      notes={nc.notes || []}
                      progress={cueProg}
                      isActive={isActive}
                      isPlaying={isPlaying}
                      labelMode={labelMode}
                      instrument={instrument}
                      noteCue={nc}
                      noteCadence={ncCadence}
                      onSeekNoteMs={onSeekMs}
                    />
                  )}
                </div>
              </React.Fragment>
            );
          })}
          <div className="lyrics-spacer-bottom" />
        </div>
      </div>
    </div>
  );
}
