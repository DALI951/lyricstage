import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  Captions,
  ChevronDown,
  Globe,
  Image as ImageIcon,
  Languages,
  Library,
  Loader2,
  PictureInPicture2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tv,
  Youtube,
  Link2,
  FileText,
} from 'lucide-react';
import { api } from './lib/api.js';
import { AudioReactiveEngine, EQ_PRESETS } from './lib/audio-engine.js';
import { buildEffectiveMood, extractCoverColors } from './lib/color-extract.js';
import { findActiveCueIndex, resolveTrackText } from './lib/karaoke.js';
import MoodStageCanvas from './components/MoodStageCanvas.jsx';
import KaraokeStage from './components/KaraokeStage.jsx';
import YouTubePlayer from './components/YouTubePlayer.jsx';
import PlayerDock from './components/PlayerDock.jsx';
import LibrarySidebar from './components/LibrarySidebar.jsx';
import MoodPopover from './components/MoodPopover.jsx';
import AddSongModal from './components/AddSongModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import EditSongModal from './components/EditSongModal.jsx';
import AudioStudioDrawer from './components/AudioStudioDrawer.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import InsightsModal from './components/InsightsModal.jsx';
import PosterModal from './components/PosterModal.jsx';
import CommandPalette from './components/CommandPalette.jsx';

const FALLBACK_MOOD = {
  id: 'dreamy',
  label: 'Dreamy Synth',
  tagline: 'Soft analog glow & tape haze',
  energy: 0.36,
  palette: {
    bgDeep: '#120814',
    bgMid: '#241029',
    bgOrb1: '#ff6eb4',
    bgOrb2: '#8b5cf6',
    bgOrb3: '#fda4af',
    surface: 'rgba(30, 14, 34, 0.56)',
    surfaceBorder: 'rgba(255, 182, 217, 0.18)',
    accent: '#ff8cc6',
    accentSoft: 'rgba(255, 140, 198, 0.24)',
    lit: '#ffb3db',
    litEdge: '#ffe6f3',
    unlit: 'rgba(255, 236, 246, 0.42)',
    glow: 'rgba(255, 122, 192, 0.62)',
    textPrimary: '#fff4fa',
    textMuted: 'rgba(255, 224, 240, 0.66)',
  },
  fonts: {
    display: '"Fraunces", Georgia, serif',
    lyrics: '"Plus Jakarta Sans", "Segoe UI", sans-serif',
    ui: '"Plus Jakarta Sans", "Segoe UI", sans-serif',
    displayStyle: 'italic',
    lyricWeight: 700,
    lyricTracking: '-0.015em',
  },
  stage: {
    particleMode: 'bokeh',
    visualizer: 'ribbon',
    motionSpeed: 0.45,
    lyricMotion: 'silk',
    artShape: 'rounded',
    vinylSheen: false,
    tapeGrain: 0.08,
    scanlines: 0.055,
    vignette: 0.58,
    blurAmount: 78,
  },
};

