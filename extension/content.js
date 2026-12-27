(() => {
  const PILL_ID = 'ls-ext-pill';
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const YT_ID_RE = /(?:[?&]v=|\/shorts\/)([a-zA-Z0-9_-]{11})/;

  let lastUrl = '';
  let dismissedForUrl = '';
  let pillState = 'idle'; // 'idle' | 'busy' | 'ok' | 'dup' | 'err'
  let myTabId = null;
  let localWalkActive = false;
  let cachedJob = null;
  let stopSignal = false;
  let activeRunId = 0;
  let mediaTrapInstalled = false;
  let mediaTrapActive = false;

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function sleepCancelable(ms, runId) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (stopSignal || runId !== activeRunId) return false;
      await sleep(Math.min(110, end - Date.now()));
    }
    return !stopSignal && runId === activeRunId;
  }

  function isRunCancelled(runId) {
    return stopSignal || runId !== activeRunId;
  }

  // Immediately pause & silence all page <video>/<audio> elements while extracting a playlist
  // so YouTube / YouTube Music / Suno never play sound out loud on PC!
  function pauseAndSilencePageMedia() {
    try {
      const els = document.querySelectorAll('video, audio');
      for (const el of els) {
        if (!el.dataset.lsPrevMutedSaved) {
          el.dataset.lsPrevMutedSaved = '1';
          el.dataset.lsPrevMuted = el.muted ? '1' : '0';
        }
        el.muted = true;
        if (!el.paused) {
          try {
            el.pause();
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
  }

  function restorePageMediaMuteKeepingPaused() {
    try {
      const els = document.querySelectorAll('video, audio');
      for (const el of els) {
        if (!el.paused) {
          try {
            el.pause();
          } catch {
            // ignore
          }
        }
        if (el.dataset.lsPrevMutedSaved) {
          el.muted = el.dataset.lsPrevMuted === '1';
          delete el.dataset.lsPrevMutedSaved;
          delete el.dataset.lsPrevMuted;
        }
      }
    } catch {
      // ignore
    }
  }

  function onMediaAttemptPlay(ev) {
    if (!mediaTrapActive || stopSignal) return;
    const el = ev?.target;
    if (el && (el.tagName === 'VIDEO' || el.tagName === 'AUDIO')) {
      if (!el.dataset.lsPrevMutedSaved) {
        el.dataset.lsPrevMutedSaved = '1';
        el.dataset.lsPrevMuted = el.muted ? '1' : '0';
      }
      el.muted = true;
      try {
        el.pause();
      } catch {
        // ignore
      }
    }
  }

  function enableMediaAutoPauseTrap() {
    mediaTrapActive = true;
    pauseAndSilencePageMedia();
    if (!mediaTrapInstalled) {
      mediaTrapInstalled = true;
      document.addEventListener('play', onMediaAttemptPlay, true);
      document.addEventListener('playing', onMediaAttemptPlay, true);
      document.addEventListener('loadeddata', onMediaAttemptPlay, true);
      document.addEventListener('canplay', onMediaAttemptPlay, true);
    }
  }

  function disableMediaAutoPauseTrap() {
    mediaTrapActive = false;
    if (mediaTrapInstalled) {
      mediaTrapInstalled = false;
      document.removeEventListener('play', onMediaAttemptPlay, true);
      document.removeEventListener('playing', onMediaAttemptPlay, true);
      document.removeEventListener('loadeddata', onMediaAttemptPlay, true);
      document.removeEventListener('canplay', onMediaAttemptPlay, true);
    }
    restorePageMediaMuteKeepingPaused();
  }

  function cleanTitle(raw, suffixRe) {
    return String(raw || '')
      .replace(suffixRe, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function detectYouTubeTrack() {
    const href = window.location.href;
    const host = window.location.hostname.toLowerCase();
    const isYtMusic = host.startsWith('music.');

    if (isYtMusic) {
      const titleEl = document.querySelector('ytmusic-player-bar .title');
      const bylineEl = document.querySelector('ytmusic-player-bar .byline');
      const title = cleanTitle(titleEl?.textContent || '', /\s*-\s*YouTube\s+Music\s*$/i);
      const bylineText = String(bylineEl?.textContent || '').trim();
      const artist = bylineText.split(/[•·\n]/)[0]?.trim() || '';

      let vid = '';
      try {
        const u = new URL(href);
        vid = u.searchParams.get('v') || '';
      } catch {
        // ignore
      }
      if (!vid) {
        const link =
          document.querySelector('ytmusic-player-bar a.ytp-title-link[href*="v="]') ||
          document.querySelector('ytmusic-player-queue-item[selected] a[href*="v="]') ||
          document.querySelector('a.ytp-title-link[href*="v="]');
        const m = (link?.getAttribute('href') || link?.href || '').match(YT_ID_RE);
        if (m) vid = m[1];
      }
      if (!vid) {
        // Fallback: check movie_player video data link inside player
        const ytLink = document.querySelector('a[href*="watch?v="]');
        const m = (ytLink?.getAttribute('href') || '').match(YT_ID_RE);
        if (m && title) vid = m[1];
      }
      if (!vid) return null;

      return {
        kind: 'youtube',
        externalId: vid,
        url: `https://www.youtube.com/watch?v=${vid}`,
        titleHint: title,
        artistHint: artist,
        audioUrlHint: '',
        rawLyricsHint: '',
      };
    }

    try {
      const u = new URL(href);
      const isWatch = u.pathname === '/watch' && u.searchParams.get('v');
      const isShort = /^\/shorts\/[a-zA-Z0-9_-]{11}/.test(u.pathname);
      if (!isWatch && !isShort) return null;
      const vid = isWatch ? u.searchParams.get('v') : u.pathname.split('/')[2];

      const titleEl =
        document.querySelector('h1.ytd-watch-metadata yt-formatted-string') ||
        document.querySelector('ytd-watch-metadata h1') ||
        document.querySelector('meta[property="og:title"]');
      const artistEl =
        document.querySelector('#owner #channel-name a') ||
        document.querySelector('ytd-video-owner-renderer ytd-channel-name a') ||
        document.querySelector('#upload-info #channel-name a');

      const title = cleanTitle(
        titleEl?.textContent || titleEl?.getAttribute?.('content') || document.title || '',
        /\s*-\s*YouTube(?:\s+Music)?\s*$/i
      );
      const artist = String(artistEl?.textContent || '').replace(/\s+/g, ' ').trim();

      return {
        kind: 'youtube',
        externalId: vid,
        url: `https://www.youtube.com/watch?v=${vid}`,
        titleHint: title,
        artistHint: artist,
        audioUrlHint: '',
        rawLyricsHint: '',
      };
    } catch {
      return null;
    }
  }

  function findSunoAudioHint(targetUuid) {
    let audioUrlHint = '';
    const audios = Array.from(document.querySelectorAll('audio'));
    for (const a of audios) {
      const src = a.currentSrc || a.src || '';
      if (
        src.startsWith('https://') &&
        (src.includes('suno.ai') ||
          src.includes('suno.com') ||
          src.includes('cloudfront.net') ||
          src.includes('suno-cdn.com')) &&
        !src.includes('.m3u8') &&
        !src.includes('/api/forbidden')
      ) {
        if (targetUuid && src.toLowerCase().includes(targetUuid.toLowerCase())) {
          return src;
        }
        if (!audioUrlHint) audioUrlHint = src;
      }
    }
    return audioUrlHint;
  }

  function findSunoPlaybarContainer() {
    // Suno renders a fixed bottom audio playbar with /song/<uuid> link and playback controls
    const audioButtons = Array.from(
      document.querySelectorAll(
        'button[aria-label*="next" i], button[title*="next" i], button[aria-label*="pause" i], button[aria-label*="play" i]'
      )
    );
    for (const btn of audioButtons) {
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.top > window.innerHeight * 0.72) {
        let el = btn.parentElement;
        for (let depth = 0; depth < 7 && el && el !== document.body; depth++) {
          const r = el.getBoundingClientRect();
          if (r.width >= window.innerWidth * 0.5 && r.height <= 140) {
            return el;
          }
          el = el.parentElement;
        }
      }
    }
    return null;
  }

  function detectSunoTrack() {
    const href = window.location.href;
    try {
      const u = new URL(href);
      const isSongPath = /^\/(?:song|s)\/[^/]+/i.test(u.pathname);
      const pathUuid = u.pathname.match(UUID_RE)?.[0]?.toLowerCase() || '';

      // 1. Prefer the live bottom playbar track when listening to a Suno playlist/queue
      const playbar = findSunoPlaybarContainer();
      if (playbar) {
        const songLink = playbar.querySelector('a[href*="/song/"], a[href*="/s/"]');
        const linkHref = songLink?.href || '';
        const barUuid = linkHref.match(UUID_RE)?.[0]?.toLowerCase() || '';
        const audioHint = findSunoAudioHint(barUuid);
        const audioUuid = audioHint.match(UUID_RE)?.[0]?.toLowerCase() || '';
        const finalUuid = barUuid || audioUuid;

        if (finalUuid && (!isSongPath || finalUuid !== pathUuid)) {
          const barTitle = String(songLink?.textContent || '').replace(/\s+/g, ' ').trim();
          const creatorLink = playbar.querySelector('a[href*="/@"]');
          const barArtist = String(creatorLink?.textContent || '').replace(/\s+/g, ' ').trim();
          return {
            kind: 'suno',
            externalId: finalUuid,
            url: linkHref || `https://suno.com/song/${finalUuid}`,
            titleHint: barTitle || 'Suno Track',
            artistHint: barArtist,
            audioUrlHint: audioHint,
            rawLyricsHint: '',
          };
        }
      }

      // 2. Direct Suno song page (/song/<uuid> or /s/<short>)
      if (isSongPath || pathUuid) {
        const audioUrlHint = findSunoAudioHint(pathUuid);
        const titleEl =
          document.querySelector('h1') ||
          document.querySelector('meta[property="og:title"]');
        const creatorEl = document.querySelector('main a[href*="/@"], a[href*="/@"]');
        const title = cleanTitle(
          titleEl?.textContent || titleEl?.getAttribute?.('content') || document.title || '',
          /\s*\|\s*Suno\s*$/i
        );
        const artist = String(creatorEl?.textContent || '').replace(/\s+/g, ' ').trim();
        return {
          kind: 'suno',
          externalId: pathUuid,
          url: href,
          titleHint: title,
          artistHint: artist,
          audioUrlHint,
          rawLyricsHint: '',
        };
      }

      // 3. Fallback: active <audio> tag on a Suno playlist/library page
      const activeAudio = findSunoAudioHint('');
      const audioUuid = activeAudio.match(UUID_RE)?.[0]?.toLowerCase() || '';
      if (audioUuid) {
        const matchingLink = document.querySelector(`a[href*="${audioUuid}"]`);
        return {
          kind: 'suno',
          externalId: audioUuid,
          url: `https://suno.com/song/${audioUuid}`,
          titleHint: String(matchingLink?.textContent || '').replace(/\s+/g, ' ').trim() || 'Suno Track',
          artistHint: '',
          audioUrlHint: activeAudio,
          rawLyricsHint: '',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  function detectTrack() {
    const host = window.location.hostname.toLowerCase();
    if (host.includes('youtube.com')) return detectYouTubeTrack();
    if (host.includes('suno.com') || host.includes('suno.ai')) return detectSunoTrack();
    return null;
  }

  function findNextControls() {
    const host = window.location.hostname.toLowerCase();

    if (host.includes('youtube.com')) {
      const isYtMusic = host.startsWith('music.');
      if (isYtMusic) {
        const items = Array.from(document.querySelectorAll('ytmusic-player-queue-item'));
        const selIdx = items.findIndex((el) => el.hasAttribute('selected'));
        const nextBtn =
          document.querySelector('ytmusic-player-bar .next-button') ||
          document.querySelector('ytmusic-player-bar [aria-label*="Next" i]');
        const nextItem = selIdx >= 0 && selIdx + 1 < items.length ? items[selIdx + 1] : null;
        return {
          kind: 'youtube-music',
          hasPlaylist: items.length > 1 || Boolean(nextBtn),
          canGoNext: Boolean(nextItem || (nextBtn && !nextBtn.hasAttribute('disabled'))),
          index: selIdx >= 0 ? selIdx + 1 : 0,
          total: items.length || 0,
          nextItem,
          nextBtn,
        };
      }

      let hasListParam = false;
      try {
        hasListParam = Boolean(new URL(window.location.href).searchParams.get('list'));
      } catch {
        // ignore
      }

      const panelItems = Array.from(
        document.querySelectorAll('ytd-playlist-panel-renderer #playlist-items ytd-playlist-panel-video-renderer')
      );
      const selIdx = panelItems.findIndex((el) => el.hasAttribute('selected'));
      const nextPanelItem = selIdx >= 0 && selIdx + 1 < panelItems.length ? panelItems[selIdx + 1] : null;
      const indexMsg = document.querySelector('ytd-playlist-panel-renderer .index-message')?.textContent || '';
      const idxMatch = indexMsg.match(/(\d+)\s*\/\s*(\d+)/);
      const index = idxMatch ? Number(idxMatch[1]) : selIdx >= 0 ? selIdx + 1 : 0;
      const total = idxMatch ? Number(idxMatch[2]) : panelItems.length || 0;

      const nextBtn = document.querySelector('.ytp-next-button');
      const nextBtnHasHref = Boolean(nextBtn && (nextBtn.getAttribute('href') || nextBtn.tagName === 'BUTTON'));

      return {
        kind: 'youtube',
        hasPlaylist: hasListParam || panelItems.length > 1,
        // If inside a finite playlist panel and on the last item, stop instead of jumping into random autoplay!
        atFiniteEnd: panelItems.length > 1 && selIdx >= 0 && selIdx === panelItems.length - 1,
        canGoNext: Boolean(nextPanelItem || (!panelItems.length && nextBtnHasHref)),
        index,
        total,
        nextItem: nextPanelItem,
        nextBtn,
      };
    }

    if (host.includes('suno.com') || host.includes('suno.ai')) {
      const playbar = findSunoPlaybarContainer();
      const nextBtn =
        playbar?.querySelector('button[aria-label*="next" i], button[title*="next" i], [data-testid*="next" i]') ||
        document.querySelector('button[aria-label*="next track" i], button[aria-label*="next song" i]');

      // Also inspect visible playlist song rows on /playlist/ or library pages
      const curTrack = detectSunoTrack();
      const songLinks = Array.from(document.querySelectorAll('main a[href*="/song/"]')).filter((a) => {
        const href = a.getAttribute('href') || '';
        return UUID_RE.test(href);
      });
      const uniqueRows = [];
      const seenUuids = new Set();
      for (const a of songLinks) {
        const id = (a.getAttribute('href') || '').match(UUID_RE)?.[0]?.toLowerCase();
        if (!id || seenUuids.has(id)) continue;
        seenUuids.add(id);
        uniqueRows.push({ id, link: a });
      }
      const curIdx = curTrack?.externalId
        ? uniqueRows.findIndex((r) => r.id === curTrack.externalId.toLowerCase())
        : -1;
      const nextRow = curIdx >= 0 && curIdx + 1 < uniqueRows.length ? uniqueRows[curIdx + 1] : null;

      return {
        kind: 'suno',
        hasPlaylist: Boolean(nextBtn || uniqueRows.length > 1),
        atFiniteEnd: !nextBtn && uniqueRows.length > 1 && curIdx === uniqueRows.length - 1,
        canGoNext: Boolean((nextBtn && !nextBtn.disabled) || nextRow),
        index: curIdx >= 0 ? curIdx + 1 : 0,
        total: uniqueRows.length || 0,
        nextRow,
        nextBtn,
      };
    }

    return { kind: '', hasPlaylist: false, canGoNext: false, index: 0, total: 0 };
  }

  function collectDirectPagePlaylistTracks() {
    const host = window.location.hostname.toLowerCase();
    const pathName = window.location.pathname;
    const tracks = [];
    const seen = new Set();

    // 1. Dedicated YouTube playlist page (/playlist?list=...)
    if (host.includes('youtube.com') && pathName === '/playlist') {
      const rows = document.querySelectorAll('ytd-playlist-video-renderer');
      for (const row of rows) {
        const a = row.querySelector('a#video-title[href*="v="]');
        const href = a?.getAttribute('href') || '';
        const m = href.match(YT_ID_RE);
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        const title = String(a?.textContent || a?.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
        const channel = String(row.querySelector('#channel-name a, ytd-channel-name a')?.textContent || '').replace(/\s+/g, ' ').trim();
        tracks.push({
          kind: 'youtube',
          externalId: m[1],
          url: `https://www.youtube.com/watch?v=${m[1]}`,
          titleHint: title,
          artistHint: channel,
          audioUrlHint: '',
          rawLyricsHint: '',
        });
      }
      return tracks;
    }

    // 2. YouTube Music playlist page (/playlist?list=... or /browse/...)
    if (host.startsWith('music.youtube.com') && (pathName === '/playlist' || pathName.startsWith('/browse/'))) {
      const rows = document.querySelectorAll('ytmusic-responsive-list-item-renderer');
      for (const row of rows) {
        const a = row.querySelector('a[href*="watch?v="]');
        const href = a?.getAttribute('href') || '';
        const m = href.match(YT_ID_RE);
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        const title = String(a?.textContent || '').replace(/\s+/g, ' ').trim();
        const artistEl = row.querySelector('.secondary-flex-columns a, .secondary-flex-columns yt-formatted-string');
        const artist = String(artistEl?.textContent || '').split(/[•·]/)[0].trim();
        tracks.push({
          kind: 'youtube',
          externalId: m[1],
          url: `https://www.youtube.com/watch?v=${m[1]}`,
          titleHint: title,
          artistHint: artist,
          audioUrlHint: '',
          rawLyricsHint: '',
        });
      }
      return tracks;
    }

    // 3. Suno playlist page (/playlist/...) when not actively walking a playing song
    if ((host.includes('suno.com') || host.includes('suno.ai')) && pathName.startsWith('/playlist/')) {
      const links = document.querySelectorAll('main a[href*="/song/"]');
      for (const a of links) {
        const href = a.href || a.getAttribute('href') || '';
        const id = href.match(UUID_RE)?.[0]?.toLowerCase();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const title = String(a.textContent || '').replace(/\s+/g, ' ').trim();
        tracks.push({
          kind: 'suno',
          externalId: id,
          url: `https://suno.com/song/${id}`,
          titleHint: title || 'Suno Track',
          artistHint: '',
          audioUrlHint: '',
          rawLyricsHint: '',
        });
      }
      return tracks;
    }

    return tracks;
  }

  function detectPlaylistContext() {
    const info = findNextControls();
    const directTracks = collectDirectPagePlaylistTracks();
    const total = info.total || directTracks.length || 0;
    return {
      kind: info.kind || (directTracks[0]?.kind || ''),
      hasPlaylist: Boolean(info.hasPlaylist || directTracks.length > 0),
      canGoNext: Boolean(info.canGoNext || directTracks.length > 0),
      atFiniteEnd: Boolean(info.atFiniteEnd),
      index: info.index || 0,
      total,
      pageTracksCount: directTracks.length,
    };
  }

  function advanceToNextTrack() {
    const info = findNextControls();
    if (info.atFiniteEnd) return { moved: false, reason: 'Reached end of playlist' };

    // 1. YouTube playlist panel next item (stays strictly inside the playlist!)
    if (info.kind === 'youtube' && info.nextItem) {
      const anchor =
        info.nextItem.querySelector('a#wc-endpoint') ||
        info.nextItem.querySelector('a[href*="watch?v="]') ||
        info.nextItem;
      anchor.click();
      return { moved: true };
    }

    // 2. YouTube Music next queue item or Next button
    if (info.kind === 'youtube-music') {
      if (info.nextBtn && !info.nextBtn.hasAttribute('disabled')) {
        info.nextBtn.click();
        return { moved: true };
      }
      if (info.nextItem) {
        const playBtn = info.nextItem.querySelector('ytmusic-play-button-renderer') || info.nextItem;
        playBtn.click();
        return { moved: true };
      }
      return { moved: false, reason: 'No next track in YouTube Music queue' };
    }

    // 3. YouTube player Next button (Mix / queue / autoplay)
    if (info.kind === 'youtube' && info.nextBtn) {
      info.nextBtn.click();
      return { moved: true };
    }

    // 4. Suno player bar Next button or next playlist row
    if (info.kind === 'suno') {
      if (info.nextBtn && !info.nextBtn.disabled) {
        info.nextBtn.click();
        return { moved: true };
      }
      if (info.nextRow) {
        const container = info.nextRow.link.closest('[role="row"], li, article, div');
        const playBtn = container?.querySelector('button[aria-label*="play" i], button');
        if (playBtn) playBtn.click();
        else info.nextRow.link.click();
        return { moved: true };
      }
      return { moved: false, reason: 'Reached end of Suno playlist' };
    }

    return { moved: false, reason: 'No Next button found on this page' };
  }

  function makeTrackKey(track) {
    if (!track) return '';
    if (track.externalId) return `${track.kind}:${track.externalId.toLowerCase()}`;
    return `${track.kind}:${track.url.toLowerCase()}`;
  }

  async function ensureMyTabId() {
    if (myTabId !== null) return myTabId;
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_TAB_ID' });
      if (res?.tabId) myTabId = res.tabId;
    } catch {
      // ignore
    }
    return myTabId;
  }

  async function saveJob(job) {
    cachedJob = job;
    try {
      await chrome.storage.local.set({ playlistJob: job });
    } catch {
      // ignore
    }
    renderPill(detectTrack());
  }

  async function readJob() {
    try {
      const { playlistJob } = await chrome.storage.local.get('playlistJob');
      cachedJob = playlistJob || null;
      return cachedJob;
    } catch {
      return cachedJob;
    }
  }

  function appendLog(job, entry) {
    const next = [{ ...entry, at: Date.now() }, ...(job.recentLog || [])].slice(0, 12);
    return next;
  }

  async function waitForTrackChange(prevKey, prevTitle, runId) {
    const deadline = Date.now() + 11000;
    while (Date.now() < deadline) {
      if (isRunCancelled(runId)) return { stopped: true, track: null };
      pauseAndSilencePageMedia();
      const curJob = await readJob();
      if (isRunCancelled(runId) || !curJob?.running || curJob.stopRequested) {
        return { stopped: true, track: null };
      }
      const next = detectTrack();
      const nextKey = makeTrackKey(next);
      if (next && nextKey && nextKey !== prevKey) {
        // Wait for SPA title/channel DOM to settle while keeping media paused & silent!
        const titleDeadline = Date.now() + 3200;
        while (Date.now() < titleDeadline) {
          if (isRunCancelled(runId)) return { stopped: true, track: null };
          pauseAndSilencePageMedia();
          const checkJob = await readJob();
          if (isRunCancelled(runId) || !checkJob?.running || checkJob.stopRequested) {
            return { stopped: true, track: null };
          }
          const settled = detectTrack();
          if (settled && settled.titleHint && settled.titleHint !== prevTitle) {
            const ok = await sleepCancelable(480, runId);
            pauseAndSilencePageMedia();
            if (!ok) return { stopped: true, track: null };
            return { stopped: false, track: detectTrack() || settled };
          }
          const ok2 = await sleepCancelable(220, runId);
          if (!ok2) return { stopped: true, track: null };
        }
        const ok3 = await sleepCancelable(450, runId);
        pauseAndSilencePageMedia();
        if (!ok3) return { stopped: true, track: null };
        return { stopped: false, track: detectTrack() || next };
      }
      const ok4 = await sleepCancelable(260, runId);
      if (!ok4) return { stopped: true, track: null };
    }
    return { stopped: false, track: null };
  }

  async function runPlaylistWalkLoop(runId) {
    if (localWalkActive) return;
    localWalkActive = true;
    enableMediaAutoPauseTrap();

    try {
      let job = await readJob();
      const tabId = await ensureMyTabId();
      if (!job || !job.running || (job.tabId && tabId && job.tabId !== tabId)) {
        return;
      }

      while (true) {
        if (isRunCancelled(runId)) return;
        pauseAndSilencePageMedia();
        job = await readJob();
        if (isRunCancelled(runId) || !job || !job.running || job.stopRequested) {
          if (!stopSignal) await finishPlaylistJob(job, 'Stopped by user');
          return;
        }

        const track = detectTrack();
        if (!track) {
          await finishPlaylistJob(job, 'No playable song detected on page');
          return;
        }

        const trackKey = makeTrackKey(track);
        const visited = Array.isArray(job.visitedKeys) ? job.visitedKeys : [];

        if (visited.includes(trackKey)) {
          await finishPlaylistJob(job, 'Finished playlist (looped back to start)');
          return;
        }

        const ctx = detectPlaylistContext();
        const processedNum = (job.processed || 0) + 1;
        const stepRes = await processSinglePlaylistTrack(
          job,
          track,
          trackKey,
          visited,
          processedNum,
          ctx.total || 0,
          runId
        );
        job = stepRes.job;

        if (stepRes.stopped || isRunCancelled(runId)) {
          return;
        }
        if (stepRes.offline) {
          await finishPlaylistJob(job, 'Paused — LyricStage PC app went offline');
          return;
        }

        job = await readJob();
        if (isRunCancelled(runId) || !job?.running || job.stopRequested) {
          return;
        }
        if (job.maxSongs > 0 && (job.processed || 0) >= job.maxSongs) {
          await finishPlaylistJob(job, `Reached limit (${job.maxSongs} songs)`);
          return;
        }

        // Advance to Next song in the playlist while keeping media paused!
        job = {
          ...job,
          statusText: stepRes.failed ? 'Skipping to next track…' : 'Moving to next song…',
        };
        await saveJob(job);
        const okWait = await sleepCancelable(stepRes.skipped ? 420 : 700, runId);
        if (!okWait) return;

        job = await readJob();
        if (isRunCancelled(runId) || !job?.running || job.stopRequested) {
          return;
        }

        pauseAndSilencePageMedia();
        const step = advanceToNextTrack();
        if (!step.moved) {
          await finishPlaylistJob(job, step.reason || 'Reached end of playlist');
          return;
        }

        const waited = await waitForTrackChange(trackKey, track.titleHint, runId);
        if (waited.stopped || isRunCancelled(runId)) {
          return;
        }
        if (!waited.track) {
          await finishPlaylistJob(job, 'Reached end of playlist (no next track loaded)');
          return;
        }
      }
    } finally {
      localWalkActive = false;
      disableMediaAutoPauseTrap();
    }
  }

  async function finishPlaylistJob(job, reason) {
    const safeJob = job || cachedJob || {};
    const finalJob = {
      ...safeJob,
      running: false,
      stopRequested: false,
      statusText: reason,
      finishedAt: Date.now(),
    };
    await saveJob(finalJob);
    chrome.runtime
      .sendMessage({
        type: 'NOTIFY_PLAYLIST_DONE',
        added: finalJob.added || 0,
        skipped: finalJob.skipped || 0,
        failed: finalJob.failed || 0,
        reason,
      })
      .catch(() => {});
  }

  async function processSinglePlaylistTrack(job, track, trackKey, visited, processedNum, totalHint = 0, runId = activeRunId) {
    if (isRunCancelled(runId)) return { job, stopped: true };
    const displayTitle = track.titleHint || track.url;
    let nextJob = {
      ...job,
      currentTitle: displayTitle,
      playlistIndex: processedNum,
      playlistTotal: totalHint || job.playlistTotal || 0,
      statusText: `Checking “${displayTitle}”…`,
    };
    await saveJob(nextJob);
    chrome.runtime
      .sendMessage({ type: 'SET_PLAYLIST_BADGE', text: String(processedNum), color: '#8b5cf6' })
      .catch(() => {});

    // 1. Instant pre-check for exact OR fuzzy-similar song already in LyricStage library
    if (nextJob.skipDuplicates !== false) {
      const dupRes = await chrome.runtime.sendMessage({
        type: 'CHECK_DUPLICATE',
        payload: { ...track, fromPlaylist: true },
      });
      if (dupRes?.aborted || isRunCancelled(runId)) {
        return { job: nextJob, stopped: true };
      }
      if (dupRes?.offline) {
        return { job: nextJob, offline: true };
      }
      if (dupRes?.ok && dupRes.duplicate) {
        const matchTitle = dupRes.match?.title || 'existing song';
        const matchReason = dupRes.match?.reason || 'similar song';
        nextJob = {
          ...nextJob,
          processed: processedNum,
          skipped: (nextJob.skipped || 0) + 1,
          visitedKeys: [...visited, trackKey],
          statusText: `Skipped duplicate (matches “${matchTitle}”)`,
          recentLog: appendLog(nextJob, {
            status: 'skipped',
            title: displayTitle,
            detail: `Already in library as “${matchTitle}” (${matchReason})`,
          }),
        };
        await saveJob(nextJob);
        return { job: nextJob, skipped: true };
      }
    }

    // Check stop before sending
    const latestBeforeSend = await readJob();
    if (isRunCancelled(runId) || !latestBeforeSend?.running || latestBeforeSend.stopRequested) {
      return { job: latestBeforeSend, stopped: true };
    }

    // 2. Import song into LyricStage silently (NEVER opens another browser tab!)
    nextJob = {
      ...nextJob,
      statusText: `Adding “${displayTitle}” to LyricStage…`,
    };
    await saveJob(nextJob);

    const sendRes = await chrome.runtime.sendMessage({
      type: 'SEND_TO_LYRICSTAGE',
      payload: {
        ...track,
        autoSync: nextJob.autoSync !== false,
        skipCaptions: Boolean(nextJob.skipCaptions),
        skipDuplicate: nextJob.skipDuplicates !== false,
        fromPlaylist: true,
        openTab: false,
      },
    });

    if (sendRes?.aborted || isRunCancelled(runId)) {
      return { job: nextJob, stopped: true };
    }

    if (sendRes?.offline) {
      return { job: nextJob, offline: true };
    }

    if (sendRes?.ok && sendRes.skippedDuplicate) {
      const matchTitle = sendRes.duplicateOf?.title || 'existing song';
      nextJob = {
        ...nextJob,
        processed: processedNum,
        skipped: (nextJob.skipped || 0) + 1,
        visitedKeys: [...visited, trackKey],
        statusText: `Skipped duplicate (matches “${matchTitle}”)`,
        recentLog: appendLog(nextJob, {
          status: 'skipped',
          title: displayTitle,
          detail: sendRes.message || `Already in library as “${matchTitle}”`,
        }),
      };
      await saveJob(nextJob);
      return { job: nextJob, skipped: true };
    }

    if (sendRes?.ok) {
      const savedTitle = sendRes.song?.title || displayTitle;
      nextJob = {
        ...nextJob,
        processed: processedNum,
        added: (nextJob.added || 0) + 1,
        visitedKeys: [...visited, trackKey],
        statusText: `Added “${savedTitle}”`,
        recentLog: appendLog(nextJob, {
          status: 'added',
          title: savedTitle,
          detail: 'Imported to LyricStage',
        }),
      };
      await saveJob(nextJob);
      return { job: nextJob, added: true };
    }

    nextJob = {
      ...nextJob,
      processed: processedNum,
      failed: (nextJob.failed || 0) + 1,
      visitedKeys: [...visited, trackKey],
      statusText: `Failed: ${sendRes?.error || 'Could not import'}`,
      recentLog: appendLog(nextJob, {
        status: 'error',
        title: displayTitle,
        detail: sendRes?.error || 'Import failed',
      }),
    };
    await saveJob(nextJob);
    return { job: nextJob, failed: true };
  }

  async function runDirectPagePlaylistLoop(directTracks, runId) {
    if (localWalkActive) return;
    localWalkActive = true;
    enableMediaAutoPauseTrap();
    try {
      let job = await readJob();
      for (const track of directTracks) {
        if (isRunCancelled(runId)) return;
        job = await readJob();
        if (isRunCancelled(runId) || !job || !job.running || job.stopRequested) {
          return;
        }
        const trackKey = makeTrackKey(track);
        const visited = Array.isArray(job.visitedKeys) ? job.visitedKeys : [];
        if (visited.includes(trackKey)) continue;

        const processedNum = (job.processed || 0) + 1;
        const stepRes = await processSinglePlaylistTrack(
          job,
          track,
          trackKey,
          visited,
          processedNum,
          directTracks.length,
          runId
        );
        job = stepRes.job;
        if (stepRes.offline) {
          await finishPlaylistJob(job, 'Paused — LyricStage PC app went offline');
          return;
        }
        if (stepRes.stopped || isRunCancelled(runId)) {
          return;
        }
        if (job.maxSongs > 0 && (job.processed || 0) >= job.maxSongs) {
          await finishPlaylistJob(job, `Reached limit (${job.maxSongs} songs)`);
          return;
        }
        const ok = await sleepCancelable(stepRes.skipped ? 180 : 420, runId);
        if (!ok) return;
      }
      if (!isRunCancelled(runId)) {
        const doneJob = await readJob();
        await finishPlaylistJob(doneJob, `Finished playlist (${directTracks.length} tracks checked)`);
      }
    } finally {
      localWalkActive = false;
      disableMediaAutoPauseTrap();
    }
  }

  async function startPlaylistExtraction(options = {}) {
    const existing = await readJob();
    if (existing?.running && localWalkActive) {
      return { ok: false, error: 'Playlist extraction is already running.' };
    }
    const track = detectTrack();
    const directTracks = !track ? collectDirectPagePlaylistTracks() : [];
    if (!track && directTracks.length === 0) {
      return { ok: false, error: 'Open or play a YouTube, YouTube Music, or Suno playlist first.' };
    }
    stopSignal = false;
    activeRunId += 1;
    const runId = activeRunId;
    enableMediaAutoPauseTrap();

    const tabId = await ensureMyTabId();
    const prefs = await chrome.storage.local.get({
      autoSync: true,
      skipYtCaptions: false,
      skipDuplicates: true,
      playlistMaxSongs: 50,
    });

    const newJob = {
      running: true,
      stopRequested: false,
      tabId,
      startedAt: Date.now(),
      finishedAt: 0,
      added: 0,
      skipped: 0,
      failed: 0,
      processed: 0,
      maxSongs: Number(options.maxSongs ?? prefs.playlistMaxSongs ?? 50),
      skipDuplicates: options.skipDuplicates ?? prefs.skipDuplicates ?? true,
      autoSync: options.autoSync ?? prefs.autoSync ?? true,
      skipCaptions: options.skipCaptions ?? prefs.skipYtCaptions ?? false,
      currentTitle: track ? track.titleHint || track.url : directTracks[0].titleHint,
      playlistIndex: 0,
      playlistTotal: directTracks.length || 0,
      statusText: 'Paused playback — starting extraction…',
      visitedKeys: [],
      recentLog: [],
    };
    await saveJob(newJob);
    if (!track && directTracks.length > 0) {
      runDirectPagePlaylistLoop(directTracks, runId);
    } else {
      runPlaylistWalkLoop(runId);
    }
    return { ok: true, job: newJob };
  }

  async function stopPlaylistExtraction() {
    // Synchronous instant halt — cancels loop, unblocks sleeps, releases media trap immediately!
    stopSignal = true;
    activeRunId += 1;
    localWalkActive = false;
    disableMediaAutoPauseTrap();

    if (cachedJob) {
      cachedJob = {
        ...cachedJob,
        running: false,
        stopRequested: true,
        statusText: 'Stopped by user',
        finishedAt: Date.now(),
      };
    }
    renderPill(detectTrack());

    // Abort any in-flight background HTTP download/check and persist stopped state immediately
    try {
      await chrome.runtime.sendMessage({ type: 'STOP_PLAYLIST_JOB' });
    } catch {
      if (cachedJob) await saveJob(cachedJob);
    }
    return { ok: true };
  }

  function removePill() {
    const existing = document.getElementById(PILL_ID);
    if (existing) existing.remove();
  }

  function renderPill(track) {
    const isExtractingThisTab = Boolean(
      cachedJob?.running && (!cachedJob.tabId || !myTabId || cachedJob.tabId === myTabId)
    );
    const plCtx = detectPlaylistContext();
    const hasDirectPlaylistPage = !track && (plCtx.pageTracksCount || 0) > 0;

    if ((!track && !hasDirectPlaylistPage && !isExtractingThisTab) || (dismissedForUrl === window.location.href && !isExtractingThisTab)) {
      removePill();
      return;
    }

    let pill = document.getElementById(PILL_ID);
    if (!pill) {
      pill = document.createElement('div');
      pill.id = PILL_ID;

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'ls-main-btn';

      const dot = document.createElement('span');
      dot.className = 'ls-dot';

      const label = document.createElement('span');
      label.className = 'ls-label';

      mainBtn.append(dot, label);
      mainBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cachedJob?.running && (!cachedJob.tabId || !myTabId || cachedJob.tabId === myTabId)) {
          return;
        }
        const curT = detectTrack();
        if (!curT && collectDirectPagePlaylistTracks().length > 0) {
          startPlaylistExtraction();
          return;
        }
        handleSendClick();
      });

      const plBtn = document.createElement('button');
      plBtn.type = 'button';
      plBtn.className = 'ls-pl-btn';
      plBtn.title = 'Auto-walk playlist & import new songs (skips duplicates)';
      plBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cachedJob?.running) {
          stopPlaylistExtraction();
        } else {
          startPlaylistExtraction();
        }
      });

      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ls-close';
      close.textContent = '×';
      close.title = 'Hide button on this page';
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissedForUrl = window.location.href;
        removePill();
      });

      pill.append(mainBtn, plBtn, close);
      document.body.appendChild(pill);
    }

    const host = window.location.hostname.toLowerCase();
    const onSuno = track?.kind === 'suno' || host.includes('suno.com') || host.includes('suno.ai');
    const onYtMusic = host.startsWith('music.');
    pill.classList.toggle('ls-on-suno', onSuno || onYtMusic);
    pill.classList.toggle('ls-busy', pillState === 'busy' || isExtractingThisTab);
    pill.classList.toggle('ls-ok', !isExtractingThisTab && pillState === 'ok');
    pill.classList.toggle('ls-dup', !isExtractingThisTab && pillState === 'dup');
    pill.classList.toggle('ls-err', !isExtractingThisTab && pillState === 'err');
    pill.classList.toggle('ls-extracting', isExtractingThisTab);

    const labelEl = pill.querySelector('.ls-label');
    const plBtn = pill.querySelector('.ls-pl-btn');
    const closeBtn = pill.querySelector('.ls-close');

    if (isExtractingThisTab) {
      const added = cachedJob.added || 0;
      const skipped = cachedJob.skipped || 0;
      const processed = cachedJob.processed || 0;
      const shortStatus = String(cachedJob.statusText || 'Extracting playlist…').slice(0, 38);
      labelEl.textContent = `Playlist #${processed + 1} (+${added} · ↷${skipped}) · ${shortStatus}`;
      plBtn.hidden = false;
      plBtn.textContent = 'Stop';
      plBtn.classList.add('ls-pl-stop');
      closeBtn.hidden = true;
      return;
    }

    closeBtn.hidden = false;
    plBtn.classList.remove('ls-pl-stop');
    plBtn.hidden = hasDirectPlaylistPage || !(plCtx.hasPlaylist || plCtx.canGoNext);
    plBtn.textContent = plCtx.total > 1 ? `Playlist (${plCtx.total})` : 'Playlist';

    if (pillState === 'idle') {
      if (hasDirectPlaylistPage) {
        labelEl.textContent = `Extract Playlist (${plCtx.pageTracksCount})`;
      } else if (track) {
        labelEl.textContent =
          track.kind === 'suno' ? 'Send & Sync to LyricStage' : 'Send to LyricStage';
      }
    }
  }

  async function handleSendClick() {
    const pill = document.getElementById(PILL_ID);
    const labelEl = pill?.querySelector('.ls-label');
    if (pillState === 'busy') return;

    if (pillState === 'ok' || pillState === 'dup') {
      pillState = 'idle';
      renderPill(detectTrack());
      return;
    }

    const track = detectTrack();
    if (!track) return;

    pillState = 'busy';
    renderPill(track);
    if (labelEl) {
      labelEl.textContent =
        track.kind === 'suno' ? 'Checking & Syncing…' : 'Checking & Importing…';
    }

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SEND_TO_LYRICSTAGE',
        payload: track,
      });
      if (res?.ok && res.skippedDuplicate) {
        pillState = 'dup';
        renderPill(track);
        const matchName = res.duplicateOf?.title ? ` (“${res.duplicateOf.title.slice(0, 24)}”)` : '';
        if (labelEl) labelEl.textContent = `↷ Already in library${matchName}`;
        setTimeout(() => {
          if (pillState === 'dup') {
            pillState = 'idle';
            renderPill(detectTrack());
          }
        }, 7000);
      } else if (res?.ok) {
        pillState = 'ok';
        renderPill(track);
        if (labelEl) labelEl.textContent = '✓ Added to LyricStage';
        setTimeout(() => {
          if (pillState === 'ok') {
            pillState = 'idle';
            renderPill(detectTrack());
          }
        }, 6500);
      } else {
        pillState = 'err';
        renderPill(track);
        if (labelEl) labelEl.textContent = res?.error?.slice(0, 48) || 'LyricStage offline';
        setTimeout(() => {
          pillState = 'idle';
          renderPill(detectTrack());
        }, 5500);
      }
    } catch {
      pillState = 'err';
      renderPill(track);
      if (labelEl) labelEl.textContent = 'Reload page to reconnect';
    }
  }

  function refresh() {
    const href = window.location.href;
    if (href !== lastUrl) {
      lastUrl = href;
      if (pillState !== 'busy') pillState = 'idle';
    }
    const track = detectTrack();
    renderPill(track);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.playlistJob) {
      cachedJob = changes.playlistJob.newValue || null;
      if (!cachedJob?.running || cachedJob?.stopRequested) {
        stopSignal = true;
        activeRunId += 1;
        localWalkActive = false;
        disableMediaAutoPauseTrap();
      }
      renderPill(detectTrack());
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      if (msg?.type === 'GET_PAGE_TRACK') {
        sendResponse({
          track: detectTrack(),
          playlist: detectPlaylistContext(),
        });
        return;
      }
      if (msg?.type === 'START_PLAYLIST_EXTRACTION') {
        sendResponse(await startPlaylistExtraction(msg.options || {}));
        return;
      }
      if (msg?.type === 'STOP_PLAYLIST_EXTRACTION' || msg?.type === 'FORCE_STOP_PLAYLIST') {
        stopSignal = true;
        activeRunId += 1;
        localWalkActive = false;
        disableMediaAutoPauseTrap();
        if (cachedJob) {
          cachedJob = { ...cachedJob, running: false, stopRequested: true, statusText: 'Stopped by user' };
        }
        renderPill(detectTrack());
        if (msg?.type === 'STOP_PLAYLIST_EXTRACTION') {
          await chrome.runtime.sendMessage({ type: 'STOP_PLAYLIST_JOB' }).catch(() => {});
        }
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false });
    })();
    return true;
  });

  async function bootstrap() {
    await ensureMyTabId();
    const job = await readJob();
    refresh();
    // Auto-resume playlist extraction if the tab reloaded while walking a playlist
    if (job?.running && !job.stopRequested && job.tabId && myTabId && job.tabId === myTabId) {
      stopSignal = false;
      activeRunId += 1;
      const runId = activeRunId;
      enableMediaAutoPauseTrap();
      setTimeout(() => runPlaylistWalkLoop(runId), 850);
    }
  }

  window.addEventListener('yt-navigate-finish', refresh);
  window.addEventListener('popstate', refresh);
  setInterval(refresh, 1200);
  bootstrap();
})();
