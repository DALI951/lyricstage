import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Repeat, RotateCcw, Sliders, Sparkles, Volume2, X } from 'lucide-react';
import { EQ_BANDS, EQ_PRESETS, MicPitchMonitor } from '../lib/audio-engine.js';
import { formatTime } from '../lib/karaoke.js';

export default function AudioStudioDrawer({
  open,
  hasHtmlAudio,
  vocalRemoval,
  eqGains,
  eqPreset,
  reverbMix,
  pitchSemitones,
  loopA,
  loopB,
  currentSec,
  onClose,
  onVocalRemovalChange,
  onEqBandChange,
  onSelectEqPreset,
  onReverbChange,
  onPitchChange,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onResetAll,
}) {
  const [micOn, setMicOn] = useState(false);
  const [micErr, setMicErr] = useState('');
  const [reading, setReading] = useState({ active: false, label: '—', hz: 0, cents: 0, level: 0 });
  const monitorRef = useRef(null);

  useEffect(() => {
    return () => {
      monitorRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!open && micOn) {
      monitorRef.current?.stop();
      setMicOn(false);
    }
  }, [open, micOn]);

  const toggleMic = async () => {
    setMicErr('');
    if (micOn) {
      monitorRef.current?.stop();
      setMicOn(false);
      setReading({ active: false, label: '—', hz: 0, cents: 0, level: 0 });
      return;
    }
    try {
      if (!monitorRef.current) monitorRef.current = new MicPitchMonitor();
      await monitorRef.current.start((r) => setReading(r));
      setMicOn(true);
    } catch (err) {
      setMicErr(err?.message || 'Microphone access denied.');
      setMicOn(false);
    }
  };

  if (!open) return null;

  const centsPct = Math.max(4, Math.min(96, 50 + (reading.cents / 50) * 46));
  const inTune = reading.active && Math.abs(reading.cents) <= 12;

  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <aside className="studio-drawer" role="dialog" aria-label="Audio & Karaoke Studio">
        <div className="drawer-head">
          <div className="drawer-title-row">
            <Sliders size={16} />
            <h3>Karaoke Audio Studio</h3>
          </div>
          <div className="drawer-head-actions">
            <button type="button" className="btn-ghost btn-xs" onClick={onResetAll} title="Reset DSP">
              <RotateCcw size={12} />
              Reset
            </button>
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {!hasHtmlAudio && (
            <div className="studio-notice">
              Vocal Remover, EQ &amp; Reverb apply to <strong>Suno AI</strong> &amp; <strong>local audio</strong> tracks (YouTube iframe blocks browser audio hooks). A-B Loop &amp; Mic Pitch Tuner work everywhere!
            </div>
          )}

          {/* Mid/Side Vocal Remover */}
          <section className={`studio-card ${!hasHtmlAudio ? 'is-dim' : ''}`}>
            <div className="sc-row-head">
              <span className="sc-label">
                <Sparkles size={13} /> Vocal Remover (Mid/Side)
              </span>
              <span className="mono-val">{Math.round(vocalRemoval * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={vocalRemoval}
              disabled={!hasHtmlAudio}
              onChange={(e) => onVocalRemovalChange(parseFloat(e.target.value))}
              className="studio-slider"
            />
            <div className="studio-quick-row">
              {[
                { label: 'Original', v: 0 },
                { label: 'Soft Lead', v: 0.55 },
                { label: 'Karaoke 100%', v: 1 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={!hasHtmlAudio}
                  className={`chip-mini ${Math.abs(vocalRemoval - p.v) < 0.05 ? 'active' : ''}`}
                  onClick={() => onVocalRemovalChange(p.v)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="studio-hint">Cancels center-panned lead vocals while preserving mono punch below 160Hz. Shortcut: <kbd>V</kbd></p>
          </section>

          {/* 5-Band Graphic EQ */}
          <section className={`studio-card ${!hasHtmlAudio ? 'is-dim' : ''}`}>
            <div className="sc-row-head">
              <span className="sc-label"><Volume2 size={13} /> 5-Band Equalizer</span>
              <span className="mono-val">{EQ_PRESETS[eqPreset]?.label || 'Custom'}</span>
            </div>
            <div className="studio-quick-row" style={{ marginBottom: 12 }}>
              {Object.entries(EQ_PRESETS).map(([id, preset]) => (
                <button
                  key={id}
                  type="button"
                  disabled={!hasHtmlAudio}
                  className={`chip-mini ${eqPreset === id ? 'active' : ''}`}
                  onClick={() => onSelectEqPreset(id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="eq-grid">
              {EQ_BANDS.map((band, i) => (
                <div key={band.freq} className="eq-col">
                  <span className="eq-db">
                    {eqGains[i] > 0 ? `+${eqGains[i].toFixed(0)}` : eqGains[i].toFixed(0)}
                  </span>
                  <div className="eq-track-wrap">
                    <input
                      type="range"
                      min="-12"
                      max="12"
                      step="0.5"
                      disabled={!hasHtmlAudio}
                      value={eqGains[i] || 0}
                      onChange={(e) => onEqBandChange(i, parseFloat(e.target.value))}
                      className="eq-vslider"
                      aria-label={`${band.label} EQ band`}
                    />
                  </div>
                  <span className="eq-freq">{band.label}</span>
                  <span className="eq-name">{band.name}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Concert Reverb & Key / Pitch */}
          <section className={`studio-card ${!hasHtmlAudio ? 'is-dim' : ''}`}>
            <div className="sc-row-head">
              <span className="sc-label">Stage Reverb / Hall</span>
              <span className="mono-val">{Math.round((reverbMix / 0.65) * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="0.65"
              step="0.02"
              disabled={!hasHtmlAudio}
              value={reverbMix}
              onChange={(e) => onReverbChange(parseFloat(e.target.value))}
              className="studio-slider"
            />

            <div className="sc-row-head" style={{ marginTop: 14 }}>
              <span className="sc-label">Key / Tape Pitch Shift</span>
              <span className="mono-val">
                {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
              </span>
            </div>
            <div className="studio-quick-row">
              {[-3, -2, -1, 0, 1, 2, 3].map((st) => (
                <button
                  key={st}
                  type="button"
                  disabled={!hasHtmlAudio}
                  className={`chip-mini ${pitchSemitones === st ? 'active' : ''}`}
                  onClick={() => onPitchChange(st)}
                >
                  {st > 0 ? `+${st}` : st}
                </button>
              ))}
            </div>
            <p className="studio-hint">Uses analog tape-style pitch scaling (`preservesPitch = false`).</p>
          </section>

          {/* A-B Loop Practice */}
          <section className="studio-card">
            <div className="sc-row-head">
              <span className="sc-label"><Repeat size={13} /> A–B Practice Loop</span>
              <span className="mono-val">
                {loopA !== null ? formatTime(loopA) : '—'} → {loopB !== null ? formatTime(loopB) : '—'}
              </span>
            </div>
            <div className="studio-quick-row">
              <button
                type="button"
                className={`chip-mini ${loopA !== null ? 'active' : ''}`}
                onClick={() => onSetLoopA(currentSec)}
              >
                Set A ({formatTime(currentSec)})
              </button>
              <button
                type="button"
                className={`chip-mini ${loopB !== null ? 'active' : ''}`}
                onClick={() => onSetLoopB(currentSec)}
                disabled={loopA === null}
              >
                Set B
              </button>
              {(loopA !== null || loopB !== null) && (
                <button type="button" className="chip-mini" onClick={onClearLoop}>
                  Clear Loop
                </button>
              )}
            </div>
            <p className="studio-hint">Shortcuts: <kbd>A</kbd> mark start · <kbd>B</kbd> mark end &amp; repeat chorus.</p>
          </section>

          {/* Local Opt-In Vocal Pitch Monitor */}
          <section className="studio-card">
            <div className="sc-row-head">
              <span className="sc-label"><Mic size={13} /> Live Vocal Pitch Tuner</span>
              <button
                type="button"
                className={`chip-mini ${micOn ? 'active' : ''}`}
                onClick={toggleMic}
              >
                {micOn ? <><MicOff size={12} /> Stop Mic</> : <><Mic size={12} /> Enable Mic</>}
              </button>
            </div>
            {micOn ? (
              <div className="tuner-box">
                <div className={`tuner-note ${inTune ? 'in-tune' : ''}`}>
                  {reading.label}
                  <span className="tuner-hz">{reading.active ? `${reading.hz} Hz` : 'Sing a note…'}</span>
                </div>
                <div className="tuner-meter">
                  <div className="tuner-center" />
                  <div
                    className={`tuner-needle ${inTune ? 'in-tune' : ''}`}
                    style={{ left: `${centsPct}%`, opacity: reading.active ? 1 : 0.25 }}
                  />
                </div>
                <div className="tuner-scale">
                  <span>−50¢</span>
                  <span>{reading.active ? `${reading.cents > 0 ? '+' : ''}${reading.cents}¢` : '100% local'}</span>
                  <span>+50¢</span>
                </div>
              </div>
            ) : (
              <p className="studio-hint">100% local Web Audio pitch detection — zero recording or upload.</p>
            )}
            {micErr && <p className="studio-err">{micErr}</p>}
          </section>
        </div>
      </aside>
    </>
  );
}
