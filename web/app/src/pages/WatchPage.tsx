import { ArrowLeft, ChevronDown, ChevronUp, Maximize2, Pause, PictureInPicture2, Play, RectangleHorizontal, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { VideoSurface } from '@/components/music/VideoSurface';
import { playTrack } from '@/components/music/play';
import { useYouTubeWatchInfo } from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';
import { WaveformScrubber } from '@/shell/WaveformScrubber';
import { clock } from '@/shell/useScrubber';
import { getAudio, getPlayhead, usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { togglePictureInPicture, useHasVideo } from '@/state/video';

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [descOpen, setDescOpen] = useState(false);
  const [theater, setTheater] = useState(false);

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const muted = usePlayer((s) => s.muted);
  const videoAvailable = useHasVideo(id ?? nowPlaying?.videoId);
  const watchInfo = useYouTubeWatchInfo(id);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const audio = getAudio();
      const head = getPlayhead();
      const cur = head?.sec ?? audio?.currentTime ?? 0;
      const dur = audio && Number.isFinite(audio.duration) ? audio.duration : (nowPlaying?.durationSec ?? 0);
      if (timeRef.current) {
        timeRef.current.textContent = `${clock(cur)} / ${clock(dur)}`;
      }
      if (!head?.paused) frame = requestAnimationFrame(tick);
    };
    tick();
    const audio = getAudio();
    audio?.addEventListener('timeupdate', tick);
    audio?.addEventListener('seeked', tick);
    return () => {
      cancelAnimationFrame(frame);
      audio?.removeEventListener('timeupdate', tick);
      audio?.removeEventListener('seeked', tick);
    };
  }, [playing, nowPlaying?.videoId, nowPlaying?.durationSec]);

  const seekBy = (delta: number) => {
    const cur = getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0;
    usePlayer.getState().seek(Math.max(0, cur + delta));
  };

  // If user navigated directly to /watch/:id, start playing it when metadata arrives
  useEffect(() => {
    if (!id) return;
    if (nowPlaying?.videoId === id) return;
    const title = watchInfo.data?.title || 'YouTube Video';
    const channel = watchInfo.data?.channel || '';
    usePlayer.getState().playTrack(
      {
        videoId: id,
        title,
        artists: channel ? [{ id: null, name: channel }] : [],
        album: null,
        durationSec: null,
        explicit: false,
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        index: null,
        plays: null,
      },
      { title, type: 'other' },
    );
  }, [id, nowPlaying?.videoId, watchInfo.data?.title, watchInfo.data?.channel]);

  const title = watchInfo.data?.title || nowPlaying?.title || 'Loading video...';
  const channel = watchInfo.data?.channel || nowPlaying?.artist || '';
  const views = watchInfo.data?.viewCount || '';
  const description = watchInfo.data?.description || '';
  const related = watchInfo.data?.related ?? [];

  const handlePlayRelated = (item: MusicItem) => {
    playTrack(item);
    navigate(`/watch/${item.id}`);
  };

  const videoPlayerBox = (
    <div
      className={`group relative overflow-hidden rounded-2xl bg-black ${
        theater ? 'h-[min(74vh,56.25vw)] w-full' : 'aspect-video w-full'
      }`}
      onClick={() => usePlayer.getState().togglePlay()}
    >
      {videoAvailable ? (
        <VideoSurface fit="contain" className="size-full" />
      ) : (
        <img
          src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
          alt={title}
          className="size-full object-contain"
        />
      )}
      <div
        className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-6 transition-opacity duration-150 ${
          playing ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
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

      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-5 pb-1.5 transition-opacity duration-150 ${
          playing ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
        }`}
      >
        <WaveformScrubber compact liveSync={false} className="w-full" />
        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => usePlayer.getState().previous()}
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
              onClick={() => usePlayer.getState().next()}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <SkipForward size={15} />
            </button>
            <span ref={timeRef} className="ml-1.5 text-[11px] font-medium tabular-nums text-white/90">
              0:00 / 0:00
            </span>
          </div>
          <div className="flex items-center gap-1">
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
            <button
              type="button"
              aria-label={theater ? 'Exit Theater mode' : 'Theater mode'}
              onClick={() => setTheater((v) => !v)}
              className="grid size-7 place-items-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white"
            >
              <RectangleHorizontal size={15} />
            </button>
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
  );

  return (
    <div className="mx-(--body-gutter) flex flex-col gap-5 pb-28 pt-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/youtube')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-white/10"
        >
          <ArrowLeft size={14} />
          Back to YouTube
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePictureInPicture()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-white/10"
          >
            <PictureInPicture2 size={14} />
            PiP
          </button>
          <button
            type="button"
            onClick={() => setTheater((v) => !v)}
            aria-pressed={theater}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              theater ? 'border-key bg-key/20 text-white' : 'border-white/15 bg-white/5 text-primary hover:bg-white/10'
            }`}
          >
            <RectangleHorizontal size={14} />
            Theater
          </button>
          <button
            type="button"
            onClick={() => useUi.getState().setFullScreen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-key px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <Maximize2 size={14} />
            Full Screen
          </button>
        </div>
      </div>

      {theater && videoPlayerBox}

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-6 max-xl:grid-cols-[minmax(0,1fr)_280px] max-lg:grid-cols-1">
        {/* Left: 16:9 Player (when not theater) + Title + Channel + Description */}
        <div className="flex min-w-0 flex-col gap-4">
          {!theater && videoPlayerBox}

          <div className="flex flex-col gap-2">
            <h1 className="text-lg font-bold leading-snug text-primary">{title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              {channel && <span className="font-semibold text-primary">{channel}</span>}
              {channel && views && <span>•</span>}
              {views && <span>{views}</span>}
            </div>
            {description && (
              <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 text-xs leading-relaxed text-secondary">
                <p className={descOpen ? 'whitespace-pre-wrap' : 'line-clamp-3 whitespace-pre-wrap'}>{description}</p>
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

        {/* Right: Up Next / Related Videos */}
        <aside aria-label="Up Next" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-primary">Up Next</h2>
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
            <div className="flex flex-col gap-2.5">
              {related.slice(0, 16).map((item) => {
                const dur = formatDuration(item.durationSec);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePlayRelated(item)}
                    className="group grid grid-cols-[140px_minmax(0,1fr)] gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-white/5"
                  >
                    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-quinary">
                      <Artwork src={item.thumbnail} displayWidth={280} aspect={16 / 9} radius="8px" />
                      {dur && (
                        <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 text-[10px] font-medium text-white">
                          {dur}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-xs font-medium leading-snug text-primary group-hover:underline">
                        {item.title}
                      </div>
                      {item.subtitle && <div className="mt-1 truncate text-[11px] text-secondary">{item.subtitle}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
