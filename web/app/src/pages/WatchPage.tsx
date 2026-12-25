import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  ListPlus,
  Maximize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RectangleHorizontal,
  Repeat,
  RotateCcw,
  RotateCw,
  Scan,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { VideoSurface } from '@/components/music/VideoSurface';
import { useYouTubeWatchInfo } from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';
import { WaveformScrubber, type VideoChapter } from '@/shell/WaveformScrubber';
import { clock } from '@/shell/useScrubber';
import { getAudio, getPlayhead, onTrackEnded, usePlayer } from '@/state/player';
import { showToast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { getVideoElement, qualityLabel, setVideoQuality, togglePictureInPicture, useHasVideo, useVideo } from '@/state/video';
import { useYouTubeQueue } from '@/state/youtubeQueue';

const LyricsPanel = lazy(() => import('@/shell/LyricsPanel').then((m) => ({ default: m.LyricsPanel })));

const AMBIENT_KEY = 'hemu:ambient-light';
const RESUME_KEY = 'hemu:yt-resume';

export interface ResumeEntry {
  sec: number;
  duration?: number;
  title?: string;
  artist?: string;
  thumbnail?: string;
  at: number;
}

function readResumeMap(): Record<string, ResumeEntry> {
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ResumeEntry>) : {};
  } catch {
    return {};
  }
}

function saveResumePosition(
  videoId: string,
  sec: number,
  duration: number,
  meta?: { title?: string; artist?: string; thumbnail?: string },
) {
  if (!videoId || !Number.isFinite(duration) || duration < 90) return;
  try {
    const map = readResumeMap();
    if (sec < 10 || sec > duration - 15) {
      delete map[videoId];
    } else {
      map[videoId] = {
        sec: Math.floor(sec),
        duration: Math.floor(duration),
        title: meta?.title || map[videoId]?.title,
        artist: meta?.artist || map[videoId]?.artist,
        thumbnail: meta?.thumbnail || map[videoId]?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        at: Date.now(),
      };
      const keys = Object.keys(map);
      if (keys.length > 50) {
        keys.sort((a, b) => (map[a]?.at ?? 0) - (map[b]?.at ?? 0));
        for (const k of keys.slice(0, keys.length - 50)) delete map[k];
      }
    }
    localStorage.setItem(RESUME_KEY, JSON.stringify(map));
  } catch {}
}

