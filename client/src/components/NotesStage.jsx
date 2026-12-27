import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart2, Music, Music2, Sparkles, Wand2 } from 'lucide-react';
import { formatTime } from '../lib/karaoke.js';
import {
  chooseClefForNotes,
  computeNoteCueProgress,
  findActiveNoteIndex,
  getNoteSeekMs,
  parsePitchForStaff,
  pitchToMidi,
} from '../lib/notes.js';

export { findActiveNoteIndex, pitchToMidi, parsePitchForStaff, chooseClefForNotes };

const NOTES_VIEW_STORAGE_KEY = 'lyricstage_notes_view_mode';
const NOTES_LABELS_STORAGE_KEY = 'lyricstage_staff_labels';

function readSavedNotesView() {
  try {
    const v = localStorage.getItem(NOTES_VIEW_STORAGE_KEY);
    return v === 'bars' || v === 'staff' ? v : 'staff';
  } catch {
    return 'staff';
  }
}

function readSavedStaffLabels() {
  try {
    const v = localStorage.getItem(NOTES_LABELS_STORAGE_KEY);
    return v === '0' ? false : true;
  } catch {
    return true;
  }
}

function PitchContourPills({ notes = [], progress = 0, isActive = false, compact = false }) {
  const items = useMemo(() => {
    if (!Array.isArray(notes) || notes.length === 0) return [];
    const midis = notes.map(pitchToMidi);
    const minM = Math.min(...midis);
    const maxM = Math.max(...midis);
    const span = Math.max(4, maxM - minM);
    return notes.map((n, i) => ({
      name: n,
      heightPct: Math.round(28 + ((midis[i] - minM) / span) * 72),
    }));
  }, [notes]);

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
          <div key={`${item.name}-${idx}`} className={`note-pill-col state-${state}`}>
            <div className="note-pitch-bar-wrap" aria-hidden="true">
              <div className="note-pitch-bar" style={{ height: `${item.heightPct}%` }} />
            </div>
            <span className="note-pitch-label">{item.name}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Classic Sheet Music / 5-Line Musical Staff Renderer (crisp vector SVG engraving):
 *  - Authentic 5 horizontal staff lines with Treble or Bass clef + ledger lines
 *  - Tilted solid elliptical noteheads placed accurately on lines & spaces by pitch
 *  - Engraving-standard stems: UP on the right below middle line, DOWN on the left on/above middle line
 *  - Sharp/flat accidentals, lead-sheet chord symbol above, optional pitch labels below
 *  - Live 60fps glowing playhead cursor + active note highlight + click-any-note to seek!
 */
export function MusicalStaffSvg({
  noteCue,
  notes = [],
  chord = '',
  progress = 0,
  isActive = false,
  isPast = false,
  compact = false,
  showLabels = true,
  noteCadence = null,
  onSeekNoteMs = null,
}) {
  const clef = useMemo(() => chooseClefForNotes(notes), [notes]);
  const parsedNotes = useMemo(
    () => (Array.isArray(notes) ? notes : []).map((n) => parsePitchForStaff(n, clef)),
    [notes, clef]
  );

  if (parsedNotes.length === 0) return null;

  const lineGap = compact ? 9.5 : 13.5;
  const halfStep = lineGap / 2;
  const rx = compact ? 5.6 : 7.6;
  const ry = compact ? 4.0 : 5.4;
  const stemHeight = lineGap * 3.45;
  const stemStroke = compact ? 1.65 : 2.15;

  // Dynamic top/bottom engraving padding so low ledger notes (C4/A3), high ledger notes (A5/C6),
  // and upward/downward stems NEVER crowd the chord symbol or pitch labels!
  let maxUpExtent = 0; // distance above top staff line (step 8)
  let maxDownExtent = 0; // distance below bottom staff line (step 0)
  for (const n of parsedNotes) {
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

  const chordHeadroom = chord && !compact ? 18 : 6;
  const labelFootroom = showLabels ? (compact ? 17 : 22) : 8;
  const topPad = Math.max(compact ? 22 : 34, Math.ceil(chordHeadroom + maxUpExtent + 8));
  const bottomPad = Math.max(
    compact ? (showLabels ? 28 : 18) : (showLabels ? 42 : 26),
    Math.ceil(maxDownExtent + labelFootroom + 6)
  );
  const staffHeight = lineGap * 4;
  const svgHeight = topPad + staffHeight + bottomPad;

  // y position for diatonic `step` (0 = bottom line 1, 8 = top line 5)
  const bottomLineY = topPad + staffHeight;
  const stepToY = (step) => bottomLineY - step * halfStep;

  const leftClefPad = compact ? 34 : 48;
  const rightPad = compact ? 18 : 26;
  const noteSlotW = compact ? 42 : 58;
  const minWidth = compact ? 260 : 380;
  const contentW = Math.max(minWidth - leftClefPad - rightPad, parsedNotes.length * noteSlotW);
  const svgWidth = leftClefPad + contentW + rightPad;
  const stepX = contentW / parsedNotes.length;

  // Playhead X sweeps smoothly from first note center to last note right edge
  const firstNoteX = leftClefPad + stepX * 0.5;
  const lastNoteX = leftClefPad + stepX * (parsedNotes.length - 0.5);
  const clampedProg = Math.min(1, Math.max(0, progress));
  const playheadX =
    parsedNotes.length === 1
      ? firstNoteX
      : firstNoteX + clampedProg * (lastNoteX - firstNoteX);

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
        {/* Subtle chord symbol above staff like a real lead sheet */}
        {chord && !compact && (
          <text
            x={leftClefPad + 2}
            y={17}
            className="staff-chord-text"
          >
            {chord}
          </text>
        )}

        {/* 5 Crisp Horizontal Staff Lines */}
        {[0, 2, 4, 6, 8].map((lineStep) => {
          const y = stepToY(lineStep);
          return (
            <line
              key={lineStep}
              x1={8}
              y1={y}
              x2={svgWidth - 8}
              y2={y}
              className="staff-line"
            />
          );
        })}

        {/* Left & Right Measure Barlines */}
        <line
          x1={8}
          y1={stepToY(8)}
          x2={8}
          y2={stepToY(0)}
          className="staff-barline"
        />
        <line
          x1={svgWidth - 8}
          y1={stepToY(8)}
          x2={svgWidth - 8}
          y2={stepToY(0)}
          className="staff-barline"
        />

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

        {/* Live 60fps Vertical Playhead Cursor */}
        {isActive && (
          <line
            x1={playheadX}
            y1={topPad - 10}
            x2={playheadX}
            y2={bottomLineY + 12}
            className="staff-playhead"
          />
        )}

        {/* Individual Engraved Musical Notes */}
        {parsedNotes.map((n, idx) => {
          const cx = leftClefPad + stepX * (idx + 0.5);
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

          return (
            <g
              key={`${n.rawName}-${idx}`}
              className={`staff-note-group state-${state}`}
              onClick={(e) => {
                if (!onSeekNoteMs || !noteCue) return;
                e.stopPropagation();
                onSeekNoteMs(getNoteSeekMs(noteCue, idx, parsedNotes.length, noteCadence));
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

              {/* Active glow ring behind the currently sounding notehead */}
              {state === 'current' && (
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx * 1.75}
                  ry={ry * 1.85}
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

              {/* Classic Tilted Solid Elliptical Notehead (exact sheet-music geometry!) */}
              <ellipse
                cx={cx}
                cy={cy}
                rx={rx}
                ry={ry}
                transform={`rotate(-20 ${cx} ${cy})`}
                className="staff-notehead"
              />

              {/* Optional clean pitch label underneath */}
              {showLabels && (
                <text
                  x={cx}
                  y={svgHeight - (compact ? 5 : 8)}
                  textAnchor="middle"
                  className="staff-note-label"
                >
                  {n.rawName}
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
 * Live Synced Musical Notes Stage:
 * - Supports TWO visual note views (persisted):
 *     1) `staff`: Classic 5-line Sheet Music Staff notation with tilted noteheads, proper stems,
 *        ledger lines, accidentals, chords, and live 60fps variable-tempo playhead tracking!
 *     2) `bars`: Pitch Contour Bars & Pills.
 * - `variant="full"`: Full scrolling musical notes & chord timeline (Notes Mode & Instrumental Auto-Mode).
 * - `variant="strip"`: Compact pinned live chord + staff/contour strip shown above lyrics in Both Mode.
 */
export default function NotesStage({
  song,
  nowMs = 0,
  isPlaying = false,
  hasAudio = false,
  noteCadenceMap = null,
  busyAction = null,
  lowEndMode = false,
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
  const [showStaffLabels, setShowStaffLabels] = useState(readSavedStaffLabels);

  const changeNotesView = (next) => {
    setNotesViewMode(next);
    try {
      localStorage.setItem(NOTES_VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const toggleStaffLabels = () => {
    setShowStaffLabels((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(NOTES_LABELS_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const noteCues = Array.isArray(song?.noteCues) ? song.noteCues : [];
  const { activeIdx, nextIdx } = useMemo(
    () => findActiveNoteIndex(noteCues, nowMs),
    [noteCues, nowMs]
  );

  const activeCue = activeIdx >= 0 ? noteCues[activeIdx] : null;
  const nextCue = nextIdx >= 0 ? noteCues[nextIdx] : null;

  const activeCadence = activeCue
    ? noteCadenceMap?.get(activeCue.id ?? activeIdx) || null
    : null;

  const activeProgress = useMemo(
    () => computeNoteCueProgress(activeCue, nowMs, activeCadence),
    [activeCue, nowMs, activeCadence]
  );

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
      elRect.top - containerRect.top + container.scrollTop - container.clientHeight * 0.36 + el.clientHeight * 0.5;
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
        title="Sheet Music 5-Line Staff Notation"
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
    return (
      <div
        className={`notes-live-strip ${isNowActive ? 'is-live' : ''} view-${notesViewMode}`}
        onClick={() => displayCue && onSeekMs?.(displayCue.startMs)}
        title="Live AI musical notes & chords (click any note to jump)"
      >
        <div className="notes-strip-meta">
          <div className="notes-chord-badge">
            {displayCue?.chord || (song?.musicalKey ? song.musicalKey : '♪')}
          </div>
          <div className="notes-strip-sub">
            <span className="notes-inst-tag">{displayCue?.instrument || 'Melody'}</span>
            {song?.musicalKey && <span className="notes-key-pill">{song.musicalKey}</span>}
            {displayCue?.motif && <span className="notes-motif-inline">{displayCue.motif}</span>}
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
            progress={isNowActive ? activeProgress : 0}
            isActive={isNowActive}
            compact
            showLabels={showStaffLabels}
            noteCadence={displayCadence}
            onSeekNoteMs={onSeekMs}
          />
        ) : (
          <PitchContourPills
            notes={displayCue?.notes || []}
            progress={isNowActive ? activeProgress : 0}
            isActive={isNowActive}
            compact
          />
        )}
      </div>
    );
  }

  // Full Musical Notes Stage ("Notes" mode or auto-activated Instrumental mode)
  if (noteCues.length === 0) {
    return (
      <div className="lyrics-empty-state">
        <div className="empty-orb">♫</div>
        <h3>{song?.isInstrumental ? 'Instrumental Track — Ready for AI Notes' : 'No musical notes generated yet'}</h3>
        <p>
          Gemini AI listens directly to the audio and extracts synchronized melody notes, chords,
          lead instruments, musical key, and tempo — viewable as classic Sheet Music Staff or Pitch Bars.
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
      {/* Musical Key / BPM / Staff-vs-Bars View Switcher / Regenerate Header */}
      <div className="notes-header-bar">
        <div className="notes-header-pills">
          {song?.isInstrumental && (
            <span className="meta-pill meta-pill-good">Instrumental · Notes Only</span>
          )}
          {song?.musicalKey && (
            <span className="meta-pill meta-pill-neutral">Key: {song.musicalKey}</span>
          )}
          {song?.bpm && <span className="meta-pill meta-pill-neutral">{song.bpm} BPM</span>}
          <span className="muted-label">{noteCues.length} {noteCues.length === 1 ? 'phrase' : 'phrases'}</span>
        </div>
        <div className="notes-header-controls">
          {viewToggle}
          {notesViewMode === 'staff' && (
            <button
              type="button"
              className={`btn-ghost btn-xs ${showStaffLabels ? 'is-active-chip' : ''}`}
              onClick={toggleStaffLabels}
              title="Toggle pitch note labels below the musical staff"
            >
              {showStaffLabels ? 'Labels: On' : 'Labels: Off'}
            </button>
          )}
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

      {/* Scrolling Synced Musical Note Measures (Sheet Music Staff OR Pitch Contour Bars) */}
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
          <div className="lyrics-spacer-top" />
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
              isActive ? 'depth-0' : dist === 1 ? 'depth-1' : dist === 2 ? 'depth-2' : 'depth-3';
            const ncCadence = noteCadenceMap?.get(nc.id ?? idx) || null;
            const cueProg = isActive ? activeProgress : isPast ? 1 : 0;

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
                    {nc.chord && <span className="notes-chord-badge">{nc.chord}</span>}
                    <span className="notes-inst-tag">{nc.instrument || 'Melody'}</span>
                    {nc.motif && <span className="notes-motif-text">{nc.motif}</span>}
                  </div>
                  {notesViewMode === 'staff' ? (
                    <MusicalStaffSvg
                      noteCue={nc}
                      notes={nc.notes || []}
                      chord={nc.chord || ''}
                      progress={cueProg}
                      isActive={isActive}
                      isPast={isPast}
                      showLabels={showStaffLabels}
                      noteCadence={ncCadence}
                      onSeekNoteMs={onSeekMs}
                    />
                  ) : (
                    <PitchContourPills
                      notes={nc.notes || []}
                      progress={cueProg}
                      isActive={isActive}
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
