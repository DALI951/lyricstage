const statusPill = document.getElementById('status-pill');
const trackKind = document.getElementById('track-kind');
const trackTitle = document.getElementById('track-title');
const trackUrl = document.getElementById('track-url');
const sendBtn = document.getElementById('send-btn');
const feedback = document.getElementById('feedback');
const optDedupe = document.getElementById('opt-dedupe');
const optAutoSync = document.getElementById('opt-autosync');
const optOpen = document.getElementById('opt-open');
const optSkipCc = document.getElementById('opt-skipcc');
const serverInput = document.getElementById('server-url');
const openBtn = document.getElementById('open-btn');
const npBox = document.getElementById('now-playing');
const npTitle = document.getElementById('np-title');
const npPrev = document.getElementById('np-prev');
const npPlay = document.getElementById('np-play');
const npNext = document.getElementById('np-next');

const plSub = document.getElementById('pl-sub');
const plMax = document.getElementById('pl-max');
const plBtn = document.getElementById('pl-btn');
const plProgress = document.getElementById('pl-progress');
const plAdded = document.getElementById('pl-added');
const plSkipped = document.getElementById('pl-skipped');
const plFailed = document.getElementById('pl-failed');
const plStatus = document.getElementById('pl-status');
const plLog = document.getElementById('pl-log');

let activeTab = null;
let currentTrack = null;
let playlistCtx = null;
let serverOnline = false;
let currentJob = null;

async function refreshNowPlaying(urlOverride) {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_REMOTE_STATE', serverUrl: urlOverride });
    const st = res?.state;
    if (res?.ok && st && st.title) {
      npBox.hidden = false;
      npTitle.textContent = st.artist ? `${st.title} · ${st.artist}` : st.title;
      npPlay.textContent = st.isPlaying ? '⏸' : '▶';
    } else {
      npBox.hidden = true;
    }
  } catch {
    npBox.hidden = true;
  }
}

function showFeedback(text, kind = 'ok') {
  feedback.hidden = false;
  feedback.textContent = text;
  feedback.className = `feedback ${kind}`;
}

function detectFromTabUrl(tab) {
  const url = tab?.url || '';
  if (/^https?:\/\/(?:www\.|music\.)?youtube\.com\/(?:watch\?.*v=|shorts\/)/i.test(url)) {
    return {
      kind: 'youtube',
      url,
      titleHint: (tab.title || '').replace(/\s*-\s*YouTube(?:\s+Music)?\s*$/i, '').trim(),
      artistHint: '',
    };
  }
  if (/^https?:\/\/(?:www\.|app\.)?suno\.(?:com|ai)\/(?:song|s)\//i.test(url)) {
    return {
      kind: 'suno',
      url,
      titleHint: (tab.title || '').replace(/\s*\|\s*Suno\s*$/i, '').trim(),
      artistHint: '',
    };
  }
  return null;
}

function renderPlaylistUI() {
  const running = Boolean(currentJob?.running);
  const hasHistory = Boolean(
    currentJob && ((currentJob.processed || 0) > 0 || running || currentJob.statusText)
  );

  if (running) {
    plBtn.textContent = 'Stop Extracting Playlist';
    plBtn.className = 'btn-playlist stop';
    plBtn.disabled = false;
    plMax.disabled = true;
  } else {
    plBtn.className = 'btn-playlist';
    plMax.disabled = false;
    if (playlistCtx?.total > 1) {
      plBtn.textContent = `Extract Playing Playlist (${playlistCtx.index || 1}/${playlistCtx.total})`;
    } else {
      plBtn.textContent = 'Extract Playing Playlist (Auto-Next)';
    }
    plBtn.disabled = !serverOnline || !currentTrack || !(playlistCtx?.hasPlaylist || playlistCtx?.canGoNext);
  }

  if (running) {
    plSub.textContent = currentJob.currentTitle
      ? `Now: ${currentJob.currentTitle}`
      : 'Walking playlist automatically…';
  } else if (playlistCtx?.hasPlaylist || playlistCtx?.canGoNext) {
    plSub.textContent =
      playlistCtx.total > 1
        ? `Playlist ready (${playlistCtx.total} tracks) — skips exact & similar duplicates`
        : 'Queue / Next detected — walks Next → Next and skips duplicates';
  } else if (currentTrack) {
    plSub.textContent = 'Open a YouTube, YouTube Music, or Suno playlist to auto-walk Next';
  } else {
    plSub.textContent = 'Walks Next → Next and skips songs already in library';
  }

  if (hasHistory) {
    plProgress.hidden = false;
    plAdded.textContent = `+${currentJob.added || 0} added`;
    plSkipped.textContent = `↷${currentJob.skipped || 0} skipped`;
    const failCount = currentJob.failed || 0;
    plFailed.hidden = failCount === 0;
    plFailed.textContent = `✗${failCount} failed`;
    plStatus.textContent = currentJob.statusText || (running ? 'Extracting…' : 'Done');

    plLog.textContent = '';
    for (const entry of (currentJob.recentLog || []).slice(0, 6)) {
      const li = document.createElement('li');
      li.className = `pl-log-item ${entry.status || ''}`;
      const icon = entry.status === 'added' ? '✓' : entry.status === 'skipped' ? '↷' : '✗';
      const strong = document.createElement('strong');
      strong.textContent = `${icon} ${entry.title || 'Track'}`;
      const detail = document.createElement('span');
      detail.textContent = entry.detail || '';
      li.append(strong, detail);
      plLog.appendChild(li);
    }
  } else {
    plProgress.hidden = true;
  }
}

