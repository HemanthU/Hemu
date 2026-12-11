import { useNavigate, useSearchParams } from 'react-router';
import { PrefetchLink } from '@/components/PrefetchLink';
import { Artwork } from '@/components/music/Artwork';
import { CategoryTiles } from '@/components/music/CategoryTiles';
import { hrefFor } from '@/components/music/links';
import { playTrack, toTrack } from '@/components/music/play';
import { SearchField } from '@/components/music/SearchField';
import { Shelves } from '@/components/music/ShelfView';
import { TrackMenu } from '@/components/music/TrackMenu';
import { EmptyState, LoadError, NeedsExtension } from '@/components/music/States';
import { useCategories, useSearch, useYouTubeReady, useYouTubeVideoSearch } from '@/data/music/queries';
import type { MusicItem, SearchResults, Shelf } from '@/data/music/types';
import { SkeletonBlock, SkeletonLine } from '@/components/Skeleton';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';

const KIND_LABEL: Record<MusicItem['kind'], string> = {
  song: 'Song',
  video: 'Video',
  album: 'Album',
  playlist: 'Playlist',
  'spotify-playlist': 'Spotify Playlist',
  artist: 'Artist',
  episode: 'Episode',
  podcast: 'Podcast',
  unknown: '',
};

/** Apple's result shelves, in its order, from results grouped by kind. */
function shelvesFor(results: SearchResults): Shelf[] {
  const shelf = (title: string, items: MusicItem[], layout: Shelf['layout']): Shelf | null =>
    items.length ? { title, strapline: null, layout, items, seeAll: null } : null;
  return [
    shelf('Artists', results.artists, 'circle'),
    shelf('Albums', results.albums, 'square'),
    shelf('Songs', results.songs, 'tracks'),
    shelf('Playlists', results.playlists, 'square'),
    shelf('Videos', results.videos, 'video'),
  ].filter((s): s is Shelf => !!s);
}

const sectionTitle = 'mx-(--body-gutter) mt-3 type-title-2-emphasized';
// Top Results: 3 columns, gap 20px; 118px cards with 90px artwork.
const topGrid =
  'mx-(--body-gutter) mt-3 mb-8 grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-[607px]:grid-cols-[minmax(0,1fr)] max-[607px]:gap-1';
// The card is a relative box and the play/link layer fills it: a playable
// item's track menu is a sibling over the card's bottom-right corner, because a
// button can't be nested inside the card's own link or button.
const topCard = 'group/top relative rounded-[8px] bg-quinary hover:bg-quaternary';
const top =
  'grid min-h-[118px] w-full grid-cols-[90px_minmax(0,1fr)] items-center gap-x-3.5 px-3 py-3.5 text-left';
const topMenu =
  'absolute right-2 bottom-2 z-3 grid size-7 place-items-center rounded-full text-key opacity-0 transition-opacity duration-100 ease-in group-hover/top:opacity-100 focus-visible:opacity-100 hover:bg-quinary data-open:opacity-100';
const topText = 'flex min-w-0 flex-col gap-0.5';

function TopResult({ item }: { item: MusicItem }) {
  const href = hrefFor(item);
  const playable = item.kind === 'song' || item.kind === 'video';
  const body = (
    <>
      <div className="w-[90px]">
        <Artwork src={item.thumbnail} displayWidth={90} radius={item.kind === 'artist' ? '50%' : 'var(--radius-artwork-small)'} />
      </div>
      <div className={playable ? `${topText} pr-9` : topText}>
        <span className="line-clamp-2 type-title-3">{item.title}</span>
        <span className="truncate type-callout text-secondary">
          {[KIND_LABEL[item.kind], item.kind === 'artist' ? null : item.artists.map((a) => a.name).join(', ')].filter(Boolean).join(' · ')}
        </span>
      </div>
    </>
  );
  return (
    <div className={topCard}>
      {href ? (
        <PrefetchLink to={href} className={top}>
          {body}
        </PrefetchLink>
      ) : (
        <button className={top} onClick={() => playTrack(item)}>
          {body}
        </button>
      )}
      {playable && <TrackMenu track={toTrack(item)} className={topMenu} />}
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div aria-busy="true">
      <div className={sectionTitle}>
        <SkeletonLine lineHeight={22} fontSize={17} width={130} />
      </div>
      <div className={topGrid} aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`${topCard} ${top}`}>
            <SkeletonBlock width={90} height={90} radius="var(--radius-artwork-small)" />
            <div className={topText}>
              <SkeletonLine lineHeight={20} fontSize={15} width="70%" />
              <SkeletonLine lineHeight={15} fontSize={12} width="40%" />
            </div>
          </div>
        ))}
      </div>
      <ShelfSkeleton kind="circle" />
      <ShelfSkeleton kind="square" />
    </div>
  );
}

function Results({ query }: { query: string }) {
  const search = useSearch(query);
  if (search.isError) return <LoadError error={search.error} onRetry={() => void search.refetch()} />;
  if (!search.data) return <ResultsSkeleton />;
  const results = search.data;
  const shelves = shelvesFor(results);
  if (!results.top.length && !shelves.length) {
    return <EmptyState title="No Results" detail={`Try a new search for something other than “${query}”.`} />;
  }
  return (
    <>
      {results.top.length > 0 && (
        <section aria-label="Top Results">
          <h2 className={sectionTitle}>Top Results</h2>
          <div className={topGrid}>
            {results.top.map((item) => (
              <TopResult key={item.id} item={item} />
            ))}
          </div>
        </section>
      )}
      <Shelves shelves={shelves} />
    </>
  );
}

