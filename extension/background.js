const DEFAULT_SERVER = 'http://127.0.0.1:4785';
const MAX_CAPTURE_BYTES = 44 * 1024 * 1024;
let activePlaylistAbort = null;

function createFetchSignal(timeoutMs, abortController = null) {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!abortController) return timeoutSig;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([abortController.signal, timeoutSig]);
  }
  return abortController.signal;
}

async function getPrefs() {
  const data = await chrome.storage.local.get({
    serverUrl: DEFAULT_SERVER,
    autoSync: true,
    skipYtCaptions: false,
    skipDuplicates: true,
    playlistMaxSongs: 50,
  });
  data.serverUrl = String(data.serverUrl || DEFAULT_SERVER).trim().replace(/\/+$/, '');
  return data;
}

function isValidAudioMagic(bytes) {
  if (!bytes || bytes.length < 12) return false;
  // MP4 / M4A (....ftyp)
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return true;
  // MP3 ID3
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  // MPEG frame sync
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0) return true;
  // OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return true;
  // RIFF WAVE
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return true;
  // fLaC
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return true;
  return false;
}

async function setBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text: String(text ?? '') });
    if (color) await chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    // ignore badge errors
  }
}

async function focusOrOpenLyricStage(serverUrl) {
  try {
    const tabs = await chrome.tabs.query({});
    const prefix = serverUrl.toLowerCase();
    const existing = tabs.find(
      (t) =>
        t.url &&
        (t.url.toLowerCase().startsWith(prefix) ||
          t.url.toLowerCase().startsWith('http://localhost:4785') ||
          t.url.toLowerCase().startsWith('http://127.0.0.1:4785'))
    );
    if (existing?.id) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId) await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
    await chrome.tabs.create({ url: serverUrl });
  } catch {
    // ignore tab errors
  }
}

async function tryFetchSunoAudioBlob(audioUrlHint) {
  if (!audioUrlHint || !audioUrlHint.startsWith('https://')) return null;
  if (audioUrlHint.includes('/api/forbidden') || audioUrlHint.includes('.m3u8')) return null;
  try {
    const res = await fetch(audioUrlHint, { credentials: 'include' });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_CAPTURE_BYTES) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 2048 || buf.byteLength > MAX_CAPTURE_BYTES) return null;
    const head = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));
    if (!isValidAudioMagic(head)) return null;
    const ct = (res.headers.get('content-type') || 'audio/mpeg').toLowerCase();
    const ext = ct.includes('mp4') || audioUrlHint.includes('.m4a') ? 'm4a' : ct.includes('wav') ? 'wav' : 'mp3';
    return { blob: new Blob([buf], { type: ct }), fileName: `suno.${ext}` };
  } catch {
    return null;
  }
}

async function checkServer(overrideUrl) {
  const prefs = await getPrefs();
  const base = (overrideUrl || prefs.serverUrl).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}`, serverUrl: base };
    const data = await res.json();
    return { ok: Boolean(data?.ok), ...data, serverUrl: base };
  } catch {
    return {
      ok: false,
      serverUrl: base,
      error: 'LyricStage is not running on PC. Open LyricStage first.',
    };
  }
}

async function checkDuplicateInLyricStage(payload) {
  const prefs = await getPrefs();
  const base = (payload?.serverUrl || prefs.serverUrl).replace(/\/+$/, '');
  const isPlaylist = Boolean(payload?.fromPlaylist);
  const ac = isPlaylist ? new AbortController() : null;
  if (ac) {
    activePlaylistAbort = ac;
  }
  try {
    const res = await fetch(`${base}/api/extension/check-duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: payload?.url || '',
        kind: payload?.kind || '',
        externalId: payload?.externalId || '',
        titleHint: payload?.titleHint || '',
        artistHint: payload?.artistHint || '',
      }),
      signal: createFetchSignal(5000, ac),
    });
    if (!res.ok) {
      return { ok: false, duplicate: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      duplicate: Boolean(data?.duplicate),
      match: data?.match || null,
    };
  } catch (err) {
    if (ac?.signal?.aborted) {
      return { ok: false, aborted: true, duplicate: false };
    }
    return {
      ok: false,
      duplicate: false,
      offline: true,
      error: err?.message || 'LyricStage server unreachable.',
    };
  } finally {
    if (ac && activePlaylistAbort === ac) activePlaylistAbort = null;
  }
}

