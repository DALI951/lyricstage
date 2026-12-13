import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Music2,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';

function GoogleGIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export default function LoginGate({
  open,
  authStatus,
  syncEvent,
  canDismiss = true,
  onClose,
  onSignedIn,
}) {
  const [serverUrl, setServerUrl] = useState(authStatus?.serverUrl || '');
  const [email, setEmail] = useState(authStatus?.defaultEmail || '');
  const [password, setPassword] = useState('');
  const [directToken, setDirectToken] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(!authStatus?.serverUrl);
  const [useTokenMode, setUseTokenMode] = useState(false);

  const [busy, setBusy] = useState(false);
  const [waitingGoogle, setWaitingGoogle] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (!open) return;
    if (authStatus?.serverUrl) setServerUrl(authStatus.serverUrl);
    if (authStatus?.defaultEmail) setEmail(authStatus.defaultEmail);
    setShowAdvanced(!authStatus?.serverUrl);
    setError('');
    setInfo('');
    setWaitingGoogle(false);
  }, [open, authStatus?.serverUrl, authStatus?.defaultEmail]);

  useEffect(() => {
    if (!open || !syncEvent) return;
    if (syncEvent.phase === 'syncing') {
      setWaitingGoogle(false);
      setBusy(false);
      setError('');
      setInfo(syncEvent.message || 'Downloading your music & syncing Drive...');
    } else if (syncEvent.phase === 'ready') {
      setWaitingGoogle(false);
      setBusy(false);
      setError('');
      setInfo(syncEvent.message || 'Everything is synced and ready!');
    } else if (syncEvent.phase === 'error') {
      setWaitingGoogle(false);
      setBusy(false);
      setError(syncEvent.error || 'Sign-in or sync failed.');
    }
  }, [open, syncEvent]);

  if (!open) return null;

  const googleEnabled = Boolean(authStatus?.serverConfig?.googleEnabled);
  const isSyncing = syncEvent?.phase === 'syncing';
  const isReady = syncEvent?.phase === 'ready';

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api.startGoogleAuth({ serverUrl, email });
      if (!res?.authUrl) throw new Error('No Google sign-in URL returned.');
      setWaitingGoogle(true);
      setInfo('Finish signing in with Google in your browser window — LyricStage will connect automatically.');
      if (window.lyricStageDesktop?.openExternal) {
        window.lyricStageDesktop.openExternal(res.authUrl);
      } else {
        window.open(res.authUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setWaitingGoogle(false);
      setError(err?.message || 'Could not start Google Sign-In.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const payload = useTokenMode
        ? { serverUrl, email, token: directToken.trim() }
        : { serverUrl, email: email.trim(), password };
      const res = await api.loginWithAccount(payload);
      if (res?.ok) {
        setInfo('Connected! Downloading your songs, lyrics, cover art & Drive backup...');
        onSignedIn?.(res);
      }
    } catch (err) {
      setError(err?.message || 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-gate-backdrop" role="dialog" aria-modal="true" aria-label="Sign in to LyricStage">
      <div className="login-gate-card">
        {canDismiss && !isSyncing && (
          <button
            type="button"
            className="login-gate-close"
            onClick={onClose}
            aria-label="Close sign in"
          >
            <X size={18} />
          </button>
        )}

        <div className="login-gate-brand">
          <div className="login-gate-logo">
            <Music2 size={28} />
          </div>
          <div>
            <h2>Sign in to LyricStage</h2>
            <p>
              Connect your PHP cloud server &amp; Google Drive backup to automatically download all
              your music, lyrics, and settings.
            </p>
          </div>
        </div>

        {isSyncing || isReady ? (
          <div className="login-gate-sync-box">
            <div className="login-gate-sync-icon">
              {isReady ? <CheckCircle2 size={34} /> : <Loader2 size={34} className="spin" />}
            </div>
            <h3>{isReady ? 'Your Studio Is Ready!' : 'Syncing Your Music Library...'}</h3>
            <p>{info || 'Connecting to PHP server & downloading tracks...'}</p>
            {typeof syncEvent?.songsCount === 'number' && syncEvent.songsCount > 0 && (
              <div className="login-gate-pill">
                <Cloud size={14} /> {syncEvent.songsCount} songs synced
              </div>
            )}
            <button type="button" className="login-gate-primary" onClick={onClose}>
              {isReady ? 'Open LyricStage Studio' : 'Continue in Background'}
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="login-gate-google-btn"
              onClick={handleGoogleSignIn}
              disabled={busy || waitingGoogle}
            >
              {waitingGoogle ? <Loader2 size={18} className="spin" /> : <GoogleGIcon />}
              <span>
                {waitingGoogle
                  ? 'Waiting for Google Sign-In...'
                  : 'Continue with Google'}
              </span>
            </button>

            {!googleEnabled && (
              <div className="login-gate-hint">
                <ShieldCheck size={14} />
                <span>
                  Zero-Firebase Google OAuth is ready on your PHP server — add a free Google
                  Desktop Client ID in Settings anytime, or sign in right now with your account
                  password below.
                </span>
              </div>
            )}

            <div className="login-gate-divider">
              <span>or sign in with your account</span>
            </div>

            <form className="login-gate-form" onSubmit={handlePasswordSubmit}>
              <label className="login-gate-field">
                <span>
                  <Mail size={13} /> Account Email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </label>

              {!useTokenMode ? (
                <label className="login-gate-field">
                  <span>
                    <Lock size={13} /> LyricStage Password
                  </span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your LyricStage account password"
                    required
                  />
                </label>
              ) : (
                <label className="login-gate-field">
                  <span>
                    <KeyRound size={13} /> PHP Server API Token
                  </span>
                  <input
                    type="password"
                    value={directToken}
                    onChange={(e) => setDirectToken(e.target.value)}
                    placeholder="lsdb_..."
                    required
                  />
                </label>
              )}

              <button
                type="submit"
                className="login-gate-primary"
                disabled={busy || waitingGoogle}
              >
                {busy ? <Loader2 size={16} className="spin" /> : <Cloud size={16} />}
                <span>{busy ? 'Connecting & Downloading...' : 'Sign In & Sync Everything'}</span>
              </button>
            </form>

            {error && <div className="login-gate-error">{error}</div>}
            {info && !error && <div className="login-gate-info">{info}</div>}

            <div className="login-gate-footer">
              <button
                type="button"
                className="login-gate-link"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                Server &amp; Token Options
              </button>
            </div>

            {canDismiss && (
              <button
                type="button"
                className="btn-ghost"
                style={{ marginTop: 12, width: '100%', justifyContent: 'center' }}
                onClick={onClose}
              >
                Continue Offline (Local Only — no account needed)
              </button>
            )}

            {showAdvanced && (
              <div className="login-gate-advanced">
                <label className="login-gate-field">
                  <span>
                    <Server size={13} /> PHP Cloud Server URL
                  </span>
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://your-server.example.com/lyricstage/api.php"
                  />
                </label>
                <label className="login-gate-toggle">
                  <input
                    type="checkbox"
                    checked={useTokenMode}
                    onChange={(e) => setUseTokenMode(e.target.checked)}
                  />
                  <span>Sign in with raw PHP Server API Token instead of password</span>
                </label>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