function Landing() {
  const categories = useCategories();
  if (categories.isError) return <LoadError error={categories.error} onRetry={() => void categories.refetch()} />;
  if (!categories.data) {
    return (
      <div className="mx-(--body-gutter) mt-[46px] mb-8 grid grid-cols-4 gap-5" aria-busy="true">
        {Array.from({ length: 12 }, (_, i) => (
          <SkeletonBlock key={i} aspectRatio="16 / 9" radius="var(--radius-artwork-large)" />
        ))}
      </div>
    );
  }
  return <CategoryTiles groups={categories.data.map((g) => ({ ...g, title: g.title || 'Browse Categories' }))} />;
}

function formatVideoDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function YouTubeVideoResults({ query }: { query: string }) {
  const navigate = useNavigate();
  const search = useYouTubeVideoSearch(query, true);
  if (search.isError) return <LoadError error={search.error} onRetry={() => void search.refetch()} />;
  const videos = search.data?.pages.flatMap((p) => p.data) ?? [];
  if (search.isLoading) {
    return (
      <div className="mx-(--body-gutter) mt-6 grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1" aria-busy="true">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <SkeletonBlock aspectRatio="16 / 9" radius="var(--radius-artwork-medium)" />
            <SkeletonLine lineHeight={18} fontSize={14} width="85%" />
            <SkeletonLine lineHeight={14} fontSize={12} width="55%" />
          </div>
        ))}
      </div>
    );
  }
  if (!videos.length) {
    return <EmptyState title="No Videos Found" detail={`No YouTube videos matched “${query}”.`} />;
  }
  return (
    <section aria-label="YouTube Videos" className="mx-(--body-gutter) mt-4 mb-10">
      <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
        {videos.map((item) => {
          const dur = formatVideoDuration(item.durationSec);
          return (
            <button
              key={item.id}
              type="button"
              className="group flex flex-col gap-2 text-left"
              onClick={() => {
                playTrack(item);
                navigate(`/watch/${item.id}`);
              }}
            >
              <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius-artwork-medium)] bg-quinary">
                <Artwork src={item.thumbnail} displayWidth={480} aspect={16 / 9} radius="var(--radius-artwork-medium)" />
                {dur && (
                  <span className="absolute right-2 bottom-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                    {dur}
                  </span>
                )}
              </div>
              <div className="min-w-0 px-0.5">
                <div className="line-clamp-2 text-[14px] font-medium leading-snug text-primary group-hover:underline">
                  {item.title}
                </div>
                {item.subtitle && (
                  <div className="mt-0.5 truncate text-[12px] text-secondary">{item.subtitle}</div>
                )}
              </div>
            </button>
          );
        })}
      </div>
      {search.hasNextPage && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            disabled={search.isFetchingNextPage}
            onClick={() => void search.fetchNextPage()}
            className="rounded-xl border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-primary hover:bg-white/10 disabled:opacity-50"
          >
            {search.isFetchingNextPage ? 'Loading more…' : 'Load More Videos'}
          </button>
        </div>
      )}
    </section>
  );
}

/** Search (report §6): a sticky bar with the field, then categories or grouped results. */
export default function SearchPage() {
  const { missing } = useYouTubeReady();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const mode = params.get('mode') === 'yt' ? 'yt' : 'music';
  const setMode = (next: 'music' | 'yt') => {
    const p: Record<string, string> = {};
    if (query) p.q = query;
    if (next === 'yt') p.mode = 'yt';
    setParams(p);
  };

  return (
    <>
      {/*
        The sticky scope bar holding the field (report §6: 62px, padding 12px 0). Its glass sits on
        a layer behind it, not on the bar: an element with a backdrop-filter is a backdrop root, so
        the suggestions inside it could only blur the bar itself and showed the page underneath unblurred.
      */}
      <div className="sticky top-0 z-[calc(var(--z-default)+5)] flex flex-wrap items-center justify-center gap-3 px-(--body-gutter) py-3 before:absolute before:inset-0 before:-z-1 before:bg-header-material before:[backdrop-filter:saturate(180%)_blur(20px)]">
        <SearchField
          initial={query}
          onSearch={(q) => {
            const p: Record<string, string> = {};
            if (q) p.q = q;
            if (mode === 'yt') p.mode = 'yt';
            setParams(p);
          }}
        />
        <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 p-1 text-xs font-semibold" role="tablist" aria-label="Search source">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'music'}
            className={`rounded-lg px-3.5 py-1.5 transition-colors ${mode === 'music' ? 'bg-key text-white' : 'text-secondary hover:bg-white/10 hover:text-primary'}`}
            onClick={() => setMode('music')}
          >
            Music
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'yt'}
            className={`rounded-lg px-3.5 py-1.5 transition-colors ${mode === 'yt' ? 'bg-key text-white' : 'text-secondary hover:bg-white/10 hover:text-primary'}`}
            onClick={() => setMode('yt')}
          >
            YouTube Videos
          </button>
        </div>
      </div>
      {missing ? (
        <NeedsExtension what="and search YouTube Music" />
      ) : query ? (
        mode === 'yt' ? <YouTubeVideoResults query={query} /> : <Results query={query} />
      ) : (
        <Landing />
      )}
    </>
  );
}