async function sendTrackToLyricStage(payload) {
  const prefs = await getPrefs();
  const base = prefs.serverUrl;
  const url = String(payload?.url || '').trim();
  const fromPlaylist = Boolean(payload?.fromPlaylist);
  if (!url) return { ok: false, error: 'No YouTube or Suno URL detected on this tab.' };

  if (!fromPlaylist) await setBadge('...', '#ff6eb4');

  const ac = fromPlaylist ? new AbortController() : null;
  if (ac) activePlaylistAbort = ac;

  try {
    const health = await checkServer(base);
    if (ac?.signal?.aborted) return { ok: false, aborted: true };
    if (!health.ok) {
      if (!fromPlaylist) await setBadge('OFF', '#ef4444');
      return { ok: false, offline: true, error: health.error };
    }

    const isSuno = /^https?:\/\/(?:www\.|app\.)?suno\.(?:com|ai)\//i.test(url);
    const autoSync = payload.autoSync ?? prefs.autoSync;
    const skipCaptions = payload.skipCaptions ?? prefs.skipYtCaptions;
    const skipDuplicate = payload.skipDuplicate ?? prefs.skipDuplicates;

    let res;
    const captured = isSuno && payload.audioUrlHint ? await tryFetchSunoAudioBlob(payload.audioUrlHint) : null;
    if (ac?.signal?.aborted) return { ok: false, aborted: true };

    if (captured) {
      const fd = new FormData();
      fd.append('url', url);
      fd.append('autoSync', String(Boolean(autoSync)));
      fd.append('skipDuplicate', String(Boolean(skipDuplicate)));
      fd.append('fromPlaylist', String(Boolean(fromPlaylist)));
      if (payload.titleHint) fd.append('titleHint', payload.titleHint);
      if (payload.artistHint) fd.append('artistHint', payload.artistHint);
      if (payload.rawLyricsHint) fd.append('rawLyricsHint', payload.rawLyricsHint);
      if (payload.audioUrlHint) fd.append('audioUrlHint', payload.audioUrlHint);
      fd.append('audio', captured.blob, captured.fileName);
      res = await fetch(`${base}/api/extension/send`, {
        method: 'POST',
        body: fd,
        signal: createFetchSignal(70000, ac),
      });
    } else {
      res = await fetch(`${base}/api/extension/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          autoSync: Boolean(autoSync),
          skipCaptions: Boolean(skipCaptions),
          skipDuplicate: Boolean(skipDuplicate),
          fromPlaylist: Boolean(fromPlaylist),
          titleHint: payload.titleHint || '',
          artistHint: payload.artistHint || '',
          audioUrlHint: payload.audioUrlHint || '',
          rawLyricsHint: payload.rawLyricsHint || '',
        }),
        signal: createFetchSignal(70000, ac),
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (!fromPlaylist) await setBadge('ERR', '#ef4444');
      return { ok: false, error: data.error || `Server returned HTTP ${res.status}` };
    }

    if (data.skippedDuplicate) {
      if (!fromPlaylist) {
        await setBadge('DUP', '#f59e0b');
        try {
          await chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'Already in LyricStage',
            message: data.message || `Skipped duplicate “${payload.titleHint || 'track'}”.`,
          });
        } catch {
          // ignore notification error
        }
      }
      return { ok: true, skippedDuplicate: true, serverUrl: base, ...data };
    }

    const title = data.song?.title || payload.titleHint || 'Track';
    const summary =
      data.kind === 'suno'
        ? data.autoSyncing
          ? `Downloaded MP3 & syncing “${title}” with Gemini AI…`
          : data.audioDownloaded
            ? `“${title}” downloaded and ready in LyricStage!`
            : `Imported “${title}” (attach MP3 if audio was protected).`
        : data.fromYouTubeCaptions
          ? `“${title}” imported with ${data.cueCount} real YouTube subtitle lines!`
          : data.autoSyncing
            ? `“${title}” imported — scanning vocals with AI…`
            : `“${title}” imported into LyricStage!`;

    if (!fromPlaylist) {
      await setBadge('OK', '#10b981');
      try {
        await chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: 'Sent to LyricStage',
          message: summary,
        });
      } catch {
        // ignore notification error
      }
    }

    return { ok: true, message: summary, serverUrl: base, ...data };
  } catch (err) {
    if (ac?.signal?.aborted) {
      return { ok: false, aborted: true };
    }
    if (!fromPlaylist) await setBadge('ERR', '#ef4444');
    return { ok: false, error: err?.message || 'Could not reach LyricStage server.' };
  } finally {
    if (ac && activePlaylistAbort === ac) activePlaylistAbort = null;
  }
}

async function stopActivePlaylistJob() {
  // 1. Immediately cancel any in-flight HTTP download/check in <5ms
  try {
    activePlaylistAbort?.abort('stopped_by_user');
  } catch {
    // ignore
  }
  activePlaylistAbort = null;

  // 2. Immediately mark job stopped in storage so popup & floating pill reset at once
  let targetTabId = null;
  try {
    const { playlistJob } = await chrome.storage.local.get('playlistJob');
    if (playlistJob) {
      targetTabId = playlistJob.tabId || null;
      await chrome.storage.local.set({
        playlistJob: {
          ...playlistJob,
          running: false,
          stopRequested: true,
          statusText: 'Stopped by user',
          finishedAt: Date.now(),
        },
      });
    }
  } catch {
    // ignore
  }

  await setBadge('', '#10b981');

  // 3. Tell the extracting tab (and active YouTube/Suno tabs) to release media traps & halt synchronously
  const notifyIds = new Set();
  if (targetTabId) notifyIds.add(targetTabId);
  try {
    const activeTabs = await chrome.tabs.query({ active: true });
    for (const t of activeTabs) {
      if (t?.id) notifyIds.add(t.id);
    }
  } catch {
    // ignore
  }
  for (const tid of notifyIds) {
    try {
      await chrome.tabs.sendMessage(tid, { type: 'FORCE_STOP_PLAYLIST' });
    } catch {
      // ignore if tab navigated/closed or has no content script
    }
  }
  return { ok: true };
}

async function getRemoteState(overrideUrl) {
  const prefs = await getPrefs();
  const base = (overrideUrl || prefs.serverUrl).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/remote/state`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return { ok: true, ...data };
  } catch {
    return { ok: false };
  }
}

async function sendRemoteCommand(command, overrideUrl) {
  const prefs = await getPrefs();
  const base = (overrideUrl || prefs.serverUrl).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
      signal: AbortSignal.timeout(2500),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

chrome.commands?.onCommand?.addListener(async (command) => {
  if (command !== 'send-current-tab') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) return;
    let track = null;
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_TRACK' });
      track = resp?.track || null;
    } catch {
      if (/^https?:\/\/(?:www\.|music\.)?youtube\.com\/(?:watch\?.*v=|shorts\/)/i.test(tab.url)) {
        track = { kind: 'youtube', url: tab.url, titleHint: tab.title || '' };
      } else if (/^https?:\/\/(?:www\.|app\.)?suno\.(?:com|ai)\/(?:song|s)\//i.test(tab.url)) {
        track = { kind: 'suno', url: tab.url, titleHint: tab.title || '' };
      }
    }
    if (track) await sendTrackToLyricStage(track);
  } catch {
    // ignore
  }
});

