import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ListPlus,
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { VideoSurface } from '@/components/music/VideoSurface';
import { useYouTubeWatchInfo } from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';
import { WaveformScrubber } from '@/shell/WaveformScrubber';
import { clock } from '@/shell/useScrubber';
import { getAudio, getPlayhead, onTrackEnded, usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { qualityLabel, setVideoQuality, togglePictureInPicture, useHasVideo, useVideo } from '@/state/video';
import { useYouTubeQueue } from '@/state/youtubeQueue';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseTimestampSec(token: string): number {
  const parts = token.split(':').map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function renderDescriptionWithTimestamps(text: string, onSeek: (sec: number) => void) {
  const regex = /\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b/g;
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(<Fragment key={key++}>{text.slice(last, match.index)}</Fragment>);
    }
    const token = match[0];
    const sec = parseTimestampSec(token);
    nodes.push(
      <button
        key={key++}
        type="button"
        onClick={() => onSeek(sec)}
        className="inline font-semibold text-key hover:underline cursor-pointer"
      >
        {token}
      </button>,
    );
    last = match.index + token.length;
  }
  if (last < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  }
  return nodes;
}

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const isShort = searchParams.get('short') === '1';
  const navigate = useNavigate();
  const [descOpen, setDescOpen] = useState(false);
  const [theater, setTheater] = useState(false);
  const [idle, setIdle] = useState(false);
  const [menuOpen, setMenuOpen] = useState<'speed' | 'quality' | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoBoxRef = useRef<HTMLDivElement | null>(null);

  const wakeVideo = useCallback(() => {
    setIdle(false);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => setIdle(true), 3000);
  }, []);

  useEffect(() => {
    wakeVideo();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [wakeVideo, theater]);

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const muted = usePlayer((s) => s.muted);
  const playbackRate = usePlayer((s) => s.playbackRate);
  const videoCenterControls = useUi((s) => s.videoCenterControls);
  const videoBarLayout = useUi((s) => s.videoBarLayout);
  const heights = useVideo((s) => s.heights);
  const quality = useVideo((s) => s.quality);
  const activeHeight = useVideo((s) => s.activeHeight);
  const videoAvailable = useHasVideo(id ?? nowPlaying?.videoId);
  const watchInfo = useYouTubeWatchInfo(id);
  const timeRef = useRef<HTMLSpanElement>(null);

  const ytItems = useYouTubeQueue((s) => s.items);
  const ytIndex = useYouTubeQueue((s) => s.index);
  const autoPlayNext = useYouTubeQueue((s) => s.autoPlayNext);
  const upcomingYt = ytIndex >= 0 ? ytItems.slice(ytIndex + 1) : ytItems;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = () => setMenuOpen(null);
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  useEffect(() => {
    useYouTubeQueue.getState().setActive(true);
    return () => useYouTubeQueue.getState().setActive(false);
  }, []);

  useEffect(() => {
    if (isShort) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === 't' || e.key === 'T') {
        if (useUi.getState().fullScreen) return;
        e.preventDefault();
        setTheater((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isShort]);

  useEffect(() => {
    const tick = () => {
      const audio = getAudio();
      const head = getPlayhead();
      const cur = head?.sec ?? audio?.currentTime ?? 0;
      const dur = audio && Number.isFinite(audio.duration) ? audio.duration : (nowPlaying?.durationSec ?? 0);
      if (timeRef.current) {
        timeRef.current.textContent = `${clock(cur)} / ${clock(dur)}`;
      }
    };
    tick();
    const audio = getAudio();
    audio?.addEventListener('timeupdate', tick);
    audio?.addEventListener('seeked', tick);
    return () => {
      audio?.removeEventListener('timeupdate', tick);
      audio?.removeEventListener('seeked', tick);
    };
  }, [playing, nowPlaying?.videoId, nowPlaying?.durationSec]);

  const seekBy = (delta: number) => {
    const cur = getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0;
    usePlayer.getState().seek(Math.max(0, cur + delta));
  };

  const startedIdRef = useRef<string | null>(null);

  // Start playing when navigating directly to /watch/:id
  useEffect(() => {
    if (!id) return;
    if (nowPlaying?.videoId === id || startedIdRef.current === id) return;
    startedIdRef.current = id;
    const title = watchInfo.data?.title || 'YouTube Video';
    const channel = watchInfo.data?.channel || '';
    const item: MusicItem = {
      kind: 'video',
      id,
      title,
      subtitle: channel,
      artists: channel ? [{ id: null, name: channel }] : [],
      album: null,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      wide: !isShort,
      durationSec: null,
      explicit: false,
    };
    useYouTubeQueue.getState().playItem(item);
    void usePlayer.getState().playVideo(id, {
      title,
      artist: channel,
      artworkUrl: item.thumbnail,
    });
  }, [id, isShort, nowPlaying?.videoId, watchInfo.data?.title, watchInfo.data?.channel]);

  const title = watchInfo.data?.title || nowPlaying?.title || 'Loading video...';
  const channel = watchInfo.data?.channel || nowPlaying?.artist || '';
  const views = watchInfo.data?.viewCount || '';
  const description = watchInfo.data?.description || '';
  const related = watchInfo.data?.related ?? [];

  const openYtItem = useCallback(
    (item: MusicItem, asShort = isShort) => {
      useYouTubeQueue.getState().playItem(item);
      void usePlayer.getState().playVideo(item.id, {
        title: item.title,
        artist: item.artists[0]?.name ?? item.subtitle,
        artworkUrl: item.thumbnail,
        durationSec: item.durationSec ?? undefined,
      });
      navigate(`/watch/${item.id}${asShort ? '?short=1' : ''}`);
    },
    [isShort, navigate],
  );

  const handleNextYt = useCallback(() => {
    const next = useYouTubeQueue.getState().nextItem(related[0] ?? null);
    if (!next) return;
    void usePlayer.getState().playVideo(next.id, {
      title: next.title,
      artist: next.artists[0]?.name ?? next.subtitle,
      artworkUrl: next.thumbnail,
      durationSec: next.durationSec ?? undefined,
    });
    navigate(`/watch/${next.id}${isShort ? '?short=1' : ''}`);
  }, [isShort, navigate, related]);

  const handlePrevYt = useCallback(() => {
    const prev = useYouTubeQueue.getState().prevItem();
    if (!prev) {
      usePlayer.getState().seek(0);
      return;
    }
    void usePlayer.getState().playVideo(prev.id, {
      title: prev.title,
      artist: prev.artists[0]?.name ?? prev.subtitle,
      artworkUrl: prev.thumbnail,
      durationSec: prev.durationSec ?? undefined,
    });
    navigate(`/watch/${prev.id}${isShort ? '?short=1' : ''}`);
  }, [isShort, navigate]);

  // Auto-Play Next Video when track ends
  useEffect(() => {
    return onTrackEnded(() => {
      const q = useYouTubeQueue.getState();
      if (!q.active || !q.autoPlayNext) return;
      handleNextYt();
    });
  }, [handleNextYt]);

  // Up / Down arrows flip through Shorts when in vertical Shorts mode
  useEffect(() => {
    if (!isShort) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleNextYt();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handlePrevYt();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isShort, handleNextYt, handlePrevYt]);

  const hideTheaterChrome = theater && playing && idle && !menuOpen;

  const videoPlayerBox = (
    <div className="relative isolate">
      {!isShort && id && (
        <img
          src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
          alt=""
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 -z-1 size-full scale-105 rounded-3xl object-cover blur-3xl transition-opacity duration-500 ${
            theater ? 'opacity-40' : 'opacity-25'
          }`}
        />
      )}
      <div
        ref={videoBoxRef}
        className={`group relative overflow-hidden rounded-2xl bg-black ${
          isShort
            ? 'mx-auto aspect-[9/16] h-[min(78vh,680px)]'
            : theater
              ? 'h-[min(74vh,56.25vw)] w-full'
              : 'aspect-video w-full'
        }`}
        style={hideTheaterChrome ? { cursor: 'none' } : undefined}
        onPointerMove={wakeVideo}
        onPointerDown={wakeVideo}
        onClick={() => {
          wakeVideo();
          setMenuOpen(null);
          usePlayer.getState().togglePlay();
        }}
        onDoubleClick={() => {
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          } else {
            void (videoBoxRef.current ?? document.documentElement).requestFullscreen?.().catch(() => {});
          }
        }}
      >
      {!videoAvailable && (
        <img
          src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
          alt={title}
          className="absolute inset-0 size-full object-contain"
        />
      )}
      <VideoSurface fit="contain" className={`size-full ${videoAvailable ? 'opacity-100' : 'opacity-0'}`} />
      {videoCenterControls && (
        <div
          className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-6 transition-opacity duration-150 ${
            hideTheaterChrome ? 'opacity-0' : playing ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            aria-label="Seek back 10 seconds"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(-10);
            }}
            className="pointer-events-auto relative grid size-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition hover:bg-black/75 active:scale-95"
          >
            <RotateCcw size={18} />
            <span className="absolute text-[8px] font-bold">10</span>
          </button>
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={(e) => {
              e.stopPropagation();
              usePlayer.getState().togglePlay();
            }}
            className="pointer-events-auto grid size-13 place-items-center rounded-full bg-black/65 text-white backdrop-blur-md transition hover:bg-black/85 active:scale-95"
          >
            {playing ? <Pause size={24} /> : <Play size={24} className="translate-x-0.5" />}
          </button>
          <button
            type="button"
            aria-label="Seek forward 10 seconds"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(10);
            }}
            className="pointer-events-auto relative grid size-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition hover:bg-black/75 active:scale-95"
          >
            <RotateCw size={18} />
            <span className="absolute text-[8px] font-bold">10</span>
          </button>
        </div>
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 ${
          videoBarLayout === 'inline' ? 'pt-4 pb-1.5' : 'pt-5 pb-1.5'
        } transition-opacity duration-150 ${
          hideTheaterChrome ? 'pointer-events-none opacity-0' : playing && !menuOpen ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
        }`}
      >
        <WaveformScrubber
          compact
          liveSync={false}
          className={`w-full ${videoBarLayout === 'inline' ? 'hidden max-sm:block' : ''}`}
        />
        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex flex-none items-center gap-1">
            <button
              type="button"
              aria-label="Previous"
              onClick={handlePrevYt}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <SkipBack size={15} />
            </button>
            <button
              type="button"
              aria-label="Back 10s"
              onClick={() => seekBy(-10)}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => usePlayer.getState().togglePlay()}
              className="grid size-7 place-items-center rounded-lg text-white hover:bg-white/15"
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              aria-label="Forward 10s"
              onClick={() => seekBy(10)}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={handleNextYt}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <SkipForward size={15} />
            </button>
            <span ref={timeRef} className="ml-1 text-[11px] font-medium tabular-nums text-white/90">
              0:00 / 0:00
            </span>
          </div>

          {videoBarLayout === 'inline' && (
            <WaveformScrubber compact liveSync={false} className="mx-2 min-w-[80px] flex-1 max-sm:hidden" />
          )}

          <div className="relative flex flex-none items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
            {/* Speed Picker */}
            <div className="relative">
              <button
                type="button"
                aria-label="Playback speed"
                onClick={() => setMenuOpen((m) => (m === 'speed' ? null : 'speed'))}
                className="h-7 rounded-lg px-1.5 text-[11px] font-semibold text-white/90 hover:bg-white/15"
              >
                {playbackRate}x
              </button>
              {menuOpen === 'speed' && (
                <div className="absolute right-0 bottom-9 z-30 flex flex-col rounded-xl border border-white/15 bg-[#1c1c1e]/95 p-1 shadow-xl backdrop-blur-xl">
                  {SPEEDS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        usePlayer.getState().setPlaybackRate(r);
                        setMenuOpen(null);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-left text-[11px] font-medium whitespace-nowrap ${
                        playbackRate === r ? 'bg-key text-white' : 'text-white/85 hover:bg-white/10'
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quality Picker */}
            {heights.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Video quality"
                  onClick={() => setMenuOpen((m) => (m === 'quality' ? null : 'quality'))}
                  className="h-7 rounded-lg px-1.5 text-[11px] font-semibold text-white/90 hover:bg-white/15"
                >
                  {quality === 'auto' ? (activeHeight ? `${activeHeight}p` : 'Auto') : qualityLabel(quality)}
                </button>
                {menuOpen === 'quality' && (
                  <div className="absolute right-0 bottom-9 z-30 flex flex-col rounded-xl border border-white/15 bg-[#1c1c1e]/95 p-1 shadow-xl backdrop-blur-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setVideoQuality('auto');
                        setMenuOpen(null);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-left text-[11px] font-medium whitespace-nowrap ${
                        quality === 'auto' ? 'bg-key text-white' : 'text-white/85 hover:bg-white/10'
                      }`}
                    >
                      Auto
                    </button>
                    {heights.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          setVideoQuality(h);
                          setMenuOpen(null);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-left text-[11px] font-medium whitespace-nowrap ${
                          quality === h ? 'bg-key text-white' : 'text-white/85 hover:bg-white/10'
                        }`}
                      >
                        {h}p
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => usePlayer.getState().toggleMute()}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <button
              type="button"
              aria-label="Picture-in-Picture"
              onClick={() => void togglePictureInPicture()}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <PictureInPicture2 size={15} />
            </button>
            {!isShort && (
              <button
                type="button"
                aria-label={theater ? 'Exit Theater mode' : 'Theater mode'}
                onClick={() => setTheater((v) => !v)}
                className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
              >
                <RectangleHorizontal size={15} />
              </button>
            )}
            <button
              type="button"
              aria-label="Full screen"
              onClick={() => useUi.getState().setFullScreen(true)}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <Maximize2 size={15} />
            </button>
          </div>
        </div>
      </div>
      </div>
    </div>
  );

  return (
    <div className="mx-(--body-gutter) flex flex-col gap-5 pb-28 pt-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/youtube'))}
          title="Minimize player and continue browsing"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-white/10"
        >
          <ChevronDown size={15} />
          Minimize
        </button>
      </div>

      {isShort ? (
        <div className="relative flex items-center justify-center gap-4">
          {videoPlayerBox}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handlePrevYt}
              aria-label="Previous Short"
              className="grid size-10 place-items-center rounded-full border border-white/15 bg-white/5 text-primary hover:bg-white/10"
            >
              <ArrowUp size={18} />
            </button>
            <button
              type="button"
              onClick={handleNextYt}
              aria-label="Next Short"
              className="grid size-10 place-items-center rounded-full border border-white/15 bg-white/5 text-primary hover:bg-white/10"
            >
              <ArrowDown size={18} />
            </button>
          </div>
        </div>
      ) : (
        theater && videoPlayerBox
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-6 max-xl:grid-cols-[minmax(0,1fr)_280px] max-lg:grid-cols-1">
        {/* Left: Player (when normal mode) + Title + Channel + Description */}
        <div className="flex min-w-0 flex-col gap-4">
          {!theater && !isShort && videoPlayerBox}

          <div className="flex flex-col gap-2">
            <h1 className="text-lg font-bold leading-snug text-primary">{title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              {channel && <span className="font-semibold text-primary">{channel}</span>}
              {channel && views && <span>•</span>}
              {views && <span>{views}</span>}
            </div>
            {description && (
              <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 text-xs leading-relaxed text-secondary">
                <p className={descOpen ? 'whitespace-pre-wrap' : 'line-clamp-3 whitespace-pre-wrap'}>
                  {renderDescriptionWithTimestamps(description, (sec) => usePlayer.getState().seek(sec))}
                </p>
                <button
                  type="button"
                  onClick={() => setDescOpen((v) => !v)}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-white/10"
                >
                  {descOpen ? (
                    <>
                      Show less <ChevronUp size={12} />
                    </>
                  ) : (
                    <>
                      Show more <ChevronDown size={12} />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: YT Queue + Auto-Play + Related Videos */}
        <aside aria-label="Up Next" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-primary">Up Next</h2>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary">
              <input
                type="checkbox"
                checked={autoPlayNext}
                onChange={(e) => useYouTubeQueue.getState().setAutoPlayNext(e.target.checked)}
                className="accent-key"
              />
              Auto-play
            </label>
          </div>

          {upcomingYt.length > 0 && (
            <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-secondary">
                <span>YT Queue ({upcomingYt.length})</span>
                <button
                  type="button"
                  onClick={() => useYouTubeQueue.getState().clearUpcoming()}
                  className="hover:text-primary"
                >
                  Clear
                </button>
              </div>
              {upcomingYt.map((item, offset) => {
                const realIdx = ytIndex >= 0 ? ytIndex + 1 + offset : offset;
                return (
                  <div key={`${item.id}-${realIdx}`} className="group flex items-center gap-2 rounded-lg p-1 hover:bg-white/5">
                    <button
                      type="button"
                      onClick={() => {
                        const picked = useYouTubeQueue.getState().jumpTo(realIdx);
                        if (picked) openYtItem(picked);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <Artwork src={item.thumbnail} displayWidth={120} aspect={16 / 9} radius="6px" className="w-16 flex-none" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-primary group-hover:underline">{item.title}</div>
                        {item.subtitle && <div className="truncate text-[10px] text-secondary">{item.subtitle}</div>}
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label="Remove from YT Queue"
                      onClick={() => useYouTubeQueue.getState().removeAt(realIdx)}
                      className="grid size-6 flex-none place-items-center rounded text-secondary hover:bg-white/10 hover:text-primary"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {watchInfo.isLoading ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="grid grid-cols-[140px_minmax(0,1fr)] gap-2.5">
                  <SkeletonBlock aspectRatio="16 / 9" radius="10px" />
                  <div className="flex flex-col gap-1.5">
                    <SkeletonLine lineHeight={16} fontSize={12} width="90%" />
                    <SkeletonLine lineHeight={12} fontSize={11} width="60%" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {related.slice(0, 16).map((item) => {
                const dur = formatDuration(item.durationSec);
                return (
                  <div
                    key={item.id}
                    className="group relative grid grid-cols-[140px_minmax(0,1fr)] gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-white/5"
                  >
                    <button
                      type="button"
                      onClick={() => openYtItem(item, false)}
                      className="relative aspect-video w-full overflow-hidden rounded-lg bg-quinary text-left"
                    >
                      <Artwork src={item.thumbnail} displayWidth={280} aspect={16 / 9} radius="8px" />
                      {dur && (
                        <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 text-[10px] font-medium text-white">
                          {dur}
                        </span>
                      )}
                    </button>
                    <div className="min-w-0 flex flex-col justify-between">
                      <button
                        type="button"
                        onClick={() => openYtItem(item, false)}
                        className="text-left"
                      >
                        <div className="line-clamp-2 text-xs font-medium leading-snug text-primary group-hover:underline">
                          {item.title}
                        </div>
                        {item.subtitle && <div className="mt-1 truncate text-[11px] text-secondary">{item.subtitle}</div>}
                      </button>
                      <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          title="Play next in YT Queue"
                          onClick={() => useYouTubeQueue.getState().playNext(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-secondary hover:bg-white/10 hover:text-primary"
                        >
                          <ListPlus size={11} />
                          Next
                        </button>
                        <button
                          type="button"
                          title="Add to YT Queue"
                          onClick={() => useYouTubeQueue.getState().addToQueue(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-secondary hover:bg-white/10 hover:text-primary"
                        >
                          <Plus size={11} />
                          Queue
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