async function refreshHealth(urlOverride) {
  const res = await chrome.runtime.sendMessage({ type: 'CHECK_SERVER', serverUrl: urlOverride });
  serverOnline = Boolean(res?.ok);
  if (serverOnline) {
    statusPill.textContent = `PC Online · v${res.version || '2.8'}`;
    statusPill.className = 'pill online';
    await refreshNowPlaying(urlOverride);
  } else {
    statusPill.textContent = 'PC Offline';
    statusPill.className = 'pill offline';
    npBox.hidden = true;
  }
  sendBtn.disabled = !currentTrack || !serverOnline || Boolean(currentJob?.running);
  renderPlaylistUI();
}

async function init() {
  const prefs = await chrome.storage.local.get({
    serverUrl: 'http://127.0.0.1:4785',
    autoSync: true,
    autoOpenTab: true,
    skipYtCaptions: false,
    skipDuplicates: true,
    playlistMaxSongs: 50,
    playlistJob: null,
  });
  serverInput.value = prefs.serverUrl;
  optDedupe.checked = prefs.skipDuplicates !== false;
  optAutoSync.checked = Boolean(prefs.autoSync);
  optOpen.checked = Boolean(prefs.autoOpenTab);
  optSkipCc.checked = Boolean(prefs.skipYtCaptions);
  plMax.value = String(prefs.playlistMaxSongs ?? 50);
  currentJob = prefs.playlistJob || null;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;
  if (tab?.id) {
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_TRACK' });
      if (resp?.track) currentTrack = resp.track;
      if (resp?.playlist) playlistCtx = resp.playlist;
    } catch {
      currentTrack = detectFromTabUrl(tab);
    }
  }
  if (!currentTrack && tab) currentTrack = detectFromTabUrl(tab);

  if (currentTrack) {
    trackKind.textContent = currentTrack.kind === 'suno' ? 'Suno AI Track Detected' : 'YouTube Track Detected';
    trackTitle.textContent = currentTrack.artistHint
      ? `${currentTrack.titleHint || currentTrack.url} · ${currentTrack.artistHint}`
      : currentTrack.titleHint || currentTrack.url;
    trackUrl.textContent = currentTrack.url;
    sendBtn.textContent =
      currentTrack.kind === 'suno'
        ? 'Download MP3, AI-Sync & Send'
        : 'Download Audio, Lyrics & Send';
  } else {
    trackKind.textContent = 'No Supported Page';
    trackTitle.textContent = 'Open a YouTube, YouTube Music, or Suno song/playlist page.';
    trackUrl.textContent = tab?.url || '';
  }

  renderPlaylistUI();
  await refreshHealth(prefs.serverUrl);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.playlistJob) {
    currentJob = changes.playlistJob.newValue || null;
    sendBtn.disabled = !currentTrack || !serverOnline || Boolean(currentJob?.running);
    renderPlaylistUI();
  }
});

