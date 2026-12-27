import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Music2, X } from 'lucide-react';
import { api } from '../lib/api.js';

/**
 * First-run gate for the Ayoub edition: the ONLY thing asked for is a Gemini API key.
 * Everything else (account, cloud, backups) is gone in this build.
 */
export default function ApiKeyGate({ open, hasKey, onClose, onSaved }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setKey('');
    setError('');
    setInfo('');
    const t = setTimeout(() => inputRef.current?.focus(), 120);
    return () => clearTimeout(t);
  }, [open]);

  if (!open) return null;

  const save = async (test) => {
    const trimmed = key.trim();
    if (!trimmed) {
      setError('Paste your Gemini API key first (it starts with AIza…).');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const updated = await api.saveSettings({ apiKey: trimmed, apiKeySource: 'saved' });
      if (test) {
        try {
          const res = await api.testApiKey(trimmed);
          if (res && res.ok === false) throw new Error(res.error || 'Google rejected this key.');
        } catch (e) {
          setBusy(false);
          setError(
            `${e?.message || 'Key test failed'} — saved anyway, you can fix it later in Settings.`
          );
          onSaved?.(updated);
          return;
        }
      }
      setBusy(false);
      setInfo('Key saved. Starting LyricStage…');
      onSaved?.(updated);
      setTimeout(() => onClose?.(), 420);
    } catch (e) {
      setBusy(false);
      setError(e?.message || 'Could not save the key.');
    }
  };

  return (
    <div className="login-gate-backdrop" role="dialog" aria-modal="true" aria-label="Set up LyricStage">
      <div className="login-gate-card">
        <button type="button" className="login-gate-close" onClick={() => onClose?.()} title="Skip for now">
          <X size={16} />
        </button>

        <div className="login-gate-brand">
          <div className="login-gate-logo">
            <Music2 size={26} />
          </div>
          <h2>Welcome to LyricStage</h2>
          <p>One step: paste your Gemini API key. Everything else is local — your songs, lyrics and songs you import stay on this PC.</p>
        </div>

        {hasKey ? (
          <div className="login-gate-sync-box">
            <div className="login-gate-sync-icon">
              <CheckCircle2 size={34} />
            </div>
            <div>
              <strong>API key already saved</strong>
              <div className="login-gate-hint">You can close this and start using LyricStage.</div>
            </div>
          </div>
        ) : null}

        <form
          className="login-gate-form"
          onSubmit={(e) => {
            e.preventDefault();
            save(true);
          }}
        >
          <label className="login-gate-field">
            <span>
              <KeyRound size={13} style={{ marginRight: 6, verticalAlign: '-2px' }} />
              Gemini API key (stored only on this device)
            </span>
            <input
              ref={inputRef}
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="AIza…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <button type="submit" className="login-gate-primary" disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
            Save &amp; Start
          </button>

          {error && <div className="login-gate-error">{error}</div>}
          {info && !error && <div className="login-gate-info">{info}</div>}
        </form>

        <div className="login-gate-footer">
          <a
            className="login-gate-link"
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
          >
            Get a free Gemini key ↗
          </a>
          <button type="button" className="login-gate-link" onClick={() => onClose?.()}>
            Skip — add it later
          </button>
        </div>
      </div>
    </div>
  );
}