// Clear stale playlist job if its tab closes
chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  try {
    const { playlistJob } = await chrome.storage.local.get('playlistJob');
    if (playlistJob?.running && playlistJob.tabId === closedTabId) {
      await chrome.storage.local.set({
        playlistJob: {
          ...playlistJob,
          running: false,
          stopRequested: true,
          statusText: 'Stopped (tab closed)',
          finishedAt: Date.now(),
        },
      });
      await setBadge('', '#10b981');
    }
  } catch {
    // ignore
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === 'GET_TAB_ID') {
        sendResponse({ ok: true, tabId: sender.tab?.id ?? null });
        return;
      }
      if (msg?.type === 'CHECK_SERVER') {
        sendResponse(await checkServer(msg.serverUrl));
        return;
      }
      if (msg?.type === 'CHECK_DUPLICATE') {
        sendResponse(await checkDuplicateInLyricStage(msg.payload || {}));
        return;
      }
      if (msg?.type === 'GET_REMOTE_STATE') {
        sendResponse(await getRemoteState(msg.serverUrl));
        return;
      }
      if (msg?.type === 'SEND_REMOTE_CMD') {
        sendResponse(await sendRemoteCommand(msg.command, msg.serverUrl));
        return;
      }
      if (msg?.type === 'SEND_TO_LYRICSTAGE') {
        sendResponse(await sendTrackToLyricStage(msg.payload || {}));
        return;
      }
      if (msg?.type === 'STOP_PLAYLIST_JOB') {
        sendResponse(await stopActivePlaylistJob());
        return;
      }
      if (msg?.type === 'SET_PLAYLIST_BADGE') {
        await setBadge(msg.text || '', msg.color || '#8b5cf6');
        sendResponse({ ok: true });
        return;
      }
      if (msg?.type === 'NOTIFY_PLAYLIST_DONE') {
        const added = Number(msg.added || 0);
        const skipped = Number(msg.skipped || 0);
        const failed = Number(msg.failed || 0);
        const reason = msg.reason || 'Playlist extraction finished';
        await setBadge(added > 0 ? `+${added}` : '', added > 0 ? '#10b981' : '#8b5cf6');
        try {
          await chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'LyricStage Playlist Extractor',
            message: `${reason} — Added ${added}, skipped ${skipped} duplicate${skipped === 1 ? '' : 's'}${failed > 0 ? `, ${failed} failed` : ''}.`,
          });
        } catch {
          // ignore notification error
        }
        sendResponse({ ok: true });
        return;
      }
      if (msg?.type === 'OPEN_LYRICSTAGE') {
        const prefs = await getPrefs();
        await focusOrOpenLyricStage(prefs.serverUrl);
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Extension error' });
    }
  })();
  return true;
});
