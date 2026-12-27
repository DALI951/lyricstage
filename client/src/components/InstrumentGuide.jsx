import React, { useMemo } from 'react';
import { Volume2 } from 'lucide-react';
import {
  BASS_STRINGS,
  GUITAR_STRINGS,
  UKULELE_STRINGS,
  VIOLIN_STRINGS,
  getBassGrooveGuide,
  getChordScaleDegree,
  getGuitarChordVoicing,
  getUkuleleChordVoicing,
  mapMidiToBassFret,
  mapMidiToGuitarFret,
  mapMidiToUkuleleFret,
  mapMidiToViolinPosition,
  midiToNoteName,
  noteToSolfege,
  parseChordSymbol,
  playMidiPreview,
  prettyNote,
} from '../lib/music-theory.js';
import { pitchToMidi } from '../lib/notes.js';

const IS_BLACK_SEMI = new Set([1, 3, 6, 8, 10]);

/**
 * Interactive 2-Octave Dark-Glass Piano / Keys Guide.
 * - Chord tones glow in secondary mood orb color
 * - Live active melody note glows vividly in primary mood accent
 * - Click any key to HEAR the note!
 */
function PianoGuide({ chordInfo, activeMidi, phraseMidis = [] }) {
  const { startMidi, whiteKeys, blackKeys } = useMemo(() => {
    const refMidis = phraseMidis.length > 0 ? phraseMidis : [activeMidi || 60];
    const median = [...refMidis].sort((a, b) => a - b)[Math.floor(refMidis.length / 2)] || 60;
    // Choose a clean C-aligned 2-octave window (24 semitones) centered on the phrase
    const baseOct = Math.max(2, Math.min(5, Math.floor((median - 7) / 12) - 1));
    const start = (baseOct + 1) * 12; // C of baseOct
    const whites = [];
    const blacks = [];
    let whiteIndex = 0;
    for (let m = start; m < start + 24; m++) {
      const semi = ((m % 12) + 12) % 12;
      if (IS_BLACK_SEMI.has(semi)) {
        blacks.push({ midi: m, semi, leftWhiteIdx: whiteIndex - 1 });
      } else {
        whites.push({ midi: m, semi, index: whiteIndex });
        whiteIndex++;
      }
    }
    return { startMidi: start, whiteKeys: whites, blackKeys: blacks };
  }, [phraseMidis, activeMidi]);

  const chordPcs = useMemo(() => new Set(chordInfo?.pitchClasses || []), [chordInfo]);
  const rootSemi = chordInfo?.rootSemi ?? -1;
  const activeRounded = Number.isFinite(activeMidi) ? Math.round(activeMidi) : -1;
  const activeSemi = activeRounded >= 0 ? ((activeRounded % 12) + 12) % 12 : -1;

  const whiteW = 28;
  const svgW = whiteKeys.length * whiteW;
  const svgH = 88;
  const blackW = 17;
  const blackH = 52;

  return (
    <div className="inst-visual-wrap piano-wrap">
      <svg
        className="inst-piano-svg"
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        height={svgH}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Piano keyboard starting at ${midiToNoteName(startMidi)}`}
      >
        {/* White keys */}
        {whiteKeys.map((k) => {
          const x = k.index * whiteW;
          const isExactActive = k.midi === activeRounded;
          const isOctaveActive = !isExactActive && activeRounded >= 0 && k.semi === activeSemi && (activeRounded < startMidi || activeRounded >= startMidi + 24);
          const isActive = isExactActive || isOctaveActive;
          const isChord = chordPcs.has(k.semi);
          const isRoot = k.semi === rootSemi;
          const label = prettyNote(midiToNoteName(k.midi));

          return (
            <g
              key={k.midi}
              className={`piano-key white ${isActive ? 'is-active' : isChord ? (isRoot ? 'is-root' : 'is-chord') : ''}`}
              onClick={() => playMidiPreview([k.midi], { durationSec: 0.7 })}
            >
              <rect
                x={x + 1}
                y={1}
                width={whiteW - 2}
                height={svgH - 2}
                rx={5}
                className="piano-key-rect"
              />
              {(isActive || isChord || k.semi === 0) && (
                <text x={x + whiteW / 2} y={svgH - 9} textAnchor="middle" className="piano-key-lbl">
                  {isActive || isChord ? label.replace(/\d+$/, '') : label}
                </text>
              )}
              {isRoot && !isActive && (
                <circle cx={x + whiteW / 2} cy={svgH - 23} r={3} className="piano-root-dot" />
              )}
            </g>
          );
        })}

        {/* Black keys */}
        {blackKeys.map((k) => {
          const x = (k.leftWhiteIdx + 1) * whiteW - blackW / 2;
          const isExactActive = k.midi === activeRounded;
          const isOctaveActive = !isExactActive && activeRounded >= 0 && k.semi === activeSemi && (activeRounded < startMidi || activeRounded >= startMidi + 24);
          const isActive = isExactActive || isOctaveActive;
          const isChord = chordPcs.has(k.semi);
          const isRoot = k.semi === rootSemi;

          return (
            <g
              key={k.midi}
              className={`piano-key black ${isActive ? 'is-active' : isChord ? (isRoot ? 'is-root' : 'is-chord') : ''}`}
              onClick={() => playMidiPreview([k.midi], { durationSec: 0.7 })}
            >
              <rect
                x={x}
                y={1}
                width={blackW}
                height={blackH}
                rx={4}
                className="piano-key-rect"
              />
              {(isActive || isChord) && (
                <circle cx={x + blackW / 2} cy={blackH - 9} r={3.2} className="piano-black-dot" />
              )}
            </g>
          );
        })}
      </svg>
      <div className="inst-legend-row">
        <span className="inst-legend-dot is-active" /> Melody note
        <span className="inst-legend-dot is-chord" /> Chord keys ({chordInfo?.prettyNoteNames?.join(' · ') || '—'})
        {chordInfo?.pianoFingerings && (
          <span className="inst-tip-chip">LH fingers: {chordInfo.pianoFingerings.join('-')}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Reusable Dark-Glass Chord Diagram SVG for both 6-String Guitar & 4-String Ukulele.
 */
function ChordBoxSvg({ voicing, onPreview }) {
  if (!voicing) return null;
  const numStrings = voicing.strings.length;
  const numFrets = 5;
  const leftPad = 24;
  const topPad = 22;
  const stringGap = numStrings === 6 ? 18 : 24;
  const fretGap = 15;
  const gridW = (numStrings - 1) * stringGap;
  const gridH = numFrets * fretGap;
  const svgW = leftPad + gridW + 18;
  const svgH = topPad + gridH + 18;

  return (
    <div className="inst-chord-box" onClick={onPreview} role="button" tabIndex={0} title="Click to hear chord">
      <svg viewBox={`0 0 ${svgW} ${svgH}`} width={svgW} height={svgH} className="chord-box-svg">
        {/* Fret position label if above fret 1 */}
        {voicing.baseFret > 1 ? (
          <text x={leftPad - 7} y={topPad + fretGap * 0.75} textAnchor="end" className="cb-fret-num">
            {voicing.baseFret}fr
          </text>
        ) : (
          <line
            x1={leftPad - 1}
            y1={topPad}
            x2={leftPad + gridW + 1}
            y2={topPad}
            className="cb-nut"
          />
        )}

        {/* Horizontal frets */}
        {Array.from({ length: numFrets + 1 }).map((_, f) => (
          <line
            key={f}
            x1={leftPad}
            y1={topPad + f * fretGap}
            x2={leftPad + gridW}
            y2={topPad + f * fretGap}
            className="cb-fret"
          />
        ))}

        {/* Vertical strings + top O/X markers + bottom string names */}
        {voicing.strings.map((sName, sIdx) => {
          const x = leftPad + sIdx * stringGap;
          const fret = voicing.frets[sIdx];
          return (
            <g key={`${sName}-${sIdx}`}>
              <line x1={x} y1={topPad} x2={x} y2={topPad + gridH} className="cb-string" />
              {fret < 0 && (
                <text x={x} y={topPad - 7} textAnchor="middle" className="cb-mute">
                  ×
                </text>
              )}
              {fret === 0 && (
                <circle cx={x} cy={topPad - 9} r={3.6} className="cb-open" />
              )}
              <text x={x} y={topPad + gridH + 13} textAnchor="middle" className="cb-string-name">
                {sName}
              </text>
            </g>
          );
        })}

        {/* Barre bar */}
        {voicing.barre && (
          <rect
            x={leftPad + voicing.barre.fromString * stringGap - 6}
            y={topPad + (voicing.barre.fret - voicing.baseFret + 0.5) * fretGap - 5}
            width={(voicing.barre.toString - voicing.barre.fromString) * stringGap + 12}
            height={10}
            rx={5}
            className="cb-barre"
          />
        )}

        {/* Pressed finger dots */}
        {voicing.frets.map((fret, sIdx) => {
          if (fret <= 0) return null;
          const relFret = fret - voicing.baseFret + 1;
          if (relFret < 1 || relFret > numFrets) return null;
          const x = leftPad + sIdx * stringGap;
          const y = topPad + (relFret - 0.5) * fretGap;
          const finger = voicing.fingers?.[sIdx];
          return (
            <g key={`dot-${sIdx}`}>
              <circle cx={x} cy={y} r={5.8} className="cb-dot" />
              {finger > 0 && (
                <text x={x} y={y + 3.2} textAnchor="middle" className="cb-finger-num">
                  {finger}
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
 * Live Horizontal TAB / Neck Strip for Guitar (6-string), Ukulele (4-string), and Bass (4-string).
 */
function TabStripSvg({ strings, phraseNotes = [], activeNoteIdx = -1, mapFn, grooveHighlights = null }) {
  // Display highest-pitched string at the top (standard TAB convention: e B G D A E / A E C G / G D A E)
  const displayStrings = [...strings].reverse();
  const numStrings = displayStrings.length;
  const mapped = phraseNotes.map((n) => ({
    raw: n,
    pos: mapFn(pitchToMidi(n)),
  }));

  const rowGap = numStrings === 6 ? 13 : 16;
  const topPad = 14;
  const bottomPad = 14;
  const leftPad = 28;
  const rightPad = 16;
  const slotW = 36;
  const contentW = Math.max(190, Math.max(mapped.length, 4) * slotW);
  const svgW = leftPad + contentW + rightPad;
  const svgH = topPad + (numStrings - 1) * rowGap + bottomPad;
  const stepX = mapped.length > 0 ? contentW / mapped.length : slotW;

  return (
    <div className="inst-tab-wrap">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        height={svgH}
        preserveAspectRatio="xMinYMid meet"
        className="inst-tab-svg"
      >
        {displayStrings.map((st, rowIdx) => {
          const y = topPad + rowIdx * rowGap;
          return (
            <g key={`${st.name}-${rowIdx}`}>
              <text x={11} y={y + 3.5} textAnchor="middle" className="tab-string-lbl">
                {st.name}
              </text>
              <line x1={leftPad - 4} y1={y} x2={svgW - 8} y2={y} className="tab-string-line" />
            </g>
          );
        })}

        {/* Bass groove hints (Root / 5th / Octave) when there are few melody notes */}
        {grooveHighlights && mapped.length === 0 && (
          [
            { label: 'R', pos: grooveHighlights.root, kind: 'root' },
            { label: '3', pos: grooveHighlights.third, kind: 'tone' },
            { label: '5', pos: grooveHighlights.fifth, kind: 'tone' },
            { label: '8', pos: grooveHighlights.octave, kind: 'tone' },
          ].map((g, i) => {
            const rowIdx = numStrings - 1 - g.pos.stringIdx;
            const y = topPad + rowIdx * rowGap;
            const x = leftPad + (i + 0.5) * (contentW / 4);
            return (
              <g key={g.label} className={`tab-note state-${g.kind === 'root' ? 'current' : 'lit'}`}>
                <rect x={x - 11} y={y - 7.5} width={22} height={15} rx={5} className="tab-pill" />
                <text x={x} y={y + 3.5} textAnchor="middle" className="tab-fret-txt">
                  {g.pos.fret}
                </text>
              </g>
            );
          })
        )}

        {/* Phrase melody fret numbers */}
        {mapped.map((item, idx) => {
          const rowIdx = numStrings - 1 - item.pos.stringIdx;
          const y = topPad + rowIdx * rowGap;
          const x = leftPad + (idx + 0.5) * stepX;
          const state =
            activeNoteIdx < 0
              ? 'upcoming'
              : idx === activeNoteIdx
                ? 'current'
                : idx < activeNoteIdx
                  ? 'lit'
                  : 'upcoming';
          return (
            <g
              key={`${item.raw}-${idx}`}
              className={`tab-note state-${state}`}
              onClick={() => playMidiPreview([item.pos.midi], { durationSec: 0.65 })}
            >
              <rect x={x - 11} y={y - 7.5} width={22} height={15} rx={5} className="tab-pill" />
              <text x={x} y={y + 3.5} textAnchor="middle" className="tab-fret-txt">
                {item.pos.fret}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Live 4-String Fretless Violin / Bowed Strings Fingerboard (G D A E, 1st Position).
 */
function ViolinFingerboardSvg({ activeMidi, chordInfo }) {
  const activePos = Number.isFinite(activeMidi) ? mapMidiToViolinPosition(activeMidi) : null;
  const chordPcs = useMemo(() => new Set(chordInfo?.pitchClasses || []), [chordInfo]);

  const leftPad = 30;
  const rightPad = 16;
  const topPad = 25;
  const rowGap = 19;
  const numPos = 8; // 0 (nut/open) .. 7 (4th finger)
  const colW = 36;
  const svgW = leftPad + numPos * colW + rightPad;
  const svgH = topPad + (VIOLIN_STRINGS.length - 1) * rowGap + 24;
  const fingerHeaders = ['Open', '1L', '1', '2L', '2H', '3', '3H', '4'];

  return (
    <div className="inst-visual-wrap violin-wrap">
      <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" height={svgH} className="inst-violin-svg">
        {/* Finger guide column markers (beginner tape positions 1, 2H, 3, 4!) */}
        {fingerHeaders.map((hdr, idx) => {
          const x = leftPad + idx * colW + colW * 0.5;
          const isTape = idx === 2 || idx === 4 || idx === 5 || idx === 7;
          return (
            <g key={hdr}>
              {isTape && (
                <line
                  x1={x}
                  y1={topPad - 3}
                  x2={x}
                  y2={topPad + 3 * rowGap + 3}
                  className="violin-tape-line"
                />
              )}
              <text x={x} y={12} textAnchor="middle" className={`violin-pos-hdr ${isTape ? 'is-tape' : ''}`}>
                {hdr}
              </text>
            </g>
          );
        })}

        {/* Strings E (top) down to G (bottom) */}
        {[...VIOLIN_STRINGS].reverse().map((st, rowIdx) => {
          const origIdx = VIOLIN_STRINGS.length - 1 - rowIdx;
          const y = topPad + rowIdx * rowGap;
          return (
            <g key={st.name}>
              <text x={14} y={y + 4} textAnchor="middle" className="tab-string-lbl">
                {st.name}
              </text>
              <line x1={leftPad} y1={y} x2={svgW - rightPad} y2={y} className="tab-string-line" />
              {/* Subtle chord tone markers on this string */}
              {Array.from({ length: numPos }).map((_, semi) => {
                const noteMidi = st.midi + semi;
                const isActive = activePos && activePos.stringIdx === origIdx && activePos.semi === semi;
                const isChord = chordPcs.has(noteMidi % 12);
                if (!isActive && !isChord) return null;
                const cx = leftPad + semi * colW + colW * 0.5;
                return (
                  <g
                    key={semi}
                    className={`violin-dot-group ${isActive ? 'is-active' : 'is-chord'}`}
                    onClick={() => playMidiPreview([noteMidi], { durationSec: 0.7 })}
                  >
                    <circle cx={cx} cy={y} r={isActive ? 8 : 5.5} className="violin-dot" />
                    <text x={cx} y={y + 3.2} textAnchor="middle" className="violin-dot-txt">
                      {isActive ? activePos.finger : prettyNote(midiToNoteName(noteMidi).replace(/\d+$/, ''))}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <div className="inst-legend-row">
        {activePos ? (
          <span>
            Live finger: <strong>{activePos.stringName} string · {activePos.fingerLabel} ({activePos.tag})</strong>
          </span>
        ) : (
          <span>Dashed lines show beginner 1st-position finger tapes (1 · 2H · 3 · 4)</span>
        )}
      </div>
    </div>
  );
}

/**
 * Pinned Live Instrument & Chord Learning Studio Deck.
 * Renders ONCE above the scrolling 5-line staff — updates at 60fps with ZERO repetition!
 */
export default function InstrumentGuide({
  instrument = 'universal',
  chord = '',
  musicalKey = '',
  phraseNotes = [],
  activeNoteIdx = -1,
}) {
  const chordInfo = useMemo(() => parseChordSymbol(chord), [chord]);
  const scaleDegree = useMemo(
    () => getChordScaleDegree(chord, musicalKey),
    [chord, musicalKey]
  );

  const phraseMidis = useMemo(() => phraseNotes.map(pitchToMidi), [phraseNotes]);
  const activeNoteName =
    activeNoteIdx >= 0 && activeNoteIdx < phraseNotes.length
      ? phraseNotes[activeNoteIdx]
      : phraseNotes[0] || '';
  const activeMidi = activeNoteName ? pitchToMidi(activeNoteName) : NaN;

  const guitarVoicing = useMemo(
    () => (instrument === 'guitar' && chord ? getGuitarChordVoicing(chord) : null),
    [instrument, chord]
  );
  const ukeVoicing = useMemo(
    () => (instrument === 'ukulele' && chord ? getUkuleleChordVoicing(chord) : null),
    [instrument, chord]
  );
  const bassGuide = useMemo(
    () => (instrument === 'bass' && chord ? getBassGrooveGuide(chord) : null),
    [instrument, chord]
  );

  const handleHearChord = (e) => {
    e?.stopPropagation?.();
    if (chordInfo?.previewMidiNotes?.length) {
      playMidiPreview(chordInfo.previewMidiNotes, { durationSec: 1.05, strumMs: 36 });
    } else if (Number.isFinite(activeMidi)) {
      playMidiPreview([activeMidi], { durationSec: 0.75 });
    }
  };

  if (!chordInfo && phraseNotes.length === 0) return null;

  return (
    <div className={`inst-deck mode-${instrument}`}>
      {/* Shared Universal Chord & Active Note Summary Header (never repeated elsewhere!) */}
      <div className="inst-deck-top">
        <div className="inst-chord-summary">
          <div className="inst-chord-hero">
            <span className="inst-chord-sym">{chordInfo?.symbol || '♪'}</span>
            {scaleDegree && <span className="inst-degree-pill" title="Chord function in song key">{scaleDegree}</span>}
          </div>
          <div className="inst-chord-meta">
            {chordInfo ? (
              <>
                <span className="inst-chord-tones">
                  Chord notes: <strong>{chordInfo.prettyNoteNames.join(' · ')}</strong>
                </span>
                <span className="inst-chord-feel">{chordInfo.qualityLabel}</span>
              </>
            ) : (
              <span className="inst-chord-tones">Melody phrase</span>
            )}
          </div>
        </div>

        <div className="inst-deck-actions">
          {activeNoteName && (
            <button
              type="button"
              className="inst-now-note-pill"
              onClick={() => Number.isFinite(activeMidi) && playMidiPreview([activeMidi], { durationSec: 0.7 })}
              title="Click to hear current melody note"
            >
              <span>Now:</span>
              <strong>{prettyNote(activeNoteName)}</strong>
              <span className="inst-solfege-tag">{noteToSolfege(activeNoteName)}</span>
            </button>
          )}
          <button
            type="button"
            className="btn-ghost btn-xs inst-hear-btn"
            onClick={handleHearChord}
            title="Play chord preview sound"
          >
            <Volume2 size={12} />
            <span>Hear {chordInfo ? chordInfo.symbol : 'Note'}</span>
          </button>
        </div>
      </div>

      {/* Instrument-Specific Visual Coach (ONLY what's unique to the chosen machine!) */}
      {instrument === 'piano' && (
        <PianoGuide chordInfo={chordInfo} activeMidi={activeMidi} phraseMidis={phraseMidis} />
      )}

      {instrument === 'guitar' && (
        <div className="inst-fretted-row">
          {guitarVoicing && <ChordBoxSvg voicing={guitarVoicing} onPreview={handleHearChord} />}
          <div className="inst-tab-col">
            <div className="inst-tab-caption">Live Guitar TAB (E A D G B e · click fret to hear)</div>
            <TabStripSvg
              strings={GUITAR_STRINGS}
              phraseNotes={phraseNotes}
              activeNoteIdx={activeNoteIdx}
              mapFn={mapMidiToGuitarFret}
            />
          </div>
        </div>
      )}

      {instrument === 'ukulele' && (
        <div className="inst-fretted-row">
          {ukeVoicing && <ChordBoxSvg voicing={ukeVoicing} onPreview={handleHearChord} />}
          <div className="inst-tab-col">
            <div className="inst-tab-caption">Live Ukulele TAB (G C E A · click fret to hear)</div>
            <TabStripSvg
              strings={UKULELE_STRINGS}
              phraseNotes={phraseNotes}
              activeNoteIdx={activeNoteIdx}
              mapFn={mapMidiToUkuleleFret}
            />
          </div>
        </div>
      )}

      {instrument === 'bass' && (
        <div className="inst-bass-wrap">
          <div className="inst-tab-caption">
            4-String Bass TAB (E A D G · Bass Clef)
            {bassGuide && (
              <span className="inst-bass-groove-pills">
                Root <strong>{bassGuide.root.tag}</strong> · 5th <strong>{bassGuide.fifth.tag}</strong> · Oct <strong>{bassGuide.octave.tag}</strong>
              </span>
            )}
          </div>
          <TabStripSvg
            strings={BASS_STRINGS}
            phraseNotes={phraseNotes}
            activeNoteIdx={activeNoteIdx}
            mapFn={mapMidiToBassFret}
            grooveHighlights={bassGuide}
          />
        </div>
      )}

      {instrument === 'violin' && (
        <ViolinFingerboardSvg activeMidi={activeMidi} chordInfo={chordInfo} />
      )}
    </div>
  );
}