optDedupe.addEventListener('change', () => chrome.storage.local.set({ skipDuplicates: optDedupe.checked }));
optAutoSync.addEventListener('change', () => chrome.storage.local.set({ autoSync: optAutoSync.checked }));
optOpen.addEventListener('change', () => chrome.storage.local.set({ autoOpenTab: optOpen.checked }));
optSkipCc.addEventListener('change', () => chrome.storage.local.set({ skipYtCaptions: optSkipCc.checked }));
plMax.addEventListener('change', () =>
  chrome.storage.local.set({ playlistMaxSongs: Number(plMax.value || 0) })
);

let urlTimer;
serverInput.addEventListener('input', () => {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(async () => {
    const clean = serverInput.value.trim().replace(/\/+$/, '') || 'http://127.0.0.1:4785';
    await chrome.storage.local.set({ serverUrl: clean });
    await refreshHealth(clean);
  }, 450);
});

openBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_LYRICSTAGE' });
});

async function sendRemote(command) {
  await chrome.runtime.sendMessage({
    type: 'SEND_REMOTE_CMD',
    command,
    serverUrl: serverInput.value.trim(),
  });
  setTimeout(() => refreshNowPlaying(serverInput.value.trim()), 260);
}
npPrev?.addEventListener('click', () => sendRemote('prev'));
npPlay?.addEventListener('click', () => sendRemote('togglePlay'));
npNext?.addEventListener('click', () => sendRemote('next'));

sendBtn.addEventListener('click', async () => {
  if (!currentTrack) return;
  sendBtn.disabled = true;
  const orig = sendBtn.textContent;
  sendBtn.textContent =
    currentTrack.kind === 'suno' ? 'Checking & Syncing…' : 'Checking & Importing…';
  feedback.hidden = true;

  const res = await chrome.runtime.sendMessage({
    type: 'SEND_TO_LYRICSTAGE',
    payload: {
      ...currentTrack,
      autoSync: optAutoSync.checked,
      openTab: optOpen.checked,
      skipCaptions: optSkipCc.checked,
      skipDuplicate: optDedupe.checked,
    },
  });

  if (res?.ok && res.skippedDuplicate) {
    showFeedback(res.message || 'Already in your LyricStage library (skipped duplicate).', 'warn');
    sendBtn.textContent = '↷ Already in Library';
    sendBtn.disabled = false;
  } else if (res?.ok) {
    showFeedback(res.message || 'Sent to LyricStage!', 'ok');
    sendBtn.textContent = '✓ Sent!';
  } else {
    showFeedback(res?.error || 'Failed to send track.', 'err');
    sendBtn.textContent = orig;
    sendBtn.disabled = !serverOnline;
  }
});

plBtn.addEventListener('click', async () => {
  if (currentJob?.running) {
    plBtn.disabled = true;
    const targetTabId = currentJob.tabId || activeTab?.id;
    if (targetTabId) {
      try {
        await chrome.tabs.sendMessage(targetTabId, { type: 'STOP_PLAYLIST_EXTRACTION' });
        return;
      } catch {
        // Fallback: mark stopped in storage directly
      }
    }
    await chrome.storage.local.set({
      playlistJob: {
        ...currentJob,
        running: false,
        stopRequested: true,
        statusText: 'Stopped by user',
        finishedAt: Date.now(),
      },
    });
    return;
  }

  if (!activeTab?.id) {
    showFeedback('No active YouTube or Suno tab found.', 'err');
    return;
  }
  plBtn.disabled = true;
  feedback.hidden = true;
  try {
    const res = await chrome.tabs.sendMessage(activeTab.id, {
      type: 'START_PLAYLIST_EXTRACTION',
      options: {
        maxSongs: Number(plMax.value || 0),
        skipDuplicates: optDedupe.checked,
        autoSync: optAutoSync.checked,
        skipCaptions: optSkipCc.checked,
      },
    });
    if (!res?.ok) {
      showFeedback(res?.error || 'Could not start playlist extraction. Reload the page and try again.', 'err');
      renderPlaylistUI();
    }
  } catch {
    showFeedback('Reload this YouTube/Suno tab once so the updated extension can attach.', 'err');
    renderPlaylistUI();
  }
});

init();
