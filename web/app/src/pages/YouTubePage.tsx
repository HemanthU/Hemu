import { Flame, Play, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { Artwork } from '@/components/music/Artwork';
import { EmptyState, LoadError, NeedsExtension } from '@/components/music/States';
import { playTrack } from '@/components/music/play';
import { useYouTubeFeed, useYouTubeReady, useYouTubeVideoSearch } from '@/data/music/queries';
import type { MusicItem } from '@/data/music/types';

const CATEGORIES = ['All', 'Shorts', 'Music', 'Gaming', 'Tech', 'Podcasts', 'Movies'] as const;

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function YouTubePage() {
  const navigate = useNavigate();
  const { missing } = useYouTubeReady();
  const [category, setCategory] = useState<string>('All');
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');

  const handleOpenVideo = (item: MusicItem) => {
    playTrack(item);
    navigate(`/watch/${item.id}`);
  };

  const feed = useYouTubeFeed(category);
  const search = useYouTubeVideoSearch(query, query.trim().length > 0);
  const searching = query.trim().length > 0;

  if (missing) {
    return (
      <div className="mx-(--body-gutter) pb-24 pt-2">
        <PageHeader title="YouTube" />
        <NeedsExtension what="and watch YouTube videos" />
      </div>
    );
  }

  const videos = searching ? (search.data ?? []) : (feed.data?.videos ?? []);
  const shorts = searching ? [] : (feed.data?.shorts ?? []);
  const isLoading = searching ? search.isLoading : feed.isLoading;
  const error = searching ? search.error : feed.error;

  return (
    <div className="mx-(--body-gutter) flex flex-col gap-6 pb-28 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="YouTube" />
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(draft.trim());
          }}
        >
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-secondary" />
            <input
              type="search"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (!e.target.value.trim()) setQuery('');
              }}
              placeholder="Search YouTube videos..."
              className="w-64 rounded-xl border border-white/15 bg-white/5 py-1.5 pr-3 pl-8 text-xs text-primary outline-none placeholder:text-secondary focus:border-key max-sm:w-44"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-key px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            Search
          </button>
        </form>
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
          onRetry={() => void (searching ? search.refetch() : feed.refetch())}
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
                onClick={() => handleOpenVideo(item)}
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
          <h2 className="text-base font-semibold text-primary">
            {searching ? `Results for “${query}”` : 'Recommended'}
          </h2>
          <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {videos.map((item) => {
              const dur = formatDuration(item.durationSec);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenVideo(item)}
                  className="group flex flex-col gap-2 text-left"
                >
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-quinary">
                    <Artwork src={item.thumbnail} displayWidth={480} aspect={16 / 9} radius="12px" />
                    {dur && (
                      <span className="absolute right-2 bottom-2 rounded-lg bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                        {dur}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 px-0.5">
                    <div className="line-clamp-2 text-[14px] font-medium leading-snug text-primary group-hover:underline">
                      {item.title}
                    </div>
                    {item.subtitle && <div className="mt-0.5 truncate text-[12px] text-secondary">{item.subtitle}</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!isLoading && !error && videos.length === 0 && shorts.length === 0 && (
        <EmptyState title="No Videos Found" detail="Try another category or search term." />
      )}
    </div>
  );
}