export default function App() {
  const [settings, setSettings] = useState(null);
  const [moodPresets, setMoodPresets] = useState([]);
  const [songs, setSongs] = useState([]);
  const [activeSong, setActiveSong] = useState(null);
  const [loadingInit, setLoadingInit] = useState(true);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewMode, setViewMode] = useState('stage'); // 'stage' | 'subtitle'
  const [focusMode, setFocusMode] = useState(false);
  const [primaryTrack, setPrimaryTrack] = useState('original'); // 'original' | 'english' | 'phonetic' | 'lang:<code>'
  const [secondaryTrack, setSecondaryTrack] = useState('none');
  const [subMenuOpen, setSubMenuOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [droppedFile, setDroppedFile] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [pulseEmbed, setPulseEmbed] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const pulseTimerRef = useRef(null);
  const quickAudioInputRef = useRef(null);
  const playRecordedRef = useRef(null);

  // Playlists, Queue, Shuffle & Repeat
  const [playlists, setPlaylists] = useState([]);
  const [activePlaylistId, setActivePlaylistId] = useState(null);
  const [queueIds, setQueueIds] = useState([]);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState('off'); // 'off' | 'all' | 'one'

  // Audio Studio DSP & A-B Loop
  const [vocalRemoval, setVocalRemoval] = useState(0);
  const [eqGains, setEqGains] = useState([0, 0, 0, 0, 0]);
  const [eqPreset, setEqPreset] = useState('flat');
  const [reverbMix, setReverbMix] = useState(0);
  const [pitchSemitones, setPitchSemitones] = useState(0);
  const [loopA, setLoopA] = useState(null);
  const [loopB, setLoopB] = useState(null);

  const [busyAction, setBusyAction] = useState(null); // 'sync' | 'english' | 'phonetic' | 'mood' | 'lang:...'
  const [toast, setToast] = useState(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Tap-to-Sync state
  const [tapSync, setTapSync] = useState({ active: false, nextIndex: 0, stamps: [] });

  // Cover-derived palette
  const [coverColors, setCoverColors] = useState(null);

  // Refs for 60fps smooth clock & Web Audio FFT
  const audioRef = useRef(null);
  const ytRef = useRef(null);
  const reactiveRef = useRef(null);
  const metricsRef = useRef({ bass: 0.08, mid: 0.08, energy: 0.08, bins: new Float32Array(32) });
  const ytClockRef = useRef({ lastPollPerf: 0, lastYtTime: 0 });
  const bpmClockRef = useRef({ lastPerf: 0, sec: 0 });
  const pipWindowRef = useRef(null);
  const toastTimerRef = useRef(null);
  const offsetTimerRef = useRef(null);

  if (!reactiveRef.current) {
    reactiveRef.current = new AudioReactiveEngine();
  }

  const showToast = useCallback((message, kind = 'info', durationMs = 3400) => {
    clearTimeout(toastTimerRef.current);
    setToast({ message, kind });
    if (durationMs > 0) {
      toastTimerRef.current = setTimeout(() => setToast(null), durationMs);
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    const { songs: list } = await api.listSongs();
    setSongs(list);
    return list;
  }, []);

  const selectSongById = useCallback(async (id, resetTrack = true) => {
    if (!id) return;
    // Pause previous playback cleanly
    if (audioRef.current) audioRef.current.pause();
    ytRef.current?.pause?.();
    setIsPlaying(false);
    setCurrentSec(0);
    bpmClockRef.current.sec = 0;
    ytClockRef.current = { lastPollPerf: 0, lastYtTime: 0 };
    setTapSync({ active: false, nextIndex: 0, stamps: [] });
    setLoopA(null);
    setLoopB(null);
    playRecordedRef.current = null;

    const { song } = await api.getSong(id);
    setActiveSong(song);
    setDurationSec(song.durationSec || 0);
    if (resetTrack) {
      setPrimaryTrack('original');
      setSecondaryTrack('none');
    }
    try {
      localStorage.setItem('lyricstage_last_song', id);
    } catch {
      // ignore
    }
  }, []);

  // Initial load
  useEffect(() => {
    (async () => {
      try {
        const [st, md, lib, pls] = await Promise.all([
          api.getSettings(),
          api.getMoods(),
          api.listSongs(),
          api.listPlaylists().catch(() => ({ playlists: [] })),
        ]);
        setSettings(st);
        setMoodPresets(md.moods || []);
        setSongs(lib.songs || []);
        setPlaylists(pls.playlists || []);
        setViewMode(st.defaultViewMode || 'stage');
        // Silent background self-update check
        api.checkUpdate(false).then((info) => {
          if (info?.ok) setUpdateInfo(info);
        }).catch(() => {});

        const savedId = (() => {
          try {
            return localStorage.getItem('lyricstage_last_song');
          } catch {
            return null;
          }
        })();
        const initial =
          (savedId && lib.songs?.find((s) => s.id === savedId)) || lib.songs?.[0] || null;
        if (initial) {
          const { song } = await api.getSong(initial.id);
          setActiveSong(song);
          setDurationSec(song.durationSec || 0);
        }
      } catch (err) {
        showToast(err.message || 'Could not connect to local server.', 'error', 6000);
      } finally {
        setLoadingInit(false);
      }
    })();
  }, [showToast]);

  // Collapse sidebar automatically on narrow screens
  useEffect(() => {
    if (window.innerWidth < 1100) setSidebarOpen(false);
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Sample cover-art colors when song cover changes
  useEffect(() => {
    let active = true;
    if (!activeSong?.coverUrl) {
      setCoverColors(null);
      return;
    }
    extractCoverColors(activeSong.coverUrl).then((colors) => {
      if (active) setCoverColors(colors);
    });
    return () => {
      active = false;
    };
  }, [activeSong?.coverUrl]);

  const effectiveMood = useMemo(() => {
    const base = activeSong?.mood || FALLBACK_MOOD;
    return buildEffectiveMood(base, coverColors, settings?.useCoverPalette !== false);
  }, [activeSong?.mood, coverColors, settings?.useCoverPalette]);

  // Apply dynamic CSS variables onto :root so the ENTIRE PC player adopts the song's soul!
  useEffect(() => {
    const m = effectiveMood || FALLBACK_MOOD;
    const r = document.documentElement.style;
    r.setProperty('--bg-deep', m.palette.bgDeep);
    r.setProperty('--bg-mid', m.palette.bgMid);
    r.setProperty('--orb-1', m.palette.bgOrb1);
    r.setProperty('--orb-2', m.palette.bgOrb2);
    r.setProperty('--orb-3', m.palette.bgOrb3);
    r.setProperty('--surface', m.palette.surface);
    r.setProperty('--surface-border', m.palette.surfaceBorder);
    r.setProperty('--accent', m.palette.accent);
    r.setProperty('--accent-soft', m.palette.accentSoft);
    r.setProperty('--lit', m.palette.lit);
    r.setProperty('--lit-edge', m.palette.litEdge || '#ffffff');
    r.setProperty('--unlit', m.palette.unlit);
    r.setProperty('--glow', m.palette.glow);
    r.setProperty('--text-primary', m.palette.textPrimary);
    r.setProperty('--text-muted', m.palette.textMuted);
    r.setProperty('--font-display', m.fonts.display);
    r.setProperty('--font-display-style', m.fonts.displayStyle || 'normal');
    r.setProperty('--font-lyrics', m.fonts.lyrics);
    r.setProperty('--font-ui', m.fonts.ui);
    r.setProperty('--lyric-weight', String(m.fonts.lyricWeight || 700));
    r.setProperty('--lyric-tracking', m.fonts.lyricTracking || '-0.015em');
  }, [effectiveMood]);

  // Sync volume/mute/speed/pitch + Web Audio Studio DSP params
  useEffect(() => {
    const pitchRatio = Math.pow(2, pitchSemitones / 12);
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
      audioRef.current.preservesPitch = pitchSemitones === 0;
      audioRef.current.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate * pitchRatio));
    }
    ytRef.current?.setVolume?.(volume);
    ytRef.current?.setMuted?.(muted);
    ytRef.current?.setPlaybackRate?.(playbackRate);
  }, [volume, muted, playbackRate, pitchSemitones, activeSong?.id]);

  useEffect(() => {
    reactiveRef.current.setVocalRemoval(vocalRemoval);
  }, [vocalRemoval]);

  useEffect(() => {
    reactiveRef.current.setEqGains(eqGains);
  }, [eqGains]);

  useEffect(() => {
    reactiveRef.current.setReverbMix(reverbMix);
  }, [reverbMix]);

  // Determine playback source type
  const isYouTube = activeSong?.source === 'youtube' && Boolean(activeSong?.youtubeId);
  const hasHtmlAudio = !isYouTube && Boolean(activeSong?.audioUrl);
  const isBpmOnly = Boolean(activeSong) && !isYouTube && !hasHtmlAudio;

  // Compute lyric clock in ms (incorporating user's live sync offset!)
  const nowMs = Math.max(0, currentSec * 1000 - (activeSong?.syncOffsetMs || 0));

  const { activeIdx, nextIdx } = useMemo(
    () => findActiveCueIndex(activeSong?.cues || [], nowMs),
    [activeSong?.cues, nowMs]
  );

  const activeCue = activeIdx >= 0 ? activeSong?.cues?.[activeIdx] : null;
  const currentIntensity = activeCue?.intensity || 'normal';

  // Master 60fps loop: advances time smoothly & feeds live FFT energy into Canvas stage + visualizer
  useEffect(() => {
    let rafId = 0;
    const tick = (perfNow) => {
      let tSec = currentSec;

      if (hasHtmlAudio && audioRef.current) {
        tSec = audioRef.current.currentTime || 0;
        if (isPlaying && loopA !== null && loopB !== null && loopB > loopA + 0.3 && tSec >= loopB) {
          audioRef.current.currentTime = loopA;
          tSec = loopA;
        }
        if (isPlaying) setCurrentSec(tSec);
      } else if (isYouTube && isPlaying && ytRef.current) {
        const ytT = ytRef.current.getCurrentTime();
        if (Math.abs(ytT - ytClockRef.current.lastYtTime) > 0.015) {
          ytClockRef.current.lastYtTime = ytT;
          ytClockRef.current.lastPollPerf = perfNow;
          tSec = ytT;
        } else if (ytClockRef.current.lastPollPerf > 0) {
          const dt = Math.min(0.35, (perfNow - ytClockRef.current.lastPollPerf) / 1000);
          tSec = ytClockRef.current.lastYtTime + dt * playbackRate;
        } else {
          tSec = ytT;
        }
        if (loopA !== null && loopB !== null && loopB > loopA + 0.3 && tSec >= loopB) {
          ytRef.current.seekTo(loopA);
          ytClockRef.current = { lastPollPerf: perfNow, lastYtTime: loopA };
          tSec = loopA;
        }
        setCurrentSec(tSec);
      } else if (isBpmOnly && isPlaying) {
        const dt = bpmClockRef.current.lastPerf
          ? Math.min(0.1, (perfNow - bpmClockRef.current.lastPerf) / 1000)
          : 0;
        bpmClockRef.current.lastPerf = perfNow;
        const maxDur = Math.max(10, durationSec || activeSong?.durationSec || 120);
        let nextT = bpmClockRef.current.sec + dt * playbackRate;
        if (loopA !== null && loopB !== null && loopB > loopA + 0.3 && nextT >= loopB) {
          nextT = loopA;
        }
        if (nextT >= maxDur) {
          bpmClockRef.current.sec = maxDur;
          setCurrentSec(maxDur);
          setIsPlaying(false);
        } else {
          bpmClockRef.current.sec = nextT;
          tSec = nextT;
          setCurrentSec(nextT);
        }
      } else {
        bpmClockRef.current.lastPerf = perfNow;
      }

      const boost =
        currentIntensity === 'peak'
          ? 1.25
          : currentIntensity === 'build'
            ? 1.1
            : currentIntensity === 'soft'
              ? 0.8
              : currentIntensity === 'whisper'
                ? 0.65
                : 1.0;

      metricsRef.current = reactiveRef.current.sample({
        isPlaying,
        hasLiveAudio: hasHtmlAudio,
        bpm: activeSong?.bpm || 96,
        timeSec: tSec,
        sectionBoost: boost,
      });

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasHtmlAudio, isYouTube, isBpmOnly, isPlaying, playbackRate, durationSec, activeSong?.bpm, activeSong?.durationSec, currentIntensity, loopA, loopB]);

  // Update floating Document Picture-in-Picture mini-lyrics window if open!
  useEffect(() => {
    const win = pipWindowRef.current;
    if (!win || win.closed) return;
    const pEl = win.document.getElementById('pip-primary');
    const sEl = win.document.getElementById('pip-secondary');
    const mEl = win.document.getElementById('pip-meta');
    if (!pEl) return;

    const pal = effectiveMood?.palette || FALLBACK_MOOD.palette;
    win.document.body.style.background = `radial-gradient(circle at 20% 20%, ${pal.bgOrb1}33, transparent 60%), ${pal.bgDeep}`;
    pEl.style.color = pal.lit;
    pEl.style.textShadow = `0 0 18px ${pal.glow}`;

    if (mEl) {
      mEl.textContent = activeSong
        ? `${activeSong.title}${activeCue?.section ? ` · ${activeCue.section}` : ''}`
        : 'LyricStage';
    }
    if (activeCue) {
      pEl.textContent = resolveTrackText(activeSong, activeCue, primaryTrack);
      const secTxt =
        secondaryTrack && secondaryTrack !== 'none' && secondaryTrack !== primaryTrack
          ? resolveTrackText(activeSong, activeCue, secondaryTrack)
          : '';
      if (sEl) {
        sEl.textContent = secTxt && secTxt !== pEl.textContent ? secTxt : '';
      }
    } else if (nextIdx >= 0 && activeSong?.cues?.[nextIdx]) {
      pEl.textContent = '♪  ·  ·  ·';
      if (sEl) sEl.textContent = `Next: ${resolveTrackText(activeSong, activeSong.cues[nextIdx], primaryTrack)}`;
    } else {
      pEl.textContent = '♪';
      if (sEl) sEl.textContent = '';
    }
  }, [activeSong, activeCue, nextIdx, primaryTrack, secondaryTrack, effectiveMood]);

  const triggerEmbedHint = useCallback(() => {
    clearTimeout(pulseTimerRef.current);
    setPulseEmbed(true);
    pulseTimerRef.current = setTimeout(() => setPulseEmbed(false), 2200);
    if (activeSong?.source === 'suno' && activeSong?.embedUrl) {
      showToast(
        'Lyric timer only (silent) — press ▶ in the Suno box for audio, or attach an MP3 for full sync.',
        'info',
        5200
      );
    } else {
      showToast('Lyric timer only (no audio file attached) — drop an MP3/WAV to hear sound.', 'info', 4500);
    }
  }, [activeSong?.source, activeSong?.embedUrl, showToast]);

  // Transport controls
  const togglePlay = useCallback(() => {
    if (!activeSong) return;
    if (hasHtmlAudio && audioRef.current) {
      reactiveRef.current.attach(audioRef.current);
      reactiveRef.current.resume();
      if (audioRef.current.paused) {
        audioRef.current.play().catch((err) => showToast(err.message, 'error'));
      } else {
        audioRef.current.pause();
      }
    } else if (isYouTube && ytRef.current) {
      if (isPlaying) ytRef.current.pause();
      else ytRef.current.play();
    } else if (isBpmOnly) {
      const starting = !isPlaying;
      if (starting && currentSec >= (durationSec || activeSong.durationSec || 0) - 0.3) {
        bpmClockRef.current.sec = 0;
        setCurrentSec(0);
      }
      bpmClockRef.current.lastPerf = performance.now();
      setIsPlaying(starting);
      if (starting) triggerEmbedHint();
    }
  }, [activeSong, hasHtmlAudio, isYouTube, isBpmOnly, isPlaying, currentSec, durationSec, showToast, triggerEmbedHint]);

  const seekToSec = useCallback(
    (sec) => {
      const clamped = Math.max(0, Math.min(durationSec || activeSong?.durationSec || 3600, sec));
      setCurrentSec(clamped);
      if (hasHtmlAudio && audioRef.current) {
        audioRef.current.currentTime = clamped;
      } else if (isYouTube && ytRef.current) {
        ytClockRef.current = { lastPollPerf: performance.now(), lastYtTime: clamped };
        ytRef.current.seekTo(clamped);
      } else if (isBpmOnly) {
        bpmClockRef.current.sec = clamped;
        bpmClockRef.current.lastPerf = performance.now();
      }
    },
    [durationSec, activeSong?.durationSec, hasHtmlAudio, isYouTube, isBpmOnly]
  );

  const seekToCueMs = useCallback(
    (cueStartMs) => {
      const targetSec = Math.max(0, (cueStartMs + (activeSong?.syncOffsetMs || 0)) / 1000);
      seekToSec(targetSec);
      if (!isPlaying) {
        if (hasHtmlAudio && audioRef.current) {
          reactiveRef.current.attach(audioRef.current);
          reactiveRef.current.resume();
          audioRef.current.play().catch(() => {});
        } else if (isYouTube && ytRef.current) {
          ytRef.current.play();
        } else if (isBpmOnly) {
          bpmClockRef.current.lastPerf = performance.now();
          setIsPlaying(true);
        }
      }
    },
    [activeSong?.syncOffsetMs, seekToSec, isPlaying, hasHtmlAudio, isYouTube, isBpmOnly]
  );

  const skipSec = useCallback(
    (delta) => seekToSec(currentSec + delta),
    [currentSec, seekToSec]
  );

  const activeSongListIdx = songs.findIndex((s) => s.id === activeSong?.id);
  const handlePrevSong = useCallback(() => {
    if (currentSec > 4) {
      seekToSec(0);
      return;
    }
    if (activeSongListIdx > 0) selectSongById(songs[activeSongListIdx - 1].id);
  }, [activeSongListIdx, songs, selectSongById, currentSec, seekToSec]);

  const handleNextSong = useCallback(
    async (autoPlay = false) => {
      let nextId = null;
      if (queueIds.length > 0) {
        nextId = queueIds[0];
        setQueueIds((prev) => prev.slice(1));
      } else if (shuffle && songs.length > 1) {
        const pool = songs.filter((s) => s.id !== activeSong?.id);
        nextId = pool[Math.floor(Math.random() * pool.length)]?.id || null;
      } else if (activeSongListIdx >= 0 && activeSongListIdx < songs.length - 1) {
        nextId = songs[activeSongListIdx + 1].id;
      } else if (repeatMode === 'all' && songs.length > 0) {
        nextId = songs[0].id;
      }
      if (!nextId) return;
      await selectSongById(nextId);
      if (autoPlay) {
        setTimeout(() => {
          if (audioRef.current && audioRef.current.src) {
            reactiveRef.current.attach(audioRef.current);
            reactiveRef.current.resume();
            audioRef.current.play().catch(() => {});
          }
        }, 120);
      }
    },
    [queueIds, shuffle, songs, activeSong?.id, activeSongListIdx, repeatMode, selectSongById]
  );

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one') {
      seekToSec(0);
      if (hasHtmlAudio && audioRef.current) {
        audioRef.current.play().catch(() => {});
      } else if (isYouTube && ytRef.current) {
        ytRef.current.play();
      }
      return;
    }
    if (queueIds.length > 0 || repeatMode === 'all' || shuffle || (activeSongListIdx >= 0 && activeSongListIdx < songs.length - 1)) {
      handleNextSong(true);
    } else {
      setIsPlaying(false);
    }
  }, [repeatMode, seekToSec, hasHtmlAudio, isYouTube, queueIds.length, shuffle, activeSongListIdx, songs.length, handleNextSong]);

  // OS Media Session API (hardware media keys + Windows flyout album art!)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !activeSong) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeSong.title || 'LyricStage',
        artist: activeSong.artist || 'LyricStage Karaoke',
        album: effectiveMood?.label || 'LyricStage v2.0',
        artwork: activeSong.coverUrl
          ? [{ src: new URL(activeSong.coverUrl, window.location.origin).href, sizes: '512x512' }]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', togglePlay);
      navigator.mediaSession.setActionHandler('pause', togglePlay);
      navigator.mediaSession.setActionHandler('previoustrack', handlePrevSong);
      navigator.mediaSession.setActionHandler('nexttrack', () => handleNextSong(true));
      navigator.mediaSession.setActionHandler('seekbackward', () => skipSec(-5));
      navigator.mediaSession.setActionHandler('seekforward', () => skipSec(5));
    } catch {
      // ignore unsupported MediaSession handlers
    }
  }, [activeSong, effectiveMood?.label, togglePlay, handlePrevSong, handleNextSong, skipSec]);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    }
  }, [isPlaying]);

  // Record play count once per track start
  useEffect(() => {
    if (isPlaying && activeSong?.id && playRecordedRef.current !== activeSong.id) {
      playRecordedRef.current = activeSong.id;
      api.recordPlay(activeSong.id).then((res) => {
        if (res?.song) {
          setSongs((prev) => prev.map((s) => (s.id === res.song.id ? { ...s, playCount: res.song.playCount } : s)));
        }
      }).catch(() => {});
    }
  }, [isPlaying, activeSong?.id]);

  // Playlists & Queue helpers
  const handleEnqueueSong = useCallback((s) => {
    setQueueIds((prev) => [...prev, s.id]);
    showToast(`Queued “${s.title}” next`, 'info', 1800);
  }, [showToast]);

  const handleCreatePlaylist = async (name) => {
    try {
      const res = await api.createPlaylist(name, effectiveMood?.palette?.accent || '#ff8cc6');
      setPlaylists(res.playlists || []);
      if (res.playlist) setActivePlaylistId(res.playlist.id);
      showToast(`Created playlist “${name}”`, 'good');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeletePlaylist = async (id, name) => {
    if (!window.confirm(`Delete playlist “${name}”? Songs remain in your library.`)) return;
    const res = await api.deletePlaylist(id);
    setPlaylists(res.playlists || []);
    if (activePlaylistId === id) setActivePlaylistId(null);
    showToast(`Deleted playlist “${name}”`, 'info');
  };

  const handleToggleSongPlaylist = async (playlistId, songId) => {
    const res = await api.toggleSongInPlaylist(playlistId, songId);
    setPlaylists(res.playlists || []);
    showToast(res.added ? 'Added to playlist' : 'Removed from playlist', 'info', 1600);
  };

  const handleImportSubtitles = async (file) => {
    if (!activeSong || !file) return;
    try {
      const res = await api.importSongSubtitles(activeSong.id, { file });
      setActiveSong(res.song);
      await refreshLibrary();
      showToast(`Imported ${res.cueCount} synced lines from ${file.name}!`, 'good');
    } catch (err) {
      showToast(err.message || 'Subtitle import failed.', 'error');
    }
  };

  const handleUpdateMoodStage = async (stagePatch) => {
    if (!activeSong) return;
    const base = activeSong.mood || effectiveMood || FALLBACK_MOOD;
    const nextMood = {
      ...base,
      stage: { ...(base.stage || {}), ...stagePatch },
    };
    const { song: updated } = await api.updateSong(activeSong.id, { mood: nextMood });
    setActiveSong(updated);
    await refreshLibrary();
  };

  const handleJumpToLyric = async (hit) => {
    if (!hit) return;
    if (activeSong?.id !== hit.songId) {
      await selectSongById(hit.songId, false);
    }
    if (hit.track && hit.track !== 'original') {
      setPrimaryTrack(hit.track);
    }
    setTimeout(() => seekToCueMs(hit.startMs || 0), 120);
  };

  const handlePaletteAction = (actionId) => {
    if (actionId === 'add') setAddOpen(true);
    else if (actionId === 'studio') setStudioOpen(true);
    else if (actionId === 'vocal') {
      setVocalRemoval((v) => {
        const next = v > 0.1 ? 0 : 1;
        showToast(next ? 'Vocal Remover: ON (100%)' : 'Vocal Remover: OFF', 'info', 1600);
        return next;
      });
    } else if (actionId === 'phonetic') ensureTrack('phonetic');
    else if (actionId === 'insights') setInsightsOpen(true);
    else if (actionId === 'poster') setPosterOpen(true);
    else if (actionId === 'queue') setQueueOpen(true);
    else if (actionId === 'tapsync') startTapSync();
  };

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  // AI Actions
  const runAiSync = useCallback(
    async (targetSong = activeSong) => {
      if (!targetSong) return;
      if (!settings?.hasApiKey) {
        showToast('Add your Gemini API key in Settings to run AI vocal sync.', 'error');
        setSettingsOpen(true);
        return;
      }
      setBusyAction('sync');
      showToast('Gemini is listening to the track for exact vocal timestamps…', 'info', 0);
      try {
        const { song: updated, meta } = await api.syncSong(targetSong.id);
        setActiveSong((cur) => (cur?.id === updated.id ? updated : cur));
        await refreshLibrary();
        const label =
          meta?.timingSource === 'ai-word'
            ? `Word-synced (${Math.round((meta.confidence || 0) * 100)}% match via ${meta.modelUsed})!`
            : `Lyrics synced via ${meta?.modelUsed || 'Gemini'}!`;
        showToast(label, 'good', 4200);
      } catch (err) {
        showToast(err.message || 'AI sync failed.', 'error', 5200);
      } finally {
        setBusyAction(null);
      }
    },
    [activeSong, settings?.hasApiKey, refreshLibrary, showToast]
  );

  const ensureTrack = useCallback(
    async (trackKey, { targetSong = activeSong, force = false, setAs = 'primary' } = {}) => {
      if (!targetSong) return;
      if (trackKey === 'original' || trackKey === 'none') {
        if (setAs === 'primary') setPrimaryTrack('original');
        else setSecondaryTrack(trackKey);
        return;
      }

      const cached = targetSong.tracks?.[trackKey];
      const cuesLen = targetSong.cues?.length || 0;
      if (!force && cached && cuesLen > 0 && Object.keys(cached).length >= cuesLen) {
        if (setAs === 'primary') setPrimaryTrack(trackKey);
        else setSecondaryTrack(trackKey);
        return;
      }

      if (cuesLen === 0) {
        showToast('No lyrics to transform yet — run AI Sync or paste lyrics first.', 'error');
        return;
      }

      if (!settings?.hasApiKey) {
        showToast('Add your Gemini API key in Settings for English & phonetic tracks.', 'error');
        setSettingsOpen(true);
        return;
      }

      const mode =
        trackKey === 'phonetic' ? 'phonetic' : trackKey === 'english' ? 'english' : 'translate';
      const targetLang = trackKey.startsWith('lang:') ? trackKey.slice(5) : 'en';
      const friendly =
        mode === 'phonetic'
          ? 'phonetic “Sounds Like” English'
          : mode === 'english'
            ? 'English translation'
            : `${targetLang.toUpperCase()} translation`;

      setBusyAction(trackKey);
      showToast(`Generating ${friendly}…`, 'info', 0);
      try {
        const { song: updated } = await api.transformSong(targetSong.id, {
          mode,
          targetLang,
          force,
        });
        setActiveSong((cur) => (cur?.id === updated.id ? updated : cur));
        if (setAs === 'primary') setPrimaryTrack(trackKey);
        else setSecondaryTrack(trackKey);
        await refreshLibrary();
        showToast(`${friendly[0].toUpperCase() + friendly.slice(1)} ready!`, 'good', 2800);
      } catch (err) {
        showToast(err.message || `Could not build ${friendly}.`, 'error', 5000);
      } finally {
        setBusyAction(null);
      }
    },
    [activeSong, settings?.hasApiKey, refreshLibrary, showToast]
  );

  const handleDesignAiMood = async () => {
    if (!activeSong) return;
    if (!settings?.hasApiKey) {
      setMoodOpen(false);
      setSettingsOpen(true);
      showToast('Add your Gemini API key to design bespoke AI themes.', 'error');
      return;
    }
    setBusyAction('mood');
    try {
      const { song: updated } = await api.designAiMood(activeSong.id);
      setActiveSong(updated);
      await refreshLibrary();
      setMoodOpen(false);
      showToast(`Applied AI mood: ${updated.mood?.label}`, 'good');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectMoodPreset = async (presetId) => {
    if (!activeSong) return;
    const { song: updated } = await api.updateSong(activeSong.id, { moodPresetId: presetId });
    setActiveSong(updated);
    await refreshLibrary();
  };

  // After importing a new song
  const handleSongImported = async (song, opts = {}) => {
    await refreshLibrary();
    setActiveSong(song);
    setDurationSec(song.durationSec || 0);
    setCurrentSec(0);
    setIsPlaying(false);
    setPrimaryTrack('original');
    setSecondaryTrack('none');
    if (opts.preferSubtitleMode) setViewMode('subtitle');
    try {
      localStorage.setItem('lyricstage_last_song', song.id);
    } catch {
      // ignore
    }
    showToast(`Imported “${song.title}”`, 'good');

    let latest = song;
    if (opts.autoSync) {
      await runAiSync(latest);
      try {
        latest = (await api.getSong(song.id)).song;
      } catch {
        // ignore
      }
    }
    if (opts.autoAiMood) {
      try {
        const m = await api.designAiMood(latest.id);
        latest = m.song;
        setActiveSong((c) => (c?.id === latest.id ? latest : c));
        await refreshLibrary();
      } catch {
        // ignore
      }
    }
    if (opts.autoEnglish) {
      await ensureTrack('english', { targetSong: latest, setAs: 'secondary' });
    }
    if (opts.autoPhonetic) {
      await ensureTrack('phonetic', { targetSong: latest, setAs: 'primary' });
    }
  };

  // Sync offset nudge with debounced persistence
  const persistOffset = useCallback((songId, nextOffset) => {
    clearTimeout(offsetTimerRef.current);
    offsetTimerRef.current = setTimeout(() => {
      api.updateSong(songId, { syncOffsetMs: nextOffset }).catch(() => {});
    }, 350);
  }, []);

  const adjustOffset = useCallback(
    (delta) => {
      if (!activeSong) return;
      const next = Math.max(-15000, Math.min(15000, (activeSong.syncOffsetMs || 0) + delta));
      setActiveSong((cur) => (cur ? { ...cur, syncOffsetMs: next } : cur));
      persistOffset(activeSong.id, next);
      showToast(`Sync offset: ${next > 0 ? '+' : ''}${next} ms`, 'info', 1400);
    },
    [activeSong, persistOffset, showToast]
  );

  const resetOffset = useCallback(() => {
    if (!activeSong) return;
    setActiveSong((cur) => (cur ? { ...cur, syncOffsetMs: 0 } : cur));
    persistOffset(activeSong.id, 0);
    showToast('Sync offset reset to 0 ms', 'info', 1400);
  }, [activeSong, persistOffset, showToast]);

  // Tap-to-Sync workflow
  const startTapSync = useCallback(() => {
    if (!activeSong?.cues?.length) return;
    setViewMode('stage');
    setTapSync({ active: true, nextIndex: 0, stamps: [] });
    seekToSec(0);
    showToast('Tap-to-Sync started — press ↓ or Enter as each line begins!', 'info', 4000);
  }, [activeSong?.cues?.length, seekToSec, showToast]);

  const stampTapLine = useCallback(() => {
    setTapSync((prev) => {
      if (!prev.active || !activeSong?.cues?.length) return prev;
      if (prev.nextIndex >= activeSong.cues.length) return prev;
      const stampedMs = Math.max(0, Math.round(currentSec * 1000));
      const stamps = [...prev.stamps, stampedMs];
      return { active: true, nextIndex: prev.nextIndex + 1, stamps };
    });
  }, [activeSong?.cues?.length, currentSec]);

  const undoTapLine = useCallback(() => {
    setTapSync((prev) => {
      if (!prev.active || prev.nextIndex <= 0) return prev;
      return { active: true, nextIndex: prev.nextIndex - 1, stamps: prev.stamps.slice(0, -1) };
    });
  }, []);

  const saveTapSync = useCallback(async () => {
    if (!activeSong || tapSync.stamps.length === 0) {
      setTapSync({ active: false, nextIndex: 0, stamps: [] });
    setLoopA(null);
    setLoopB(null);
    playRecordedRef.current = null;
      return;
    }
    const maxMs = Math.round((durationSec || activeSong.durationSec || 240) * 1000);
    const updatedCues = activeSong.cues.map((c, idx) => {
      if (idx >= tapSync.stamps.length) return c;
      const startMs = tapSync.stamps[idx];
      const nextStart =
        idx + 1 < tapSync.stamps.length
          ? tapSync.stamps[idx + 1]
          : idx + 1 < activeSong.cues.length
            ? Math.max(startMs + 2600, activeSong.cues[idx + 1].startMs)
            : Math.min(maxMs, startMs + 4200);
      const endMs = Math.max(startMs + 400, nextStart - 80);
      return {
        ...c,
        startMs,
        endMs,
        vocalStartMs: startMs,
        vocalEndMs: endMs,
        words: null,
        beats: null,
      };
    });
    const { song: saved } = await api.updateSong(activeSong.id, {
      cues: updatedCues,
      timingSource: 'manual',
      syncOffsetMs: 0,
    });
    setActiveSong(saved);
    setTapSync({ active: false, nextIndex: 0, stamps: [] });
    setLoopA(null);
    setLoopB(null);
    playRecordedRef.current = null;
    await refreshLibrary();
    showToast(`Saved timing for ${tapSync.stamps.length} lines!`, 'good');
  }, [activeSong, tapSync.stamps, durationSec, refreshLibrary, showToast]);

  const quickAttachAudio = useCallback(
    async (file) => {
      if (!file || !activeSong) return;
      setBusyAction('upload');
      showToast(`Attaching ${file.name}…`, 'info', 0);
      try {
        const { song: updated } = await api.uploadSongMedia(activeSong.id, { audioFile: file });
        setActiveSong(updated);
        setIsPlaying(false);
        setCurrentSec(0);
        await refreshLibrary();
        if (settings?.hasApiKey) {
          showToast('Audio attached! Syncing lyrics to vocals with Gemini AI…', 'good', 3000);
          await runAiSync(updated);
        } else {
          showToast('Audio attached! Press Play to listen.', 'good', 3800);
        }
      } catch (err) {
        showToast(err.message || 'Could not attach audio file.', 'error', 5000);
      } finally {
        setBusyAction(null);
      }
    },
    [activeSong, settings?.hasApiKey, refreshLibrary, runAiSync, showToast]
  );

  const openQuickAudioPicker = useCallback(() => {
    quickAudioInputRef.current?.click();
  }, []);

  // Delete / Favorite
  const handleDeleteSong = async (id, title) => {
    if (!window.confirm(`Delete “${title}” from your LyricStage library?`)) return;
    await api.deleteSong(id);
    const nextList = await refreshLibrary();
    if (activeSong?.id === id) {
      if (audioRef.current) audioRef.current.pause();
      setIsPlaying(false);
      if (nextList[0]) {
        await selectSongById(nextList[0].id);
      } else {
        setActiveSong(null);
      }
    }
    showToast(`Deleted “${title}”`, 'info');
  };

  const handleToggleFavorite = async (id, nextVal) => {
    const { song: updated } = await api.updateSong(id, { favorite: nextVal });
    if (activeSong?.id === id) setActiveSong(updated);
    setSongs((prev) => prev.map((s) => (s.id === id ? { ...s, favorite: nextVal } : s)));
  };

  // Fullscreen & Document Picture-in-Picture floating lyrics window!
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const openMiniLyrics = async () => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.focus();
      return;
    }
    try {
      let win;
      if ('documentPictureInPicture' in window) {
        win = await window.documentPictureInPicture.requestWindow({ width: 640, height: 158 });
      } else {
        win = window.open('', 'LyricStageMini', 'width=640,height=168,menubar=no,toolbar=no,location=no,status=no');
      }
      if (!win) {
        showToast('Popup blocked — allow popups for Mini Lyrics.', 'error');
        return;
      }
      win.document.title = 'LyricStage · Mini Karaoke';
      win.document.body.innerHTML = `
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            height: 100vh; display: flex; flex-direction: column; justify-content: center;
            align-items: center; text-align: center; padding: 14px 24px;
            font-family: "Plus Jakarta Sans", "Cairo", "Segoe UI", sans-serif;
            background: #120814; color: #fff; overflow: hidden; user-select: none;
          }
          #pip-meta { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.56; margin-bottom: 8px; }
          #pip-primary { font-size: clamp(20px, 4.2vw, 30px); font-weight: 800; line-height: 1.28; transition: color .15s; }
          #pip-secondary { font-size: clamp(13px, 2.4vw, 17px); opacity: 0.78; margin-top: 6px; line-height: 1.3; }
        </style>
        <div id="pip-meta">LyricStage</div>
        <div id="pip-primary">♪</div>
        <div id="pip-secondary"></div>
      `;
      pipWindowRef.current = win;
    } catch (err) {
      showToast(err.message || 'Mini Lyrics not supported in this browser.', 'error');
    }
  };

  // Global keyboard shortcuts (including Ctrl+K universal search & studio hotkeys!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) {
        return;
      }
      if (addOpen || settingsOpen || editOpen || insightsOpen || posterOpen || paletteOpen) {
        if (e.key === 'Escape') {
          setAddOpen(false);
          setSettingsOpen(false);
          setEditOpen(false);
          setInsightsOpen(false);
          setPosterOpen(false);
          setPaletteOpen(false);
        }
        return;
      }

      if (tapSync.active && (e.key === 'ArrowDown' || e.key === 'Enter')) {
        e.preventDefault();
        stampTapLine();
        return;
      }

      const lk = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        skipSec(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        skipSec(5);
      } else if (e.key === '1') {
        ensureTrack('original');
      } else if (e.key === '2') {
        ensureTrack('english');
      } else if (e.key === '3') {
        ensureTrack('phonetic');
      } else if (lk === 's') {
        setViewMode((m) => (m === 'stage' ? 'subtitle' : 'stage'));
      } else if (lk === 'e') {
        setStudioOpen((v) => !v);
      } else if (lk === 'q') {
        setQueueOpen((v) => !v);
      } else if (lk === 'v' && hasHtmlAudio) {
        setVocalRemoval((v) => {
          const next = v > 0.1 ? 0 : 1;
          showToast(next ? 'Vocal Remover: ON (100%)' : 'Vocal Remover: OFF', 'info', 1500);
          return next;
        });
      } else if (lk === 'a' && activeSong) {
        setLoopA(currentSec);
        showToast('Loop point A set', 'info', 1300);
      } else if (lk === 'b' && activeSong) {
        if (loopA !== null && currentSec > loopA + 0.3) {
          setLoopB(currentSec);
          showToast('A–B practice loop active!', 'good', 1600);
        } else {
          setLoopA(null);
          setLoopB(null);
          showToast('Loop cleared', 'info', 1200);
        }
      } else if (lk === 'r') {
        setShuffle((v) => !v);
      } else if (lk === 'l') {
        cycleRepeat();
      } else if (e.key === '[') {
        adjustOffset(-100);
      } else if (e.key === ']') {
        adjustOffset(100);
      } else if (lk === 'f') {
        toggleFullscreen();
      } else if (lk === 'm') {
        setMuted((v) => !v);
      } else if (lk === 't') {
        if (tapSync.active) saveTapSync();
        else startTapSync();
      } else if (e.key === 'Escape') {
        setMoodOpen(false);
        setSubMenuOpen(false);
        setStudioOpen(false);
        setQueueOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    addOpen,
    settingsOpen,
    editOpen,
    insightsOpen,
    posterOpen,
    paletteOpen,
    tapSync.active,
    hasHtmlAudio,
    activeSong,
    currentSec,
    loopA,
    stampTapLine,
    togglePlay,
    skipSec,
    ensureTrack,
    cycleRepeat,
    adjustOffset,
    toggleFullscreen,
    saveTapSync,
    startTapSync,
    showToast,
  ]);

  // Persistent YouTube element so toggling Stage <-> Subtitle keeps video playing!
  const youtubeNode = useMemo(() => {
    if (!isYouTube || !activeSong?.youtubeId) return null;
    return (
      <YouTubePlayer
        ref={ytRef}
        videoId={activeSong.youtubeId}
        onPlayStateChange={(playing, ended) => {
          setIsPlaying(playing);
          if (playing) {
            ytClockRef.current.lastPollPerf = performance.now();
          }
          if (ended) setIsPlaying(false);
        }}
        onDuration={(d) => {
          if (d > 0) setDurationSec(d);
        }}
        onError={(msg) => showToast(msg, 'error', 6000)}
      />
    );
  }, [isYouTube, activeSong?.youtubeId, showToast]);

  const customLangCode = settings?.customLang || 'ar';
  const customLangObj = settings?.languages?.find((l) => l.code === customLangCode) || {
    code: customLangCode,
    name: customLangCode.toUpperCase(),
  };

  const trackLabel = (key) => {
    if (key === 'original') return 'Original';
    if (key === 'english') return 'English';
    if (key === 'phonetic') return 'Sounds Like';
    if (key === 'none') return 'Off';
    if (key.startsWith('lang:')) return key.slice(5).toUpperCase();
    return key;
  };

  const anyModalOpen = addOpen || settingsOpen || editOpen || insightsOpen || posterOpen || paletteOpen;
  const studioActive =
    vocalRemoval > 0.02 ||
    reverbMix > 0.02 ||
    pitchSemitones !== 0 ||
    eqGains.some((g) => Math.abs(g) > 0.2) ||
    (loopA !== null && loopB !== null);

  return (
    <div
      className={`app-root mood-${effectiveMood?.id || 'dreamy'} ${dragOver ? 'is-drag-over' : ''} ${anyModalOpen ? 'modal-is-open' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer?.files?.[0];
        if (!f) return;
        if (/\.(lrc|srt|vtt)$/i.test(f.name) && activeSong) {
          handleImportSubtitles(f);
          return;
        }
        if (f.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|flac|webm)$/i.test(f.name)) {
          if (activeSong && !hasHtmlAudio && !isYouTube && !addOpen) {
            quickAttachAudio(f);
          } else {
            setDroppedFile(f);
            setAddOpen(true);
          }
        }
      }}
    >
      {/* Hidden 1-click MP3/WAV attachment input for active song */}
      <input
        ref={quickAudioInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.webm,.aac"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) quickAttachAudio(f);
        }}
      />

      {/* Hidden HTML5 Audio Engine */}
      <audio
        ref={audioRef}
        src={hasHtmlAudio ? activeSong.audioUrl : undefined}
        preload="auto"
        onPlay={() => {
          reactiveRef.current.resume();
          setIsPlaying(true);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={handleTrackEnded}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDurationSec(d);
            if (activeSong && Math.abs((activeSong.durationSec || 0) - d) > 2) {
              api.updateSong(activeSong.id, { durationSec: d }).catch(() => {});
            }
          }
        }}
        onError={() => {
          if (hasHtmlAudio) showToast('Could not play audio file.', 'error');
        }}
      />

      {/* Full-bleed Living Mood Canvas Background */}
      <MoodStageCanvas
        mood={effectiveMood}
        coverUrl={activeSong?.coverUrl}
        metricsRef={metricsRef}
        sectionIntensity={currentIntensity}
        reducedMotion={Boolean(settings?.reducedMotion)}
      />

      {/* Top Glass Header Bar */}
      <header className="top-bar">
        <div className="top-left">
          <button
            type="button"
            className={`icon-btn ${sidebarOpen ? 'is-active' : ''}`}
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle library"
          >
            <Library size={18} />
          </button>

          <div className="brand-mark">
            <span className="brand-glyph" aria-hidden="true">
              <AudioLines size={17} />
            </span>
            <span className="brand-name">LyricStage</span>
          </div>

          {activeSong && (
            <div className="popover-anchor">
              <button
                type="button"
                className="mood-pill-btn"
                onClick={() => setMoodOpen((v) => !v)}
                title="Change song mood atmosphere"
              >
                <span className="mood-pill-dot" />
                <span>{effectiveMood?.label}</span>
                <ChevronDown size={13} />
              </button>
              <MoodPopover
                open={moodOpen}
                moods={moodPresets}
                currentMood={activeSong.mood || effectiveMood}
                useCoverPalette={settings?.useCoverPalette !== false}
                busy={busyAction === 'mood'}
                onClose={() => setMoodOpen(false)}
                onSelectPreset={handleSelectMoodPreset}
                onUpdateStage={handleUpdateMoodStage}
                onDesignAiMood={handleDesignAiMood}
                onToggleCoverPalette={async (val) => {
                  const updated = await api.saveSettings({ useCoverPalette: val });
                  setSettings(updated);
                }}
              />
            </div>
          )}
        </div>

        {/* Center: View Mode + Lyric Track Pills */}
        {activeSong && (
          <div className="top-center">
            <div className="seg-group" role="tablist" aria-label="Display mode">
              <button
                type="button"
                className={`seg-btn ${viewMode === 'stage' ? 'active' : ''}`}
                onClick={() => setViewMode('stage')}
                title="Full Karaoke Stage (S)"
              >
                <Tv size={13} />
                <span>Karaoke</span>
              </button>
              <button
                type="button"
                className={`seg-btn ${viewMode === 'subtitle' ? 'active' : ''}`}
                onClick={() => setViewMode('subtitle')}
                title="Subtitle Overlay Mode (S)"
              >
                <Captions size={14} />
                <span>Subtitles</span>
              </button>
            </div>

            <div className="seg-group" role="tablist" aria-label="Lyric language track">
              <button
                type="button"
                className={`seg-btn ${primaryTrack === 'original' ? 'active' : ''}`}
                onClick={() => ensureTrack('original')}
                title="Original lyrics (1)"
              >
                Original
              </button>
              <button
                type="button"
                className={`seg-btn ${primaryTrack === 'english' ? 'active' : ''}`}
                onClick={() => ensureTrack('english')}
                disabled={busyAction === 'english'}
                title="English meaning translation (2)"
              >
                {busyAction === 'english' && <Loader2 size={12} className="spin" />}
                <span>English</span>
              </button>
              <button
                type="button"
                className={`seg-btn ${primaryTrack === 'phonetic' ? 'active' : ''}`}
                onClick={() => ensureTrack('phonetic')}
                disabled={busyAction === 'phonetic'}
                title="Phonetic English — spelled how the song sounds in any language! (3)"
              >
                {busyAction === 'phonetic' ? (
                  <Loader2 size={12} className="spin" />
                ) : (
                  <Languages size={13} />
                )}
                <span>Sounds Like</span>
              </button>

              <div className="popover-anchor">
                <button
                  type="button"
                  className={`seg-btn ${secondaryTrack !== 'none' || primaryTrack.startsWith('lang:') ? 'active' : ''}`}
                  onClick={() => setSubMenuOpen((v) => !v)}
                  title="Dual-line sub-lyrics & extra languages"
                >
                  <Globe size={13} />
                  <span>{secondaryTrack !== 'none' ? `+ ${trackLabel(secondaryTrack)}` : 'Dual'}</span>
                  <ChevronDown size={12} />
                </button>

                {subMenuOpen && (
                  <>
                    <div className="popover-backdrop" onClick={() => setSubMenuOpen(false)} />
                    <div className="floating-popover track-popover">
                      <div className="pop-section-label">Secondary Line Underneath</div>
                      {[
                        { k: 'none', label: 'Off (Single line)' },
                        { k: 'original', label: 'Original lyrics' },
                        { k: 'english', label: 'English translation' },
                        { k: 'phonetic', label: 'Phonetic “Sounds Like”' },
                        { k: `lang:${customLangCode}`, label: `${customLangObj.name} translation` },
                      ].map((opt) => (
                        <button
                          key={opt.k}
                          type="button"
                          className={`pop-action-item ${secondaryTrack === opt.k ? 'is-selected' : ''}`}
                          onClick={() => {
                            setSubMenuOpen(false);
                            ensureTrack(opt.k, { setAs: 'secondary' });
                          }}
                        >
                          <span>{opt.label}</span>
                          {secondaryTrack === opt.k && <span className="check-dot" />}
                        </button>
                      ))}

                      <div className="pop-divider" />
                      <div className="pop-section-label">Primary Extra Language</div>
                      <button
                        type="button"
                        className={`pop-action-item ${primaryTrack === `lang:${customLangCode}` ? 'is-selected' : ''}`}
                        onClick={() => {
                          setSubMenuOpen(false);
                          ensureTrack(`lang:${customLangCode}`, { setAs: 'primary' });
                        }}
                      >
                        <span>Switch main line to {customLangObj.name}</span>
                      </button>

                      {primaryTrack !== 'original' && (
                        <>
                          <div className="pop-divider" />
                          <button
                            type="button"
                            className="pop-action-item"
                            onClick={() => {
                              setSubMenuOpen(false);
                              ensureTrack(primaryTrack, { force: true, setAs: 'primary' });
                            }}
                          >
                            <RefreshCw size={13} />
                            <span>Regenerate {trackLabel(primaryTrack)}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="top-right">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setPaletteOpen(true)}
            title="Universal search & commands (Ctrl+K)"
          >
            <Search size={16} />
          </button>

          {activeSong && (
            <>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setInsightsOpen(true)}
                title="AI Song Meaning, Tips & Vocabulary"
              >
                <BookOpen size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPosterOpen(true)}
                title="Export HD Lyric Quote Poster (PNG)"
              >
                <ImageIcon size={16} />
              </button>
            </>
          )}

          <button
            type="button"
            className="btn-accent btn-sm add-song-btn"
            onClick={() => {
              setDroppedFile(null);
              setAddOpen(true);
            }}
          >
            <Plus size={15} />
            <span>Add Song</span>
          </button>

          {activeSong && (
            <button
              type="button"
              className="icon-btn"
              onClick={openMiniLyrics}
              title="Pop-out always-on-top Mini Lyrics window"
            >
              <PictureInPicture2 size={17} />
            </button>
          )}

          <button
            type="button"
            className={`icon-btn ${settings && !settings.hasApiKey ? 'needs-key' : ''}`}
            onClick={() => setSettingsOpen(true)}
            title={updateInfo?.hasUpdate ? `Update available (${updateInfo.latestTag})` : 'Settings & Gemini API Key'}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Middle Workspace: Collapsible Library + Main Stage */}
      <div className="workspace-body">
        <LibrarySidebar
          open={sidebarOpen}
          songs={songs}
          playlists={playlists}
          activePlaylistId={activePlaylistId}
          activeSongId={activeSong?.id}
          isPlaying={isPlaying}
          onClose={() => setSidebarOpen(false)}
          onSelectSong={selectSongById}
          onDeleteSong={handleDeleteSong}
          onToggleFavorite={handleToggleFavorite}
          onEnqueueSong={handleEnqueueSong}
          onSelectPlaylist={setActivePlaylistId}
          onCreatePlaylist={handleCreatePlaylist}
          onDeletePlaylist={handleDeletePlaylist}
          onToggleSongPlaylist={handleToggleSongPlaylist}
          onOpenAdd={() => {
            setDroppedFile(null);
            setAddOpen(true);
          }}
        />

        <main className="main-stage-wrap">
          {loadingInit ? (
            <div className="welcome-hero">
              <Loader2 size={28} className="spin" />
              <p>Warming up the stage…</p>
            </div>
          ) : activeSong ? (
            <KaraokeStage
              song={activeSong}
              mood={effectiveMood}
              viewMode={viewMode}
              focusMode={focusMode}
              primaryTrack={primaryTrack}
              secondaryTrack={secondaryTrack}
              subtitleBackdrop={settings?.subtitleBackdrop || 'subtle'}
              fontScale={settings?.fontScale || 1.0}
              nowMs={nowMs}
              activeIdx={activeIdx}
              nextIdx={nextIdx}
              isPlaying={isPlaying}
              hasAudio={hasHtmlAudio}
              metricsRef={metricsRef}
              mediaNode={youtubeNode}
              busyAction={busyAction}
              pulseEmbed={pulseEmbed}
              tapSync={tapSync}
              onSeekMs={seekToCueMs}
              onRunAiSync={() => runAiSync(activeSong)}
              onAttachAudio={openQuickAudioPicker}
              onOpenEdit={() => setEditOpen(true)}
              onOpenMood={() => setMoodOpen(true)}
              onTapStamp={stampTapLine}
              onTapUndo={undoTapLine}
              onTapSave={saveTapSync}
              onTapCancel={() => setTapSync({ active: false, nextIndex: 0, stamps: [] })}
              onBackdropChange={async (b) => {
                const updated = await api.saveSettings({ subtitleBackdrop: b });
                setSettings(updated);
              }}
              onFontScaleChange={async (sc) => {
                setSettings((prev) => (prev ? { ...prev, fontScale: sc } : prev));
                api.saveSettings({ fontScale: sc }).catch(() => {});
              }}
            />
          ) : (
            <div className="welcome-hero">
              <div className="welcome-badge">
                <Sparkles size={14} />
                Mood-Adaptive PC Karaoke
              </div>
              <h1 className="welcome-title">Every song gets its own atmosphere.</h1>
              <p className="welcome-copy">
                Paste a Suno AI link, a YouTube video, or your formatted lyric sheet. Sing along with live word-by-word highlighting, English translations, and plain-English phonetic “Sounds Like” lyrics for any language.
              </p>
              <div className="welcome-cards">
                <button type="button" className="welcome-card" onClick={() => setAddOpen(true)}>
                  <Link2 size={22} />
                  <strong>Suno AI Link</strong>
                  <span>Auto-extract cover, audio, tags &amp; lyrics</span>
                </button>
                <button type="button" className="welcome-card" onClick={() => setAddOpen(true)}>
                  <Youtube size={22} />
                  <strong>YouTube Video</strong>
                  <span>Karaoke beats, English &amp; phonetic subtitles</span>
                </button>
                <button type="button" className="welcome-card" onClick={() => setAddOpen(true)}>
                  <FileText size={22} />
                  <strong>Paste Lyrics</strong>
                  <span>Drop MP3/WAV or sing with BPM pacing</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Bottom Floating Media Player Dock */}
      <PlayerDock
        song={activeSong}
        isPlaying={isPlaying}
        isSilentTimer={isBpmOnly}
        currentSec={currentSec}
        durationSec={durationSec}
        volume={volume}
        muted={muted}
        playbackRate={playbackRate}
        focusMode={focusMode}
        isFullscreen={isFullscreen}
        primaryTrack={primaryTrack}
        secondaryTrack={secondaryTrack}
        busyAction={busyAction}
        tapSyncActive={tapSync.active}
        canPrev={activeSongListIdx > 0 || currentSec > 4}
        canNext={queueIds.length > 0 || repeatMode === 'all' || (shuffle && songs.length > 1) || (activeSongListIdx >= 0 && activeSongListIdx < songs.length - 1)}
        shuffle={shuffle}
        repeatMode={repeatMode}
        loopA={loopA}
        loopB={loopB}
        studioActive={studioActive}
        queueCount={queueIds.length}
        onTogglePlay={togglePlay}
        onSeekSec={seekToSec}
        onSkipSec={skipSec}
        onPrev={handlePrevSong}
        onNext={() => handleNextSong(isPlaying)}
        onToggleShuffle={() => setShuffle((v) => !v)}
        onCycleRepeat={cycleRepeat}
        onVolumeChange={(v) => {
          setVolume(v);
          if (v > 0 && muted) setMuted(false);
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onPlaybackRateChange={setPlaybackRate}
        onToggleFavorite={() =>
          activeSong && handleToggleFavorite(activeSong.id, !activeSong.favorite)
        }
        onAdjustOffset={adjustOffset}
        onResetOffset={resetOffset}
        onStartTapSync={startTapSync}
        onRunAiSync={() => runAiSync(activeSong)}
        onAttachAudio={openQuickAudioPicker}
        onImportSubtitles={handleImportSubtitles}
        onOpenEdit={() => setEditOpen(true)}
        onOpenStudio={() => setStudioOpen((v) => !v)}
        onOpenQueue={() => setQueueOpen((v) => !v)}
        onToggleFocus={() => setFocusMode((f) => !f)}
        onToggleFullscreen={toggleFullscreen}
      />

      {/* Global Drag-Drop Audio Overlay */}
      {dragOver && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            <AudioLines size={38} />
            <strong>
              {activeSong && !hasHtmlAudio && !isYouTube && !addOpen
                ? `Drop audio to attach to “${activeSong.title}”`
                : 'Drop audio file to add a karaoke track'}
            </strong>
            <span>
              {activeSong && !hasHtmlAudio && !isYouTube && !addOpen
                ? 'Automatically unlocks audio playback, live FFT visuals & AI word-sync'
                : 'MP3, M4A, WAV, OGG, FLAC, WebM'}
            </span>
          </div>
        </div>
      )}

      {/* Floating Status Toast */}
      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {busyAction && toast.kind === 'info' && <Loader2 size={14} className="spin" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Modals */}
      <AddSongModal
        open={addOpen}
        initialAudioFile={droppedFile}
        hasApiKey={Boolean(settings?.hasApiKey)}
        onClose={() => {
          setAddOpen(false);
          setDroppedFile(null);
        }}
        onImported={handleSongImported}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        updateInfo={updateInfo}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => setSettings(updated)}
        onUpdateChecked={(info) => setUpdateInfo(info)}
        onLibraryRestored={(res) => {
          if (res?.songs) setSongs(res.songs);
          if (res?.playlists) setPlaylists(res.playlists);
        }}
      />

      <EditSongModal
        open={editOpen}
        song={activeSong}
        onClose={() => setEditOpen(false)}
        onUpdated={async (updated) => {
          setActiveSong(updated);
          await refreshLibrary();
          showToast('Track updated!', 'good');
        }}
      />

      <AudioStudioDrawer
        open={studioOpen}
        hasHtmlAudio={hasHtmlAudio}
        vocalRemoval={vocalRemoval}
        eqGains={eqGains}
        eqPreset={eqPreset}
        reverbMix={reverbMix}
        pitchSemitones={pitchSemitones}
        loopA={loopA}
        loopB={loopB}
        currentSec={currentSec}
        onClose={() => setStudioOpen(false)}
        onVocalRemovalChange={setVocalRemoval}
        onEqBandChange={(idx, val) => {
          setEqPreset('custom');
          setEqGains((prev) => prev.map((g, i) => (i === idx ? val : g)));
        }}
        onSelectEqPreset={(id) => {
          if (EQ_PRESETS[id]) {
            setEqPreset(id);
            setEqGains([...EQ_PRESETS[id].gains]);
          }
        }}
        onReverbChange={setReverbMix}
        onPitchChange={setPitchSemitones}
        onSetLoopA={(sec) => {
          setLoopA(sec);
          if (loopB !== null && loopB <= sec) setLoopB(null);
        }}
        onSetLoopB={(sec) => {
          if (loopA !== null && sec > loopA + 0.3) setLoopB(sec);
        }}
        onClearLoop={() => {
          setLoopA(null);
          setLoopB(null);
        }}
        onResetAll={() => {
          setVocalRemoval(0);
          setEqPreset('flat');
          setEqGains([0, 0, 0, 0, 0]);
          setReverbMix(0);
          setPitchSemitones(0);
          setLoopA(null);
          setLoopB(null);
          showToast('Audio Studio reset to Flat', 'info', 1400);
        }}
      />

      <QueuePanel
        open={queueOpen}
        activeSong={activeSong}
        songs={songs}
        queueIds={queueIds}
        shuffle={shuffle}
        repeatMode={repeatMode}
        onClose={() => setQueueOpen(false)}
        onSelectSong={selectSongById}
        onMoveQueue={(from, to) => {
          setQueueIds((prev) => {
            if (to < 0 || to >= prev.length) return prev;
            const copy = [...prev];
            const [item] = copy.splice(from, 1);
            copy.splice(to, 0, item);
            return copy;
          });
        }}
        onRemoveQueue={(idx) => setQueueIds((prev) => prev.filter((_, i) => i !== idx))}
        onClearQueue={() => setQueueIds([])}
        onToggleShuffle={() => setShuffle((v) => !v)}
        onCycleRepeat={cycleRepeat}
        onFillQueueFromLibrary={() => {
          const rest = songs.filter((s) => s.id !== activeSong?.id).map((s) => s.id);
          setQueueIds(rest);
          showToast(`Queued ${rest.length} tracks`, 'info', 1600);
        }}
      />

      <InsightsModal
        open={insightsOpen}
        song={activeSong}
        hasApiKey={Boolean(settings?.hasApiKey)}
        onClose={() => setInsightsOpen(false)}
        onSongUpdated={(updated) => {
          setActiveSong(updated);
          refreshLibrary();
        }}
        onOpenSettings={() => {
          setInsightsOpen(false);
          setSettingsOpen(true);
        }}
      />

      <PosterModal
        open={posterOpen}
        song={activeSong}
        mood={effectiveMood}
        activeIdx={activeIdx}
        primaryTrack={primaryTrack}
        secondaryTrack={secondaryTrack}
        onClose={() => setPosterOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        songs={songs}
        hasActiveSong={Boolean(activeSong)}
        onClose={() => setPaletteOpen(false)}
        onSelectSong={selectSongById}
        onJumpToLyric={handleJumpToLyric}
        onAction={handlePaletteAction}
      />
    </div>
  );
}
