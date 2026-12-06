import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Upload,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api.js';

export default function SettingsModal({ open, settings, updateInfo, onClose, onSaved, onLibraryRestored, onUpdateChecked }) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [model, setModel] = useState(settings?.model || 'gemini-3.5-flash-lite');
  const [customLang, setCustomLang] = useState(settings?.customLang || 'ar');
  const [subtitleBackdrop, setSubtitleBackdrop] = useState(settings?.subtitleBackdrop || 'subtle');
  const [fontScale, setFontScale] = useState(settings?.fontScale || 1.0);
  const [useCoverPalette, setUseCoverPalette] = useState(settings?.useCoverPalette !== false);
  const [reducedMotion, setReducedMotion] = useState(Boolean(settings?.reducedMotion));

  const [testing, setTesting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingUpd, setCheckingUpd] = useState(false);
  const [netInfo, setNetInfo] = useState(null);
  const [status, setStatus] = useState(null);
  const restoreInputRef = useRef(null);

  useEffect(() => {
    if (open && settings) {
      setApiKeyInput('');
      setModel(settings.model || 'gemini-3.5-flash-lite');
      setCustomLang(settings.customLang || 'ar');
      setSubtitleBackdrop(settings.subtitleBackdrop || 'subtle');
      setFontScale(settings.fontScale || 1.0);
      setUseCoverPalette(settings.useCoverPalette !== false);
      setReducedMotion(Boolean(settings.reducedMotion));
      setStatus(null);
      api.networkInfo().then(setNetInfo).catch(() => {});
    }
  }, [open, settings]);

  if (!open) return null;

  const handlePasteKey = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setStatus({ ok: false, message: 'Clipboard is empty.' });
        return;
      }
      setApiKeyInput(text);
      setStatus({ ok: true, message: 'Pasted API key — click Save & Test Key to verify.' });
    } catch {
      setStatus({ ok: false, message: 'Clipboard access blocked — press Ctrl+V inside the box.' });
    }
  };

  const handleSave = async (andTest = false) => {
    setSaving(true);
    setStatus(null);
    try {
      const patch = {
        model,
        customLang,
        subtitleBackdrop,
        fontScale,
        useCoverPalette,
        reducedMotion,
      };
      if (apiKeyInput.trim()) {
        patch.apiKey = apiKeyInput.trim();
      }
      const updated = await api.saveSettings(patch);
      onSaved(updated);
      setApiKeyInput('');

      if (andTest) {
        setTesting(true);
        const testRes = await api.testApiKey(patch.apiKey || '__KEEP__', model);
        setStatus({ ok: testRes.ok, message: testRes.message });
      } else {
        setStatus({ ok: true, message: 'Settings saved locally.' });
      }
    } catch (err) {
      setStatus({ ok: false, message: err.message });
    } finally {
      setSaving(false);
      setTesting(false);
    }
  };

  const handleImportExtKey = async () => {
    setImporting(true);
    setStatus(null);
    try {
      const res = await api.importExtensionKey();
      if (res.settings) onSaved(res.settings);
      setStatus({ ok: true, message: res.message });
    } catch (err) {
      setStatus({ ok: false, message: err.message });
    } finally {
      setImporting(false);
    }
  };

  const handleClearKey = async () => {
    const updated = await api.saveSettings({ apiKey: '' });
    onSaved(updated);
    setApiKeyInput('');
    setStatus({ ok: true, message: 'Saved API key cleared.' });
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await api.restoreBackup(parsed);
      onLibraryRestored?.(res);
      setStatus({
        ok: true,
        message: `Backup restored: +${res.added} new, ${res.updated} updated (${res.total} tracks, ${res.playlists} playlists).`,
      });
    } catch (err) {
      setStatus({ ok: false, message: err?.message || 'Could not restore backup file.' });
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpd(true);
    try {
      const info = await api.checkUpdate(true);
      onUpdateChecked?.(info);
      setStatus({
        ok: info.ok !== false,
        message: info.hasUpdate
          ? `Update available: ${info.latestTag} (installed v${info.currentVersion})`
          : info.ok === false
            ? info.error || 'Could not check GitHub Releases.'
            : `LyricStage is up to date (${info.latestTag}).`,
      });
    } catch (err) {
      setStatus({ ok: false, message: err?.message || 'Update check failed.' });
    } finally {
      setCheckingUpd(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <h2>Settings · LyricStage v2.0</h2>
            <p className="modal-sub">BYOK Gemini engine, backups, phone LAN remote &amp; updates</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-section">
            <div className="label-row">
              <label className="field-label" htmlFor="ls-api-key">
                <KeyRound size={13} style={{ marginRight: 6, verticalAlign: '-2px' }} />
                Gemini API Key (Stored strictly on your device)
              </label>
              {settings?.hasApiKey && (
                <span className="key-badge">
                  Active ({settings.apiKeySource === 'env' ? 'env' : settings.apiKeyMasked})
                </span>
              )}
            </div>

            <div className="key-input-row">
              <input
                id="ls-api-key"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  settings?.hasApiKey
                    ? 'Saved — paste a new key only to replace it'
                    : 'Paste your Google AI Studio API key…'
                }
                autoComplete="off"
              />
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={handlePasteKey}
                title="Paste API key from clipboard"
              >
                <ClipboardPaste size={14} />
                Paste
              </button>
            </div>

            <div className="key-actions-row">
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={handleImportExtKey}
                disabled={importing}
              >
                {importing ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                Import from yt-karaoke-translator
              </button>
              {settings?.apiKeySource === 'saved' && (
                <button type="button" className="btn-ghost btn-xs" onClick={handleClearKey}>
                  Clear saved key
                </button>
              )}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-link"
                style={{ marginLeft: 'auto' }}
              >
                Get free key ↗
              </a>
            </div>
          </div>

          <div className="field-row-2">
            <div>
              <label className="field-label">Gemini Model</label>
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {(settings?.models || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Extra Translation Language</label>
              <select value={customLang} onChange={(e) => setCustomLang(e.target.value)}>
                {(settings?.languages || []).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} ({l.nativeName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-row-2">
            <div>
              <label className="field-label">Subtitle Overlay Backdrop</label>
              <select
                value={subtitleBackdrop}
                onChange={(e) => setSubtitleBackdrop(e.target.value)}
              >
                <option value="none">Clean (Text shadow only)</option>
                <option value="subtle">Frosted Glass</option>
                <option value="solid">Solid Dark Pill</option>
              </select>
            </div>
            <div>
              <label className="field-label">Lyric Font Scale ({Math.round(fontScale * 100)}%)</label>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.05"
                value={fontScale}
                onChange={(e) => setFontScale(parseFloat(e.target.value))}
                style={{ width: '100%', marginTop: 10 }}
              />
            </div>
          </div>

          <div className="check-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={useCoverPalette}
                onChange={(e) => setUseCoverPalette(e.target.checked)}
              />
              <span>Automatically blend album cover colors into the song&apos;s mood theme</span>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(e) => setReducedMotion(e.target.checked)}
              />
              <span>Reduced background motion (disable floating particles)</span>
            </label>
          </div>

          {/* Privacy-safe Backup, Phone LAN Remote & Self-Update */}
          <div className="field-row-2">
            <div className="settings-mini-box">
              <div className="shortcuts-title">Library Backup (No API key)</div>
              <div className="key-actions-row">
                <a href={api.backupUrl()} download className="btn-ghost btn-xs">
                  <Download size={13} /> Export JSON
                </a>
                <button
                  type="button"
                  className="btn-ghost btn-xs"
                  onClick={() => restoreInputRef.current?.click()}
                >
                  <Upload size={13} /> Restore JSON
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleRestoreFile}
                />
              </div>
            </div>

            <div className="settings-mini-box">
              <div className="shortcuts-title">GitHub Releases Updater</div>
              <div className="key-actions-row">
                <button
                  type="button"
                  className="btn-ghost btn-xs"
                  disabled={checkingUpd}
                  onClick={handleCheckUpdate}
                >
                  <RefreshCw size={12} className={checkingUpd ? 'spin' : ''} />
                  Check Updates
                </button>
                {updateInfo?.hasUpdate && (
                  <a
                    href={updateInfo.downloadUrl || updateInfo.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-accent btn-xs"
                  >
                    Get {updateInfo.latestTag} <ExternalLink size={11} />
                  </a>
                )}
              </div>
            </div>
          </div>

          {netInfo && (
            <div className="settings-mini-box">
              <div className="shortcuts-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Wifi size={12} />
                Phone Companion / LAN Stage ({netInfo.lanEnabled ? 'Active on Wi-Fi' : 'Localhost only'})
              </div>
              {netInfo.lanEnabled && netInfo.lanUrls?.length > 0 ? (
                <p className="studio-hint" style={{ margin: 0 }}>
                  Open on your phone (same Wi-Fi):{' '}
                  {netInfo.lanUrls.map((u) => (
                    <code key={u} style={{ marginRight: 8 }}>{u}</code>
                  ))}
                </p>
              ) : (
                <p className="studio-hint" style={{ margin: 0 }}>
                  Run <code>Launch LyricStage (Phone LAN).bat</code> (or set <code>LYRICSTAGE_LAN=1</code>) to open the synced karaoke stage &amp; remote on your phone over Wi-Fi.
                </p>
              )}
            </div>
          )}

          <div className="shortcuts-box">
            <div className="shortcuts-title">Keyboard Shortcuts</div>
            <div className="shortcuts-grid">
              <span><kbd>Ctrl K</kbd> Search &amp; Commands</span>
              <span><kbd>Space</kbd> Play / Pause</span>
              <span><kbd>←</kbd> <kbd>→</kbd> Seek ±5s</span>
              <span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> Orig / EN / Phonetic</span>
              <span><kbd>S</kbd> Stage / Subtitles</span>
              <span><kbd>E</kbd> Audio Studio / EQ</span>
              <span><kbd>V</kbd> Vocal Remover</span>
              <span><kbd>Q</kbd> Up-Next Queue</span>
              <span><kbd>A</kbd> <kbd>B</kbd> Loop Practice</span>
              <span><kbd>[</kbd> <kbd>]</kbd> Sync ±100ms</span>
              <span><kbd>T</kbd> Tap-to-Sync</span>
              <span><kbd>F</kbd> Fullscreen · <kbd>M</kbd> Mute</span>
            </div>
          </div>

          {status && (
            <div className={`alert-banner ${status.ok ? 'alert-good' : 'alert-error'}`}>
              {status.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
              <span>{status.message}</span>
            </div>
          )}

          <div className="modal-foot">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={saving || testing}
              onClick={() => handleSave(true)}
            >
              {testing ? <Loader2 size={14} className="spin" /> : null}
              Save &amp; Test Key
            </button>
            <button
              type="button"
              className="btn-accent"
              disabled={saving || testing}
              onClick={() => handleSave(false)}
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