function parseChapters(description: string): VideoChapter[] {
  if (!description) return [];
  const chapters: VideoChapter[] = [];
  const seen = new Set<number>();
  for (const line of description.split('\n')) {
    const m = line.match(/\b((?:\d{1,2}:)?\d{1,2}:\d{2})\b/);
    if (!m) continue;
    const sec = parseTimestampSec(m[1]!);
    if (seen.has(sec)) continue;
    seen.add(sec);
    const label = line
      .replace(m[0], '')
      .replace(/^[\s\-–—:|•]+|[\s\-–—:|•]+$/g, '')
      .trim();
    if (label) chapters.push({ sec, label });
  }
  chapters.sort((a, b) => a.sec - b.sec);
  return chapters.length >= 2 ? chapters : [];
}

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
  const [lightsOff, setLightsOff] = useState(false);
  const [ambientLight, setAmbientLight] = useState(() => {
    try {
      return localStorage.getItem(AMBIENT_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [loopVideo, setLoopVideo] = useState(false);
  const [videoFill, setVideoFill] = useState(false);
  const [showRemaining, setShowRemaining] = useState(false);
  const [asideTab, setAsideTab] = useState<'up-next' | 'lyrics'>('up-next');
  const [holding2x, setHolding2x] = useState(false);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'mid' }>({ time: 0, side: 'mid' });
  const [seekRipple, setSeekRipple] = useState<'back' | 'fwd' | null>(null);
  const [idle, setIdle] = useState(false);
  const [menuOpen, setMenuOpen] = useState<'speed' | 'quality' | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoBoxRef = useRef<HTMLDivElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevRateRef = useRef<number>(1);
  const suppressClickRef = useRef(false);
  const rippleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loopVideoRef = useRef(loopVideo);
  loopVideoRef.current = loopVideo;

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
  const volume = usePlayer((s) => s.volume);
  const playbackRate = usePlayer((s) => s.playbackRate);
  const abLoop = usePlayer((s) => s.abLoop);
  const videoCenterControls = useUi((s) => s.videoCenterControls);
  const videoBarLayout = useUi((s) => s.videoBarLayout);
  const heights = useVideo((s) => s.heights);
  const quality = useVideo((s) => s.quality);
  const activeHeight = useVideo((s) => s.activeHeight);
  const videoAvailable = useHasVideo(id ?? nowPlaying?.videoId);
  const watchInfo = useYouTubeWatchInfo(id);
  const timeRef = useRef<HTMLButtonElement>(null);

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
        const left = showRemaining ? `-${clock(Math.max(0, dur - cur))}` : clock(cur);
        timeRef.current.textContent = `${left} / ${clock(dur)}`;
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
  }, [playing, nowPlaying?.videoId, nowPlaying?.durationSec, showRemaining]);

  const triggerSeekRipple = useCallback((dir: 'back' | 'fwd') => {
    setSeekRipple(dir);
    if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
    rippleTimerRef.current = setTimeout(() => setSeekRipple(null), 650);
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const cur = getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0;
      usePlayer.getState().seek(Math.max(0, cur + delta));
      triggerSeekRipple(delta < 0 ? 'back' : 'fwd');
    },
    [triggerSeekRipple],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (useUi.getState().fullScreen) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seekBy]);

  // Live Ambient Light: sample playing <video> frames into a tiny offscreen canvas at ~6fps
  useEffect(() => {
    if (!ambientLight || isShort || !videoAvailable || !playing) return;
    const canvas = ambientCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sample = () => {
      const videoEl = getVideoElement();
      if (videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && videoEl.videoWidth > 0) {
        try {
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        } catch {
          // Ignore transient draw errors
        }
      }
    };
    sample();
    const timer = setInterval(sample, 160);
    return () => clearInterval(timer);
  }, [ambientLight, isShort, videoAvailable, playing]);

  // Continue Watching: persist and restore playback position for long videos (> 90s)
  const resumedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!id || nowPlaying?.videoId !== id) return;
    const audio = getAudio();
    if (!audio) return;
    if (resumedForRef.current !== id) {
      const saved = readResumeMap()[id];
      const tryRestore = () => {
        if (resumedForRef.current === id) return;
        const dur = audio.duration;
        if (saved && Number.isFinite(dur) && dur >= 90 && saved.sec > 10 && saved.sec < dur - 15) {
          resumedForRef.current = id;
          if (Math.abs(audio.currentTime - saved.sec) > 5) {
            usePlayer.getState().seek(saved.sec);
            showToast(`Resumed from ${clock(saved.sec)}`, 'info');
          }
        } else if (Number.isFinite(dur) && dur > 0) {
          resumedForRef.current = id;
        }
      };
      tryRestore();
      audio.addEventListener('loadedmetadata', tryRestore, { once: true });
    }
    const meta = {
      title: watchInfo.data?.title || nowPlaying?.title,
      artist: watchInfo.data?.channel || nowPlaying?.artist,
      thumbnail: nowPlaying?.artworkUrl ?? undefined,
    };
    const timer = setInterval(() => {
      saveResumePosition(id, audio.currentTime, audio.duration, meta);
    }, 5000);
    return () => {
      clearInterval(timer);
      saveResumePosition(id, audio.currentTime, audio.duration, meta);
    };
  }, [id, nowPlaying?.videoId, nowPlaying?.title, nowPlaying?.artist, nowPlaying?.artworkUrl, watchInfo.data?.title, watchInfo.data?.channel]);

  const captureScreenshot = useCallback(() => {
    const videoEl = getVideoElement();
    if (videoEl.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || videoEl.videoWidth === 0) {
      showToast('Video frame not ready yet', 'info');
      return;
    }
    try {
      const c = document.createElement('canvas');
      c.width = videoEl.videoWidth;
      c.height = videoEl.videoHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/png');
      const a = document.createElement('a');
      const safeTitle = (nowPlaying?.title || 'video').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40);
      a.href = url;
      a.download = `${safeTitle}-${clock(videoEl.currentTime).replace(':', '-')}.png`;
      a.click();
      showToast('Screenshot saved', 'success');
    } catch {
      showToast('Could not capture frame', 'error');
    }
  }, [nowPlaying?.title]);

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
  const chapters = useMemo(() => parseChapters(description), [description]);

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

  // Loop Video or Auto-Play Next Video when track ends
  useEffect(() => {
    return onTrackEnded(() => {
      if (loopVideoRef.current) {
        usePlayer.getState().seek(0);
        const audio = getAudio();
        if (audio?.paused) void audio.play().catch(() => {});
        return;
      }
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
  const toggleBtn = (on: boolean) =>
    `grid size-7 place-items-center rounded-full transition ${
      on
        ? 'bg-white/20 text-white backdrop-blur-md ring-1 ring-white/25 shadow-sm'
        : 'text-white/75 hover:bg-white/10 hover:text-white'
    }`;

  const videoPlayerBox = (
    <div className={`relative isolate ${theater ? '-mx-(--body-gutter)' : ''} ${theater && lightsOff ? 'z-30' : ''}`}>
      {ambientLight && !isShort && id && (
        <>
          <img
            src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
            alt=""
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 -z-2 size-full scale-105 rounded-3xl object-cover blur-3xl transition-opacity duration-500 ${
              theater ? 'opacity-45' : 'opacity-25'
            }`}
          />
          <canvas
            ref={ambientCanvasRef}
            width={32}
            height={18}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 -z-1 size-full scale-105 rounded-3xl object-cover blur-3xl transition-opacity duration-500 ${
              videoAvailable ? (theater ? 'opacity-70' : 'opacity-50') : 'opacity-0'
            }`}
          />
        </>
      )}
      <div
        ref={videoBoxRef}
        className={`group relative overflow-hidden bg-black ${
          isShort
            ? 'mx-auto aspect-[9/16] h-[min(78vh,680px)] rounded-2xl'
            : theater
              ? 'h-[calc(100dvh-132px)] min-h-[420px] w-full rounded-none'
              : 'aspect-video w-full rounded-2xl'
        }`}
        style={hideTheaterChrome ? { cursor: 'none' } : undefined}
        onPointerMove={wakeVideo}
        onPointerDown={(e) => {
          wakeVideo();
          if (e.button !== 0) return;
          if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
          holdTimerRef.current = setTimeout(() => {
            holdTimerRef.current = null;
            prevRateRef.current = usePlayer.getState().playbackRate;
            usePlayer.getState().setPlaybackRate(2.0);
            setHolding2x(true);
            suppressClickRef.current = true;
          }, 280);
        }}
        onPointerUp={() => {
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          if (holding2x) {
            usePlayer.getState().setPlaybackRate(prevRateRef.current || 1);
            setHolding2x(false);
          }
        }}
        onPointerCancel={() => {
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          if (holding2x) {
            usePlayer.getState().setPlaybackRate(prevRateRef.current || 1);
            setHolding2x(false);
          }
        }}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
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
        onTouchEnd={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const touch = e.changedTouches[0];
          if (!touch || rect.width <= 0) return;
          const relX = (touch.clientX - rect.left) / rect.width;
          const side: 'left' | 'right' | 'mid' = relX < 0.35 ? 'left' : relX > 0.65 ? 'right' : 'mid';
          const now = Date.now();
          if (side !== 'mid' && lastTapRef.current.side === side && now - lastTapRef.current.time < 300) {
            e.preventDefault();
            seekBy(side === 'left' ? -10 : 10);
            lastTapRef.current = { time: 0, side: 'mid' };
          } else {
            lastTapRef.current = { time: now, side };
          }
        }}
      >
      {!videoAvailable && (
        <img
          src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
          alt={title}
          className={`absolute inset-0 size-full ${theater && videoFill ? 'object-cover' : 'object-contain'}`}
        />
      )}
      <VideoSurface fit={theater && videoFill ? 'cover' : 'contain'} className={`size-full ${videoAvailable ? 'opacity-100' : 'opacity-0'}`} />
      {holding2x && (
        <div className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
          2x &gt;&gt;
        </div>
      )}
      {seekRipple && (
        <div
          className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full bg-black/70 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md ${
            seekRipple === 'back' ? 'left-8' : 'right-8'
          }`}
        >
          {seekRipple === 'back' ? '-5s' : '+5s'}
        </div>
      )}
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
          chapters={chapters}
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
            <button
              ref={timeRef}
              type="button"
              onClick={() => setShowRemaining((v) => !v)}
              title="Click to toggle remaining time"
              className="ml-1 rounded-md px-1 py-0.5 text-[11px] font-medium tabular-nums text-white/90 hover:bg-white/10"
            >
              0:00 / 0:00
            </button>
          </div>

          {videoBarLayout === 'inline' && (
            <WaveformScrubber compact liveSync={false} chapters={chapters} className="mx-2 min-w-[80px] flex-1 max-sm:hidden" />
          )}

          <div className="relative flex flex-none items-center gap-0.5" onPointerDown={(e) => e.stopPropagation()}>
            {/* Volume + Inline Hover Slider */}
            <div className="group/vol flex items-center rounded-lg hover:bg-white/10">
              <button
                type="button"
                aria-label={muted ? 'Unmute (M)' : 'Mute (M)'}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                onClick={() => usePlayer.getState().toggleMute()}
                className="grid size-7 place-items-center rounded-lg text-white/85 hover:text-white"
              >
                {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => usePlayer.getState().setVolume(Number(e.target.value))}
                className="w-0 opacity-0 accent-white transition-all duration-150 group-hover/vol:mr-1.5 group-hover/vol:w-16 group-hover/vol:opacity-100 focus:mr-1.5 focus:w-16 focus:opacity-100 cursor-pointer"
              />
            </div>

            {/* Loop */}
            <button
              type="button"
              aria-label="Loop video"
              aria-pressed={loopVideo}
              title={loopVideo ? 'Loop: On' : 'Loop: Off'}
              onClick={() => {
                setLoopVideo((v) => {
                  const next = !v;
                  showToast(next ? 'Video loop on' : 'Video loop off', 'info');
                  return next;
                });
              }}
              className={toggleBtn(loopVideo)}
            >
              <Repeat size={14} />
            </button>

            {/* A-B Loop */}
            <button
              type="button"
              aria-label="A-B Loop"
              aria-pressed={abLoop.a !== null}
              title={
                abLoop.a === null
                  ? 'Set A-B Loop start (A)'
                  : abLoop.b === null
                    ? `A=${clock(abLoop.a)} — Click to set end (B)`
                    : `A-B Loop ${clock(abLoop.a)}–${clock(abLoop.b)} (click to clear)`
              }
              onClick={() => {
                const p = usePlayer.getState();
                if (abLoop.a === null) {
                  p.setLoopA();
                  showToast('Loop A point set', 'info');
                } else if (abLoop.b === null) {
                  p.setLoopB();
                  const nextB = usePlayer.getState().abLoop.b;
                  showToast(nextB ? `Looping ${clock(abLoop.a)} – ${clock(nextB)}` : 'Move past A to set B', 'info');
                } else {
                  p.clearAbLoop();
                  showToast('A-B loop cleared', 'info');
                }
              }}
              className={`h-7 rounded-full px-1.5 text-[10px] font-bold tracking-tight transition ${
                abLoop.a !== null
                  ? 'bg-white/20 text-white backdrop-blur-md ring-1 ring-white/25 shadow-sm'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              {abLoop.a === null ? 'A-B' : abLoop.b === null ? 'A…' : 'A-B'}
            </button>

            {/* Speed Picker */}
            <div className="relative">
              <button
                type="button"
                aria-label="Playback speed"
                title="Playback speed"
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

            {/* Ambient Light Toggle */}
            {!isShort && (
              <button
                type="button"
                aria-label="Ambient light"
                aria-pressed={ambientLight}
                title={ambientLight ? 'Ambient light: On' : 'Ambient light: Off'}
                onClick={() => {
                  setAmbientLight((v) => {
                    const next = !v;
                    try {
                      localStorage.setItem(AMBIENT_KEY, String(next));
                    } catch {}
                    return next;
                  });
                }}
                className={toggleBtn(ambientLight)}
              >
                <Sparkles size={14} />
              </button>
            )}

            {/* Lights Off (Theater Cinema Dimming) */}
            {theater && !isShort && (
              <button
                type="button"
                aria-label="Cinema dimming"
                aria-pressed={lightsOff}
                title={lightsOff ? 'Lights on' : 'Lights off'}
                onClick={() => setLightsOff((v) => !v)}
                className={toggleBtn(lightsOff)}
              >
                <Moon size={14} />
              </button>
            )}

            {/* Fill / Fit (Crop black bars in Theater) */}
            {theater && !isShort && (
              <button
                type="button"
                aria-label={videoFill ? 'Fit video' : 'Fill video'}
                aria-pressed={videoFill}
                title={videoFill ? 'Fit to frame' : 'Fill black space'}
                onClick={() => setVideoFill((v) => !v)}
                className={toggleBtn(videoFill)}
              >
                <Scan size={14} />
              </button>
            )}

            {/* Frame Screenshot */}
            <button
              type="button"
              aria-label="Capture frame"
              title="Save frame screenshot"
              onClick={captureScreenshot}
              className="grid size-7 place-items-center rounded-full text-white/75 hover:bg-white/10 hover:text-white max-sm:hidden"
            >
              <Camera size={14} />
            </button>

            <button
              type="button"
              aria-label="Picture-in-Picture (P)"
              title="Picture-in-Picture (P)"
              onClick={() => void togglePictureInPicture()}
              className="grid size-7 place-items-center rounded-full text-white/75 hover:bg-white/10 hover:text-white"
            >
              <PictureInPicture2 size={15} />
            </button>
            {!isShort && (
              <button
                type="button"
                aria-label={theater ? 'Exit Theater mode (T)' : 'Theater mode (T)'}
                aria-pressed={theater}
                title={theater ? 'Exit Theater mode (T)' : 'Theater mode (T)'}
                onClick={() => setTheater((v) => !v)}
                className={toggleBtn(theater)}
              >
                <RectangleHorizontal size={15} />
              </button>
            )}
            <button
              type="button"
              aria-label="Full screen (F)"
              title="Full screen (F)"
              onClick={() => {
                if (document.fullscreenElement) {
                  void document.exitFullscreen().catch(() => {});
                }
                useUi.getState().setFullScreen(true);
              }}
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
      {theater && lightsOff && (
        <div
          className="fixed inset-0 z-20 bg-black/82 backdrop-blur-[2px] transition-opacity duration-300"
          onClick={() => setLightsOff(false)}
          aria-hidden="true"
        />
      )}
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

        {/* Right: YT Queue / Lyrics + Auto-Play + Related Videos */}
        <aside aria-label="Up Next" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-0.5">
              <button
                type="button"
                onClick={() => setAsideTab('up-next')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  asideTab === 'up-next' ? 'bg-white/15 text-primary' : 'text-secondary hover:text-primary'
                }`}
              >
                Up Next
              </button>
              <button
                type="button"
                onClick={() => setAsideTab('lyrics')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  asideTab === 'lyrics' ? 'bg-white/15 text-primary' : 'text-secondary hover:text-primary'
                }`}
              >
                Lyrics
              </button>
            </div>
            {asideTab === 'up-next' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary">
                <input
                  type="checkbox"
                  checked={autoPlayNext}
                  onChange={(e) => useYouTubeQueue.getState().setAutoPlayNext(e.target.checked)}
                  className="accent-key"
                />
                Auto-play
              </label>
            )}
          </div>

          {asideTab === 'lyrics' ? (
            <div className="flex h-[520px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              <Suspense fallback={null}>
                <LyricsPanel variant="panel" />
              </Suspense>
            </div>
          ) : (
            <>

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
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
