import { Clock, Flame, ListPlus, Play, Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { EmptyState, LoadError, NeedsExtension } from '@/components/music/States';
import {
  useSignedIn,
  useYouTubeFeed,
  useYouTubeReady,
  useYouTubeSuggestions,
  useYouTubeVideoSearch,
} from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';
import { usePlayer } from '@/state/player';
import { useYouTubeQueue } from '@/state/youtubeQueue';

const CATEGORIES = ['All', 'Subscriptions', 'Shorts', 'Music', 'Gaming', 'Tech', 'Podcasts', 'Movies'] as const;
const AUTO_SCROLL_PAGES = 3;

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function YouTubeSearchBox({ onSearch }: { onSearch: (q: string) => void }) {
  const [draft, setDraft] = useState('');
  const [debouncedDraft, setDebouncedDraft] = useState('');
  const [suggestOpen, setSuggestOpen] = useState(false);

  useEffect(() => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setDebouncedDraft('');
      return;
    }
    const t = setTimeout(() => setDebouncedDraft(trimmed), 75);
    return () => clearTimeout(t);
  }, [draft]);

  const suggestions = useYouTubeSuggestions(debouncedDraft);
  const suggestList = suggestions.data ?? [];

  return (
    <div className="relative">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSuggestOpen(false);
          onSearch(draft.trim());
        }}
      >
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-secondary" />
          <input
            type="search"
            value={draft}
            onFocus={() => setSuggestOpen(true)}
            onBlur={() => setTimeout(() => setSuggestOpen(false), 160)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSuggestOpen(false);
            }}
            onChange={(e) => {
              const val = e.target.value;
              setDraft(val);
              setSuggestOpen(true);
              if (!val.trim()) onSearch('');
            }}
            placeholder="Search YouTube videos..."
            className="w-72 rounded-xl border border-white/15 bg-white/5 py-1.5 pr-3 pl-8 text-xs text-primary outline-none placeholder:text-secondary focus:border-key max-sm:w-44"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-key px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
        >
          Search
        </button>
      </form>

      {suggestOpen && debouncedDraft && suggestList.length > 0 && (
        <div
          className="absolute top-full left-0 z-30 mt-1.5 w-72 overflow-hidden rounded-xl border border-white/15 bg-surface p-1 shadow-xl backdrop-blur-xl max-sm:w-56"
          role="listbox"
          aria-label="YouTube search suggestions"
        >
          {suggestList.slice(0, 8).map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => {
                e.preventDefault();
                setDraft(s);
                onSearch(s);
                setSuggestOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-primary hover:bg-white/10"
            >
              <Search size={12} className="flex-none text-secondary" />
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function YouTubePage() {
  const navigate = useNavigate();
  const { missing } = useYouTubeReady();
  const signedIn = useSignedIn();
  const [category, setCategory] = useState<string>('All');
  const [query, setQuery] = useState('');
  const [resumeTick, setResumeTick] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const continueWatching = (() => {
    void resumeTick;
    try {
      const raw = localStorage.getItem('hemu:yt-resume');
      if (!raw) return [];
      const map = JSON.parse(raw) as Record<string, { sec: number; duration?: number; title?: string; artist?: string; thumbnail?: string; at: number }>;
      return Object.entries(map)
        .filter(([, v]) => v && v.sec > 0)
        .sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0))
        .slice(0, 8)
        .map(([videoId, v]) => ({
          id: videoId,
          sec: v.sec,
          duration: v.duration ?? 0,
          title: v.title || `Video ${videoId}`,
          artist: v.artist || 'YouTube',
          thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        }));
    } catch {
      return [];
    }
  })();

  const feed = useYouTubeFeed(category);
  const search = useYouTubeVideoSearch(query, query.trim().length > 0);
  const searching = query.trim().length > 0;
  const activeQuery = searching ? search : feed;

  // Infinite scroll automatically for the first 3 pages, then show Load More button
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !activeQuery.hasNextPage || activeQuery.isFetchingNextPage) return;
    const pagesLoaded = activeQuery.data?.pages.length ?? 0;
    if (pagesLoaded >= AUTO_SCROLL_PAGES) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void activeQuery.fetchNextPage();
        }
      },
      { rootMargin: '400px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    activeQuery.hasNextPage,
    activeQuery.isFetchingNextPage,
    activeQuery.data?.pages.length,
    activeQuery.fetchNextPage,
  ]);

  const handleOpenVideo = (item: MusicItem, isShort = false, list?: MusicItem[]) => {
    useYouTubeQueue.getState().playItem(item, list);
    void usePlayer.getState().playVideo(item.id, {
      title: item.title,
      artist: item.artists[0]?.name ?? item.subtitle,
      artworkUrl: item.thumbnail,
      durationSec: item.durationSec ?? undefined,
    });
    navigate(`/watch/${item.id}${isShort ? '?short=1' : ''}`);
  };

  if (missing) {
    return (
      <div className="mx-(--body-gutter) pb-24 pt-2">
        <PageHeader title="YouTube" />
        <NeedsExtension what="and watch YouTube videos" />
      </div>
    );
  }

  const videos = searching
    ? (search.data?.pages.flatMap((p) => p.data) ?? [])
    : (feed.data?.pages.flatMap((p) => p.data.videos) ?? []);
  const shorts = searching ? [] : (feed.data?.pages[0]?.data.shorts ?? []);
  const isLoading = activeQuery.isLoading;
  const error = activeQuery.error;
  const pagesCount = activeQuery.data?.pages.length ?? 0;

  return (
    <div className="mx-(--body-gutter) flex flex-col gap-6 pb-28 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="YouTube" />
        <YouTubeSearchBox onSearch={setQuery} />
      </div>

      {!searching && (
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                category === cat
                  ? 'bg-key text-white'
                  : 'border border-white/15 bg-white/5 text-primary hover:bg-white/10'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {error && (
        <LoadError
          error={error}
          onRetry={() => void activeQuery.refetch()}
        />
      )}

      {isLoading && (
        <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1" aria-busy="true">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <SkeletonBlock aspectRatio="16 / 9" radius="var(--radius-artwork-medium)" />
              <SkeletonLine lineHeight={18} fontSize={14} width="85%" />
              <SkeletonLine lineHeight={14} fontSize={12} width="55%" />
            </div>
          ))}
        </div>
      )}

      {!searching && !isLoading && !error && continueWatching.length > 0 && (
        <section aria-label="Continue Watching" className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-base font-semibold text-primary">
            <Clock size={17} className="text-key" />
            <span>Continue Watching</span>
          </div>
          <div className="grid grid-cols-4 gap-4 max-xl:grid-cols-3 max-md:grid-cols-2 max-sm:grid-cols-1">
            {continueWatching.map((cw) => {
              const pct = cw.duration > 0 ? Math.min(100, Math.round((cw.sec / cw.duration) * 100)) : 0;
              const item: MusicItem = {
                kind: 'video',
                id: cw.id,
                title: cw.title,
                subtitle: cw.artist,
                artists: cw.artist ? [{ id: null, name: cw.artist }] : [],
                album: null,
                thumbnail: cw.thumbnail,
                wide: true,
                durationSec: cw.duration || null,
                explicit: false,
              };
              return (
                <div key={cw.id} className="group relative flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenVideo(item, false)}
                    className="relative overflow-hidden rounded-xl bg-black text-left"
                  >
                    <Artwork src={cw.thumbnail} displayWidth={300} aspect={16 / 9} radius="var(--radius-artwork-medium)" />
                    <span className="absolute right-2 bottom-2.5 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                      {formatDuration(cw.sec)}
                      {cw.duration > 0 ? ` / ${formatDuration(cw.duration)}` : ''}
                    </span>
                    {pct > 0 && (
                      <span className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                        <span className="block h-full bg-key" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${cw.title}`}
                    title="Remove from Continue Watching"
                    onClick={() => {
                      try {
                        const raw = localStorage.getItem('hemu:yt-resume');
                        if (raw) {
                          const map = JSON.parse(raw) as Record<string, unknown>;
                          delete map[cw.id];
                          localStorage.setItem('hemu:yt-resume', JSON.stringify(map));
                          setResumeTick((t) => t + 1);
                        }
                      } catch {}
                    }}
                    className="absolute top-2 right-2 hidden size-6 place-items-center rounded-full bg-black/75 text-white group-hover:grid hover:bg-black"
                  >
                    <X size={12} />
                  </button>
                  <div className="truncate text-xs font-semibold text-primary">{cw.title}</div>
                  <div className="truncate text-[11px] text-secondary">{cw.artist}</div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!isLoading && !error && shorts.length > 0 && (
        <section aria-label="Shorts" className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-base font-semibold text-primary">
            <Flame size={18} className="text-key" />
            <span>Shorts</span>
          </div>
          <div className="grid grid-cols-5 gap-3 max-lg:grid-cols-3 max-sm:grid-cols-2">
            {shorts.slice(0, 10).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpenVideo(item, true, shorts)}
                className="group flex flex-col gap-1.5 text-left"
              >
                <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-quinary">
                  <Artwork src={item.thumbnail} displayWidth={320} aspect={9 / 16} radius="12px" />
                  <span className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-xl bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={13} />
                  </span>
                </div>
                <div className="line-clamp-2 text-xs font-medium text-primary group-hover:underline">{item.title}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {!isLoading && !error && videos.length > 0 && (
        <section aria-label="YouTube Feed" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-primary">
              {searching
                ? `Results for “${query}”`
                : category === 'Subscriptions'
                  ? 'Subscriptions'
                  : signedIn
                    ? 'Your YouTube Feed'
                    : 'Trending Videos'}
            </h2>
            {!searching && !signedIn && (
              <span className="text-xs text-secondary">Sign in to YouTube in the extension for your personal feed</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {videos.map((item) => {
              const dur = formatDuration(item.durationSec);
              return (
                <div key={item.id} className="group flex flex-col gap-2 text-left">
                  <button
                    type="button"
                    onClick={() => handleOpenVideo(item, false)}
                    className="relative aspect-video w-full overflow-hidden rounded-xl bg-quinary text-left"
                  >
                    <Artwork src={item.thumbnail} displayWidth={480} aspect={16 / 9} radius="12px" />
                    {dur && (
                      <span className="absolute right-2 bottom-2 rounded-lg bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                        {dur}
                      </span>
                    )}
                  </button>
                  <div className="flex items-start justify-between gap-2 px-0.5">
                    <button
                      type="button"
                      onClick={() => handleOpenVideo(item, false)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="line-clamp-2 text-[14px] font-medium leading-snug text-primary group-hover:underline">
                        {item.title}
                      </div>
                      {item.subtitle && <div className="mt-0.5 truncate text-[12px] text-secondary">{item.subtitle}</div>}
                    </button>
                    <div className="flex flex-none items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        title="Play next in YT Queue"
                        aria-label="Play next in YT Queue"
                        onClick={() => useYouTubeQueue.getState().playNext(item)}
                        className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-secondary hover:bg-white/15 hover:text-primary"
                      >
                        <ListPlus size={13} />
                      </button>
                      <button
                        type="button"
                        title="Add to YT Queue"
                        aria-label="Add to YT Queue"
                        onClick={() => useYouTubeQueue.getState().addToQueue(item)}
                        className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/5 text-secondary hover:bg-white/15 hover:text-primary"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!isLoading && !error && videos.length === 0 && shorts.length === 0 && (
        <EmptyState title="No Videos Found" detail="Try another category or search term." />
      )}

      <div ref={sentinelRef} className="h-2" />

      {!isLoading && activeQuery.hasNextPage && (pagesCount >= AUTO_SCROLL_PAGES || activeQuery.isFetchingNextPage) && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={activeQuery.isFetchingNextPage}
            onClick={() => void activeQuery.fetchNextPage()}
            className="rounded-xl border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-primary hover:bg-white/10 disabled:opacity-50"
          >
            {activeQuery.isFetchingNextPage ? 'Loading more…' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
}
