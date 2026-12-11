import { ArrowLeft, ChevronDown, ChevronUp, Maximize2, Pause, PictureInPicture2, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { VideoSurface } from '@/components/music/VideoSurface';
import { playTrack } from '@/components/music/play';
import { useYouTubeWatchInfo } from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';
import { usePlayer } from '@/state/player';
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

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const videoAvailable = useHasVideo(id ?? nowPlaying?.videoId);
  const watchInfo = useYouTubeWatchInfo(id);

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
            onClick={() => useUi.getState().setFullScreen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-key px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <Maximize2 size={14} />
            Theater
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-6 max-xl:grid-cols-[minmax(0,1fr)_280px] max-lg:grid-cols-1">
        {/* Left: 16:9 Player + Title + Channel + Description */}
        <div className="flex min-w-0 flex-col gap-4">
          <div
            className="group relative aspect-video w-full overflow-hidden rounded-2xl bg-black"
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
            <button
              type="button"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={(e) => {
                e.stopPropagation();
                usePlayer.getState().togglePlay();
              }}
              className="absolute right-3 bottom-3 grid size-10 place-items-center rounded-xl bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100"
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
          </div>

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
