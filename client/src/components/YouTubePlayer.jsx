import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

let ytApiPromise = null;

function loadYouTubeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      resolve(window.YT);
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    tag.onerror = () => reject(new Error('Could not load YouTube IFrame API.'));
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

const YouTubePlayer = forwardRef(function YouTubePlayer(
  { videoId, onPlayStateChange, onDuration, onError, className = '' },
  ref
) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef('');
  const [embedError, setEmbedError] = useState(null);

  const callbacksRef = useRef({ onPlayStateChange, onDuration, onError });
  callbacksRef.current = { onPlayStateChange, onDuration, onError };

  useImperativeHandle(ref, () => ({
    play() {
      if (readyRef.current && playerRef.current?.playVideo) {
        playerRef.current.playVideo();
      }
    },
    pause() {
      if (readyRef.current && playerRef.current?.pauseVideo) {
        playerRef.current.pauseVideo();
      }
    },
    seekTo(sec) {
      if (readyRef.current && playerRef.current?.seekTo) {
        playerRef.current.seekTo(Math.max(0, sec), true);
      }
    },
    setVolume(v01) {
      if (readyRef.current && playerRef.current?.setVolume) {
        playerRef.current.setVolume(Math.round(Math.max(0, Math.min(1, v01)) * 100));
      }
    },
    setMuted(muted) {
      if (!readyRef.current || !playerRef.current) return;
      if (muted) playerRef.current.mute?.();
      else playerRef.current.unMute?.();
    },
    setPlaybackRate(rate) {
      if (readyRef.current && playerRef.current?.setPlaybackRate) {
        playerRef.current.setPlaybackRate(rate);
      }
    },
    getCurrentTime() {
      if (readyRef.current && typeof playerRef.current?.getCurrentTime === 'function') {
        return playerRef.current.getCurrentTime() || 0;
      }
      return 0;
    },
    getDuration() {
      if (readyRef.current && typeof playerRef.current?.getDuration === 'function') {
        return playerRef.current.getDuration() || 0;
      }
      return 0;
    },
    isPlaying() {
      if (readyRef.current && typeof playerRef.current?.getPlayerState === 'function') {
        return playerRef.current.getPlayerState() === 1;
      }
      return false;
    },
  }));

  useEffect(() => {
    let cancelled = false;
    setEmbedError(null);

    if (!videoId) return;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;

        if (playerRef.current && readyRef.current) {
          if (loadedIdRef.current !== videoId) {
            loadedIdRef.current = videoId;
            playerRef.current.cueVideoById(videoId);
          }
          return;
        }

        hostRef.current.innerHTML = '';
        const mount = document.createElement('div');
        hostRef.current.appendChild(mount);
        loadedIdRef.current = videoId;

        playerRef.current = new YT.Player(mount, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            iv_load_policy: 3,
            cc_load_policy: 0, // Hide native YouTube captions cleanly; LyricStage renders karaoke!
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              readyRef.current = true;
              const d = e.target.getDuration?.();
              if (d && d > 0) callbacksRef.current.onDuration?.(d);
            },
            onStateChange: (e) => {
              if (cancelled) return;
              const st = e.data;
              if (st === 1) {
                const d = e.target.getDuration?.();
                if (d && d > 0) callbacksRef.current.onDuration?.(d);
                callbacksRef.current.onPlayStateChange?.(true, false);
              } else if (st === 2 || st === 5) {
                callbacksRef.current.onPlayStateChange?.(false, false);
              } else if (st === 0) {
                callbacksRef.current.onPlayStateChange?.(false, true);
              }
            },
            onError: (e) => {
              if (cancelled) return;
              const code = e.data;
              const msg =
                code === 101 || code === 150 || code === 153
                  ? 'The uploader disabled embedded playback for this video. You can open it on YouTube or attach a local audio file.'
                  : `YouTube player error (${code}).`;
              setEmbedError(msg);
              callbacksRef.current.onError?.(msg);
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) setEmbedError(err?.message || 'YouTube player unavailable offline.');
      });

    return () => {
      cancelled = true;
    };
  }, [videoId]);

  useEffect(() => {
    return () => {
      readyRef.current = false;
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, []);

  return (
    <div className={`yt-frame-wrap ${className}`}>
      <div ref={hostRef} className="yt-frame-host" />
      {embedError && (
        <div className="yt-embed-error">
          <p>{embedError}</p>
          <a
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost btn-sm"
          >
            Open on YouTube
          </a>
        </div>
      )}
    </div>
  );
});

export default YouTubePlayer;
