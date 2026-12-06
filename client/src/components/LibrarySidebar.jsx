import React, { useMemo, useState } from 'react';
import { FolderPlus, Heart, ListPlus, Music, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { formatTime } from '../lib/karaoke.js';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'suno', label: 'Suno' },
  { id: 'youtube', label: 'YT' },
  { id: 'local', label: 'Local' },
  { id: 'fav', label: '★' },
];

export default function LibrarySidebar({
  open,
  songs,
  playlists = [],
  activePlaylistId = null,
  activeSongId,
  playingSongId = null,
  isPlaying,
  onClose,
  onSelectSong,
  onPlaySong,
  onDeleteSong,
  onToggleFavorite,
  onEnqueueSong,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onToggleSongPlaylist,
  onOpenAdd,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [creatingPl, setCreatingPl] = useState(false);
  const [plName, setPlName] = useState('');

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === activePlaylistId) || null,
    [playlists, activePlaylistId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const plSet = activePlaylist ? new Set(activePlaylist.songIds || []) : null;
    return (songs || []).filter((s) => {
      if (plSet && !plSet.has(s.id)) return false;
      if (filter === 'suno' && s.source !== 'suno') return false;
      if (filter === 'youtube' && s.source !== 'youtube') return false;
      if (filter === 'local' && s.source !== 'local' && s.source !== 'paste') return false;
      if (filter === 'fav' && !s.favorite) return false;
      if (!q) return true;
      return (
        (s.title || '').toLowerCase().includes(q) ||
        (s.artist || '').toLowerCase().includes(q) ||
        (s.styleTags || '').toLowerCase().includes(q)
      );
    });
  }, [songs, query, filter, activePlaylist]);

  const submitPlaylist = async (e) => {
    e.preventDefault();
    const clean = plName.trim();
    if (!clean) return;
    await onCreatePlaylist?.(clean);
    setPlName('');
    setCreatingPl(false);
  };

  return (
    <aside className={`library-sidebar ${open ? 'is-open' : ''}`} aria-label="Song Library">
      <div className="sidebar-head">
        <div className="sidebar-title-row">
          <h2>Library</h2>
          <span className="sidebar-count">{filtered.length}</span>
        </div>
        <div className="sidebar-head-actions">
          {onCreatePlaylist && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setCreatingPl((v) => !v)}
              title="New playlist"
            >
              <FolderPlus size={15} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onOpenAdd} title="Add new song">
            <Plus size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={onClose} title="Hide library">
            <X size={16} />
          </button>
        </div>
      </div>

      {creatingPl && (
        <form className="pl-create-form" onSubmit={submitPlaylist}>
          <input
            type="text"
            value={plName}
            onChange={(e) => setPlName(e.target.value)}
            placeholder="Playlist name…"
            autoFocus
            maxLength={40}
          />
          <button type="submit" className="btn-accent btn-xs">Add</button>
        </form>
      )}

      {playlists.length > 0 && (
        <div className="sidebar-playlists">
          <button
            type="button"
            className={`pl-chip ${!activePlaylistId ? 'active' : ''}`}
            onClick={() => onSelectPlaylist?.(null)}
          >
            All Songs
          </button>
          {playlists.map((pl) => (
            <div key={pl.id} className={`pl-chip ${activePlaylistId === pl.id ? 'active' : ''}`}>
              <button type="button" className="pl-chip-btn" onClick={() => onSelectPlaylist?.(pl.id)}>
                {pl.name} <small>({(pl.songIds || []).length})</small>
              </button>
              {activePlaylistId === pl.id && onDeletePlaylist && (
                <button
                  type="button"
                  className="pl-chip-del"
                  onClick={() => onDeletePlaylist(pl.id, pl.name)}
                  title="Delete playlist"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="sidebar-search">
        <Search size={14} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, artist, vibe…"
        />
        {query && (
          <button type="button" className="clear-x" onClick={() => setQuery('')}>
            <X size={12} />
          </button>
        )}
      </div>

      <div className="sidebar-filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`filter-pill ${filter === f.id ? 'active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="sidebar-list">
        {filtered.length === 0 ? (
          <div className="sidebar-empty">
            <Music size={22} />
            <p>
              {activePlaylist
                ? `No songs in "${activePlaylist.name}" yet`
                : songs.length === 0
                  ? 'Your library is empty'
                  : 'No matching tracks'}
            </p>
            {songs.length === 0 && (
              <button type="button" className="btn-accent btn-xs" onClick={onOpenAdd}>
                Add First Song
              </button>
            )}
          </div>
        ) : (
          filtered.map((s) => {
            const active = s.id === activeSongId;
            const isNowPlayingTrack = s.id === playingSongId;
            const dotColor = s.mood?.palette?.accent || '#ff8cc6';
            const badge =
              s.source === 'suno' ? 'SUNO' : s.source === 'youtube' ? 'YT' : s.source === 'local' ? 'FILE' : 'TEXT';
            return (
              <div
                key={s.id}
                className={`song-card ${active ? 'is-active' : ''} ${isNowPlayingTrack && isPlaying ? 'is-playing-now' : ''}`}
                onClick={() => onSelectSong(s.id)}
                onDoubleClick={() => onPlaySong?.(s.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onSelectSong(s.id);
                  } else if (e.key === ' ') {
                    e.preventDefault();
                    onSelectSong(s.id);
                  }
                }}
                title={
                  isPlaying && !isNowPlayingTrack
                    ? 'Click to view without stopping current track · Double-click to play'
                    : s.title
                }
              >
                <div className="sc-cover">
                  {s.coverUrl ? (
                    <img src={s.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <div
                      className="sc-cover-gen"
                      style={{
                        background: `linear-gradient(135deg, ${s.mood?.palette?.bgOrb1 || '#ff6eb4'}, ${s.mood?.palette?.bgDeep || '#120814'})`,
                      }}
                    >
                      ♪
                    </div>
                  )}
                  {isNowPlayingTrack && isPlaying ? (
                    <div className="sc-eq" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : onPlaySong ? (
                    <button
                      type="button"
                      className="sc-play-hover"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlaySong(s.id);
                      }}
                      title={`Start playing “${s.title}”`}
                      aria-label={`Play ${s.title}`}
                    >
                      <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
                    </button>
                  ) : null}
                </div>

                <div className="sc-info">
                  <div className="sc-title">{s.title}</div>
                  <div className="sc-meta">
                    <span className="sc-mood-dot" style={{ background: dotColor }} title={s.mood?.label} />
                    <span className="sc-artist">{s.artist || 'Custom'}</span>
                  </div>
                  <div className="sc-tags">
                    <span className={`sc-src src-${s.source}`}>{badge}</span>
                    {s.timingSource === 'ai-word' && <span className="sc-sync-ok">SYNC</span>}
                    {s.timingSource === 'yt-karaoke' && <span className="sc-sync-ok">KARAOKE</span>}
                    {s.durationSec > 0 && (
                      <span className="sc-dur">{formatTime(s.durationSec)}</span>
                    )}
                    {s.playCount > 0 && (
                      <span className="sc-dur" title={`Played ${s.playCount} times`}>▶{s.playCount}</span>
                    )}
                  </div>
                </div>

                <div className="sc-actions" onClick={(e) => e.stopPropagation()}>
                  {onEnqueueSong && (
                    <button
                      type="button"
                      className="sc-act-btn"
                      onClick={() => onEnqueueSong(s)}
                      title="Add to Up-Next queue"
                    >
                      <ListPlus size={13} />
                    </button>
                  )}
                  {activePlaylist && onToggleSongPlaylist ? (
                    <button
                      type="button"
                      className="sc-act-btn"
                      onClick={() => onToggleSongPlaylist(activePlaylist.id, s.id)}
                      title="Remove from playlist"
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`sc-act-btn ${s.favorite ? 'fav' : ''}`}
                    onClick={() => onToggleFavorite(s.id, !s.favorite)}
                    title="Favorite"
                  >
                    <Heart size={13} fill={s.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    className="sc-act-btn del"
                    onClick={() => onDeleteSong(s.id, s.title)}
                    title="Delete song"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
