import type { YTMusic, YTNodes } from 'youtubei.js/web';
import type { Candidate } from '@/playback/queue/builder';
import { getInnertube, getMusicClient, getSignedInnertube } from '@/playback/youtube/innertube';
import { isExactArtistMatch, normalizedArtistName } from '@/lib/artistCredits';
import { LIBRARY_SECTIONS, LIKED_MUSIC_PLAYLIST, type LibrarySection } from './library';
import {
  mapAlbum,
  mapArtist,
  mapBrowse,
  mapCategories,
  mapHome,
  mapPlaylist,
  mapPlaylistTracks,
  mapSearch,
  mapShelves,
  mapSuggestions,
} from './mappers';
import type {
  AlbumPage,
  ArtistRef,
  MusicItem,
  ArtistPage,
  BrowseLink,
  BrowsePage,
  CategoryGroup,
  PlaylistPage,
  SearchResults,
  Shelf,
  Suggestions,
  Track,
} from './types';

// The browse pages' requests, through YouTube.js's music namespace (prompt
// §5.1). Each returns a view model; continuations are passed back as opaque
// handles, so pages never see a YouTube.js object.

export interface Paged<T> {
  data: T;
  /** Fetches the next page; null when there isn't one. */
  next: (() => Promise<Paged<T>>) | null;
}

/**
 * YouTube often offers one more page than it has: the continuation comes back
 * empty and YouTube.js throws ("Continuation did not have any content"). That
 * is the end of the list, not a failure; anything else still is one.
 */
async function orEnd<T>(nextPage: () => Promise<Paged<T>>, empty: T): Promise<Paged<T>> {
  try {
    return await nextPage();
  } catch (error) {
    if (/did not have any content|no continuation/i.test(String(error))) return { data: empty, next: null };
    throw error;
  }
}

function homePage(feed: YTMusic.HomeFeed): Paged<Shelf[]> {
  return {
    data: mapHome(feed),
    next: feed.has_continuation ? () => orEnd(async () => homePage(await feed.getContinuation()), []) : null,
  };
}

export async function fetchHome(): Promise<Paged<Shelf[]>> {
  const yt = await getMusicClient();
  return homePage(await yt.music.getHomeFeed());
}

/** The New page: YouTube Music's Explore, minus its podcast and mood carousels (mappers drop those). */
export async function fetchExplore(): Promise<Shelf[]> {
  const yt = await getMusicClient();
  return mapShelves((await yt.music.getExplore()).sections);
}

/** Moods & genres, read raw because YouTube.js drops the tiles' colours. */
export async function fetchCategories(): Promise<CategoryGroup[]> {
  const yt = await getInnertube();
  const response = await yt.actions.execute('/browse', { browseId: 'FEmusic_moods_and_genres', client: 'YTMUSIC' });
  return mapCategories(response.data);
}

export async function fetchSearch(query: string): Promise<SearchResults> {
  const yt = await getMusicClient();
  return mapSearch(await yt.music.search(query));
}

/** Regular YouTube (`youtube.com`) video search with continuation support. */
export async function searchYouTubeVideosPaged(query: string): Promise<Paged<MusicItem[]>> {
  const yt = await getMusicClient();
  const first = await yt.search(query, { type: 'video' });
  const mapPage = (page: { videos?: unknown[]; has_continuation?: boolean; getContinuation?: () => Promise<unknown> }): Paged<MusicItem[]> => {
    const out: MusicItem[] = [];
    for (const raw of page.videos ?? []) {
      const mapped = mapYouTubeVideoNode(raw);
      if (mapped) out.push(mapped);
    }
    return {
      data: out,
      next:
        page.has_continuation && page.getContinuation
          ? () =>
              orEnd(
                async () => mapPage((await page.getContinuation!()) as typeof page),
                [],
              )
          : null,
    };
  };
  return mapPage(first as unknown as { videos?: unknown[]; has_continuation?: boolean; getContinuation?: () => Promise<unknown> });
}

/** Regular YouTube (`youtube.com`) video search (first page). */
export async function searchYouTubeVideos(query: string): Promise<MusicItem[]> {
  return (await searchYouTubeVideosPaged(query)).data;
}

/** Regular YouTube autocomplete search suggestions. */
export async function fetchYouTubeSuggestions(query: string): Promise<string[]> {
  if (!query.trim()) return [];
  const yt = await getInnertube();
  const list = await yt.getSearchSuggestions(query);
  return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string' && s.trim().length > 0) : [];
}

export interface YouTubeFeedData {
  videos: MusicItem[];
  shorts: MusicItem[];
}

function parseDurationClock(text: string | undefined): number | null {
  if (!text) return null;
  const parts = text.trim().split(':').map((p) => Number(p));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function bestThumbUrl(list: { url?: string; width?: number }[] | undefined): string | undefined {
  if (!list || list.length === 0) return undefined;
  let best = list[0];
  for (const item of list) {
    if ((item.width ?? 0) >= (best?.width ?? 0) && item.url) best = item;
  }
  return best?.url ?? list[0]?.url;
}

export function mapYouTubeVideoNode(raw: unknown): MusicItem | null {
  const v = raw as {
    type?: string;
    id?: string;
    video_id?: string;
    videoId?: string;
    content_id?: string;
    content_type?: string;
    title?: { toString?: () => string; text?: string } | string;
    accessibility_text?: string;
    author?: { id?: string; name?: string };
    duration?: { seconds?: number; text?: string };
    view_count?: { toString?: () => string; text?: string };
    short_view_count?: { toString?: () => string; text?: string };
    published?: { toString?: () => string; text?: string };
    thumbnails?: { url?: string; width?: number }[];
    thumbnail?: { url?: string; width?: number }[];
    entity_id?: string;
    on_tap?: { payload?: { videoId?: string } };
    on_tap_endpoint?: { payload?: { videoId?: string } };
    overlay_metadata?: {
      primary_text?: { toString?: () => string; text?: string };
      secondary_text?: { toString?: () => string; text?: string };
    };
    metadata?: {
      title?: { toString?: () => string; text?: string };
      metadata?: {
        metadata_rows?: {
          metadata_parts?: { text?: { toString?: () => string; text?: string } | null }[];
        }[];
      };
    };
    content_image?: {
      image?: { url?: string; width?: number }[];
      overlays?: { badges?: { text?: string }[] }[];
    };
  };

  if (v.type === 'LockupView') {
    const id = v.content_id;
    if (!id || typeof id !== 'string') return null;
    const title = v.metadata?.title?.text ?? v.metadata?.title?.toString?.() ?? '';
    if (!title) return null;
    const rows = v.metadata?.metadata?.metadata_rows ?? [];
    const readPart = (part?: { text?: { toString?: () => string; text?: string } | null }) =>
      part?.text?.text ?? part?.text?.toString?.() ?? '';
    const authorName = readPart(rows[0]?.metadata_parts?.[0]);
    const extraParts = [
      ...(rows[0]?.metadata_parts?.slice(1) ?? []).map(readPart),
      ...rows.slice(1).flatMap((r) => (r.metadata_parts ?? []).map(readPart)),
    ].filter(Boolean);
    const subtitle = [authorName, ...extraParts].filter(Boolean).join(' • ');
    const thumb = bestThumbUrl(v.content_image?.image) ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    let durationSec: number | null = null;
    for (const overlay of v.content_image?.overlays ?? []) {
      const badgeText = overlay.badges?.[0]?.text;
      const parsed = parseDurationClock(badgeText);
      if (parsed !== null) {
        durationSec = parsed;
        break;
      }
    }
    return {
      kind: 'video',
      id,
      title,
      subtitle,
      artists: authorName ? [{ name: authorName, id: null }] : [],
      album: null,
      thumbnail: thumb,
      wide: true,
      durationSec,
      explicit: false,
    };
  }

  if (v.type === 'ShortsLockupView') {
    const id = v.on_tap_endpoint?.payload?.videoId ?? v.on_tap?.payload?.videoId;
    if (!id || typeof id !== 'string') return null;
    const title =
      v.overlay_metadata?.primary_text?.text ??
      v.overlay_metadata?.primary_text?.toString?.() ??
      v.accessibility_text ??
      '';
    if (!title) return null;
    const subtitle =
      v.overlay_metadata?.secondary_text?.text ?? v.overlay_metadata?.secondary_text?.toString?.() ?? '';
    const thumb = bestThumbUrl(v.thumbnail) ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    return {
      kind: 'video',
      id,
      title,
      subtitle,
      artists: [],
      album: null,
      thumbnail: thumb,
      wide: true,
      durationSec: null,
      explicit: false,
    };
  }

  const id = v.id ?? v.video_id ?? v.videoId ?? v.on_tap_endpoint?.payload?.videoId ?? v.on_tap?.payload?.videoId;
  if (!id || typeof id !== 'string') return null;
  const title =
    typeof v.title === 'string'
      ? v.title
      : (v.title?.text ?? v.title?.toString?.() ?? v.accessibility_text ?? '');
  if (!title) return null;
  const authorName = v.author?.name ?? '';
  const views = v.short_view_count?.text ?? v.short_view_count?.toString?.() ?? v.view_count?.text ?? '';
  const published = v.published?.text ?? v.published?.toString?.() ?? '';
  const subtitle = [authorName, views, published].filter(Boolean).join(' • ');
  const thumb = bestThumbUrl(v.thumbnails) ?? bestThumbUrl(v.thumbnail) ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  return {
    kind: 'video',
    id,
    title,
    subtitle,
    artists: authorName ? [{ name: authorName, id: v.author?.id ?? null }] : [],
    album: null,
    thumbnail: thumb,
    wide: true,
    durationSec: typeof v.duration?.seconds === 'number' ? v.duration.seconds : null,
    explicit: false,
  };
}

/** Fetches signed-in YouTube Home Feed (videos + Shorts) with continuation, or category search. */
export async function fetchYouTubeFeed(category = 'All'): Promise<Paged<YouTubeFeedData>> {
  const yt = await getMusicClient();
  const videos: MusicItem[] = [];
  const shorts: MusicItem[] = [];
  const seen = new Set<string>();

  if (category === 'Subscriptions') {
    type SubsPage = { videos?: unknown[]; has_continuation?: boolean; getContinuation?: () => Promise<unknown> } | null;
    let subsPage = null as SubsPage;
    try {
      const subs = await yt.getSubscriptionsFeed();
      subsPage = subs as unknown as typeof subsPage;
      for (const raw of subs.videos ?? []) {
        const node = raw as { type?: string; content_type?: string };
        const mapped = mapYouTubeVideoNode(raw);
        if (!mapped || seen.has(mapped.id)) continue;
        seen.add(mapped.id);
        if (
          node.type === 'ShortsLockupView' ||
          node.type === 'ReelItem' ||
          (node.type === 'LockupView' && node.content_type === 'SHORT')
        ) {
          shorts.push(mapped);
        } else {
          videos.push(mapped);
        }
      }
    } catch (err) {
      console.warn('[YouTubeFeed] getSubscriptionsFeed failed:', err);
    }

    const mapSubsContinuation = (p: typeof subsPage): Paged<YouTubeFeedData> => {
      const nextVideos: MusicItem[] = [];
      for (const raw of p?.videos ?? []) {
        const mapped = mapYouTubeVideoNode(raw);
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          nextVideos.push(mapped);
        }
      }
      return {
        data: { videos: nextVideos, shorts: [] },
        next:
          p?.has_continuation && p.getContinuation
            ? () => orEnd(async () => mapSubsContinuation((await p.getContinuation!()) as typeof subsPage), { videos: [], shorts: [] })
            : null,
      };
    };

    return {
      data: { videos, shorts },
      next:
        subsPage?.has_continuation && subsPage.getContinuation
          ? () => orEnd(async () => mapSubsContinuation((await subsPage!.getContinuation!()) as typeof subsPage), { videos: [], shorts: [] })
          : null,
    };
  }

  if (category !== 'All') {
    const query = category === 'Shorts' ? 'youtube shorts trending' : `${category} trending videos`;
    const paged = await searchYouTubeVideosPaged(query);
    const wrap = (p: Paged<MusicItem[]>): Paged<YouTubeFeedData> => ({
      data: category === 'Shorts' ? { videos: [], shorts: p.data } : { videos: p.data, shorts: [] },
      next: p.next ? () => p.next!().then(wrap) : null,
    });
    return wrap(paged);
  }

  type HomeFeedPage = { videos?: unknown[]; has_continuation?: boolean; getContinuation?: () => Promise<unknown> } | null;
  let homePage = null as HomeFeedPage;
  try {
    const home = await yt.getHomeFeed();
    homePage = home as unknown as typeof homePage;
    for (const raw of home.videos ?? []) {
      const node = raw as { type?: string; content_type?: string };
      if (
        node.type === 'ShortsLockupView' ||
        node.type === 'ReelItem' ||
        (node.type === 'LockupView' && node.content_type === 'SHORT')
      ) {
        const mapped = mapYouTubeVideoNode(raw);
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          shorts.push(mapped);
        }
      } else {
        const mapped = mapYouTubeVideoNode(raw);
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          videos.push(mapped);
        }
      }
    }
  } catch (err) {
    // Fallback to general YouTube video search when signed-out home feed is unavailable
    console.warn('[YouTubeFeed] getHomeFeed failed:', err);
  }

  if (videos.length === 0) {
    const paged = await searchYouTubeVideosPaged('trending music videos 2026');
    videos.push(...paged.data);
    if (shorts.length === 0) {
      const shortFallback = await searchYouTubeVideos('trending shorts');
      shorts.push(...shortFallback.slice(0, 10));
    }
    const wrap = (p: Paged<MusicItem[]>): Paged<YouTubeFeedData> => ({
      data: { videos: p.data, shorts: [] },
      next: p.next ? () => p.next!().then(wrap) : null,
    });
    return {
      data: { videos, shorts },
      next: paged.next ? () => paged.next!().then(wrap) : null,
    };
  }

  if (shorts.length === 0) {
    const shortFallback = await searchYouTubeVideos('trending shorts');
    shorts.push(...shortFallback.slice(0, 10));
  }

  const mapContinuation = (p: typeof homePage): Paged<YouTubeFeedData> => {
    const nextVideos: MusicItem[] = [];
    for (const raw of p?.videos ?? []) {
      const mapped = mapYouTubeVideoNode(raw);
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        nextVideos.push(mapped);
      }
    }
    return {
      data: { videos: nextVideos, shorts: [] },
      next:
        p?.has_continuation && p.getContinuation
          ? () => orEnd(async () => mapContinuation((await p.getContinuation!()) as typeof homePage), { videos: [], shorts: [] })
          : null,
    };
  };

  return {
    data: { videos, shorts },
    next:
      homePage?.has_continuation && homePage.getContinuation
        ? () => orEnd(async () => mapContinuation((await homePage!.getContinuation!()) as typeof homePage), { videos: [], shorts: [] })
        : null,
  };
}

export interface YouTubeWatchInfo {
  videoId: string;
  title: string;
  channel: string;
  viewCount: string;
  description: string;
  related: MusicItem[];
}

/** Fetches YouTube watch metadata (description, channel, views) + related ("Up Next") videos. */
export async function fetchYouTubeWatchInfo(videoId: string): Promise<YouTubeWatchInfo> {
  const yt = await getInnertube();
  const info = await yt.getInfo(videoId);
  const basic = info.basic_info as {
    title?: string;
    author?: string;
    view_count?: number;
    short_description?: string;
  };
  const related: MusicItem[] = [];
  const seen = new Set<string>([videoId]);
  const feed = (info as { watch_next_feed?: unknown[] }).watch_next_feed ?? [];
  for (const raw of feed) {
    const mapped = mapYouTubeVideoNode(raw);
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      related.push(mapped);
    }
  }
  const views =
    typeof basic.view_count === 'number' && basic.view_count > 0
      ? `${basic.view_count.toLocaleString()} views`
      : '';
  return {
    videoId,
    title: basic.title ?? '',
    channel: basic.author ?? '',
    viewCount: views,
    description: basic.short_description ?? '',
    related,
  };
}

/** YouTube Music's Songs shelf for [query]: what an import or a match is chosen from. */
export async function searchSongs(query: string): Promise<Track[]> {
  const yt = await getMusicClient();
  const search = await yt.music.search(query, { type: 'song' });
  const shelf = search.songs ?? search.contents?.find((c) => c.type === 'MusicShelf');
  return mapPlaylistTracks((shelf as { contents?: readonly unknown[] } | undefined)?.contents ?? []);
}

export interface VideoCandidate {
  videoId: string;
  title: string;
  artists: ArtistRef[];
  durationSec: number | null;
}

/** Searches YouTube Music's Videos shelf (with mixed-search fallback) for [query]. */
export async function searchVideos(query: string): Promise<VideoCandidate[]> {
  const yt = await getMusicClient();
  const search = await yt.music.search(query, { type: 'video' });
  const shelf = search.videos ?? search.contents?.find((c) => c.type === 'MusicShelf');
  const direct = mapPlaylistTracks((shelf as { contents?: readonly unknown[] } | undefined)?.contents ?? []);
  if (direct.length > 0) return direct;
  const mixed = await fetchSearch(query);
  return mixed.videos
    .filter((v): v is Extract<(typeof mixed.videos)[number], { id: string }> => v.kind === 'video' && !!v.id)
    .map((v) => ({
      videoId: v.id,
      title: v.title,
      artists: v.artists,
      durationSec: v.durationSec,
    }));
}

const TITLE_NOISE_RE = /\s*[\[(](?:official\s+)?(?:audio|lyrical?|lyrics|visualizer|topic|from\s+["'][^"']+["'])[\])]/gi;
const OFFICIAL_VIDEO_RE = /\b(official\s*(music\s*)?video|music\s*video|video\s*song|full\s*video|official\s*mv|\bmv\b)\b/i;
const UNWANTED_VIDEO_RE = /\b(cover|reaction|slowed|reverb|8d|karaoke|instrumental|tutorial|shorts?|whatsapp\s*status|status|mashup|lofi|lo-fi|nightcore|sped\s*up)\b/i;
const OFFICIAL_LABEL_RE = /\b(vevo|t-series|sony\s*music|zee\s*music|tips|yrf|saregama|universal|warner|atlantic|columbia|records|music)\b/i;

function normalizeMatchText(s: string): string {
  return s
    .toLowerCase()
    .replace(TITLE_NOISE_RE, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Searches YouTube for the official music video matching [track], filtering by
 * channel/artist, clean title similarity, official-video signals, and duration.
 */
export async function findBestMusicVideo(track: {
  videoId: string;
  title: string;
  artist: string;
  artists?: ArtistRef[];
  durationSec?: number | null;
}): Promise<string | null> {
  const cleanTitle = track.title.replace(TITLE_NOISE_RE, '').trim() || track.title;
  const primaryArtist = (track.artists?.[0]?.name ?? track.artist.split(/[,&]/)[0] ?? '')
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
  const baseQuery = `${cleanTitle} ${primaryArtist}`.trim();
  if (!baseQuery) return null;

  const [officialHits, plainHits] = await Promise.all([
    searchVideos(`${baseQuery} official video`).catch(() => [] as VideoCandidate[]),
    searchVideos(baseQuery).catch(() => [] as VideoCandidate[]),
  ]);

  const seen = new Set<string>();
  const candidates = [...officialHits, ...plainHits].filter((c) => {
    if (!c.videoId || c.videoId === track.videoId || seen.has(c.videoId)) return false;
    seen.add(c.videoId);
    return true;
  });
  if (candidates.length === 0) return null;

  const targetTitleTokens = new Set(normalizeMatchText(cleanTitle).split(' ').filter((t) => t.length > 1));
  const targetArtistIds = new Set((track.artists ?? []).map((a) => a.id).filter((id): id is string => !!id));
  const targetArtistNames = [
    ...(track.artists ?? []).map((a) => normalizeMatchText(a.name.replace(/\s*-\s*Topic$/i, ''))),
    ...track.artist.split(/[,&]/).map((a) => normalizeMatchText(a.replace(/\s*-\s*Topic$/i, ''))),
  ].filter(Boolean);

  // Also check the primary artist's own YouTube Music Videos shelf when we have their channel ID.
  const primaryArtistId = track.artists?.[0]?.id;
  if (primaryArtistId) {
    try {
      const artistPage = await fetchArtist(primaryArtistId);
      for (const shelf of artistPage.shelves) {
        for (const v of shelf.items) {
          if (v.kind === 'video' && v.id && v.id !== track.videoId && !seen.has(v.id)) {
            seen.add(v.id);
            candidates.unshift({
              videoId: v.id,
              title: v.title,
              artists: v.artists.length > 0 ? v.artists : [{ name: artistPage.name, id: primaryArtistId }],
              durationSec: v.durationSec,
            });
          }
        }
      }
    } catch {
      // Artist shelf lookup is best-effort
    }
  }

  let best: { videoId: string; score: number } | null = null;
  for (const c of candidates) {
    let score = 0;
    const candTitleNorm = normalizeMatchText(c.title);
    const candTitleTokens = new Set(candTitleNorm.split(' ').filter((t) => t.length > 1));

    // 1. Channel / Artist hard filter — never pick an unrelated uploader's video
    const candIds = c.artists.map((a) => a.id).filter((id): id is string => !!id);
    const candNames = c.artists.map((a) => normalizeMatchText(a.name.replace(/\s*-\s*Topic$/i, '')));
    const channelIdMatch = candIds.some((id) => targetArtistIds.has(id));
    const artistNameMatch = candNames.some((cn) =>
      targetArtistNames.some((tn) => cn && tn && (cn.includes(tn) || tn.includes(cn))),
    );
    const titleMentionsArtist = primaryArtist.length > 1 && candTitleNorm.includes(normalizeMatchText(primaryArtist));
    const labelChannel = candNames.some((cn) => OFFICIAL_LABEL_RE.test(cn));

    if (!channelIdMatch && !artistNameMatch && !(labelChannel && titleMentionsArtist)) {
      continue;
    }

    if (channelIdMatch) score += 70;
    else if (artistNameMatch) score += 45;
    else score += 25;

    // 2. Title overlap
    if (targetTitleTokens.size > 0) {
      let matched = 0;
      for (const t of targetTitleTokens) {
        if (candTitleTokens.has(t)) matched++;
      }
      const ratio = matched / targetTitleTokens.size;
      if (ratio >= 0.8) score += 40;
      else if (ratio >= 0.5) score += 15;
      else continue;
    }

    // 3. Official video vs unwanted covers/reactions/slowed
    if (OFFICIAL_VIDEO_RE.test(c.title)) score += 20;
    const unwantedMatch = c.title.match(UNWANTED_VIDEO_RE);
    if (unwantedMatch && !track.title.toLowerCase().includes(unwantedMatch[0].toLowerCase())) {
      score -= 70;
    }

    // 4. Duration match
    if (track.durationSec && track.durationSec > 0 && c.durationSec && c.durationSec > 0) {
      const diff = Math.abs(c.durationSec - track.durationSec);
      if (c.durationSec < 50 || diff > 90) score -= 80;
      else if (diff <= 20) score += 35;
      else if (diff <= 45) score += 15;
    }

    if (!best || score > best.score) {
      best = { videoId: c.videoId, score };
    }
  }

  return best && best.score >= 60 ? best.videoId : null;
}

export async function fetchSuggestions(input: string): Promise<Suggestions> {
  const yt = await getInnertube();
  return mapSuggestions(await yt.music.getSearchSuggestions(input));
}

export async function fetchAlbum(id: string): Promise<AlbumPage> {
  const yt = await getMusicClient();
  return mapAlbum(id, await yt.music.getAlbum(id));
}

/** How many top songs an artist page lists, as on the phone. */
const ARTIST_TOP_SONGS = 20;

/**
 * An artist. The landing page only lists five songs, so its linked "Top
 * songs" playlist fills the list out (YtMusicRepository.artistPage); if that
 * fails, the five stand.
 */
export async function fetchArtist(id: string): Promise<ArtistPage> {
  const yt = await getMusicClient();
  const page = mapArtist(id, await yt.music.getArtist(id));
  const playlistId = page.topSongsSeeAll?.browseId;
  if (playlistId?.startsWith('VL') && page.topSongs.length < ARTIST_TOP_SONGS) {
    try {
      const { page: playlist } = await fetchPlaylist(playlistId);
      if (playlist.tracks.length > page.topSongs.length) page.topSongs = playlist.tracks.slice(0, ARTIST_TOP_SONGS);
    } catch {
      // The landing page's songs are still the right ones, just fewer.
    }
  }
  return page;
}

function playlistTracks(page: YTMusic.Playlist): Paged<Track[]> {
  return {
    data: mapPlaylistTracks(page.items),
    next: page.has_continuation ? () => orEnd(async () => playlistTracks(await page.getContinuation()), []) : null,
  };
}

/** The header and first page of tracks; `more` fetches the rest page by page. */
export async function fetchPlaylist(id: string): Promise<{ page: PlaylistPage; more: Paged<Track[]>['next'] }> {
  const yt = await getMusicClient();
  const playlist = await yt.music.getPlaylist(id);
  return { page: mapPlaylist(id, playlist), more: playlistTracks(playlist).next };
}

/** See All, moods and genres: whatever the browse id renders as. */
export async function fetchBrowse({ browseId, params }: BrowseLink): Promise<BrowsePage> {
  const yt = await getMusicClient();
  const { YTNodes } = await import('youtubei.js/web');
  const response = await yt.actions.execute('/browse', {
    browseId,
    ...(params && { params }),
    client: 'YTMUSIC',
    parse: true,
  });
  const memo = response.contents_memo;
  const sections = [
    ...(memo?.getType(YTNodes.Grid) ?? []),
    ...(memo?.getType(YTNodes.MusicCarouselShelf) ?? []),
    ...(memo?.getType(YTNodes.MusicShelf) ?? []),
    ...(memo?.getType(YTNodes.MusicPlaylistShelf) ?? []),
  ];
  const header = memo?.getType(YTNodes.MusicHeader)?.[0] ?? (response.header as unknown);
  return mapBrowse({ header, sections }, '');
}

// ---- Signed in (prompt §5.3) ------------------------------------------------------

type Raw = Record<string, unknown>;

/** Every object stored under [key], anywhere inside a raw response. */
function collect(root: unknown, key: string, out: Raw[] = []): Raw[] {
  if (Array.isArray(root)) for (const item of root) collect(item, key, out);
  else if (root && typeof root === 'object') {
    for (const [k, v] of Object.entries(root)) {
      if (k === key && v && typeof v === 'object' && !Array.isArray(v)) out.push(v as Raw);
      else collect(v, key, out);
    }
  }
  return out;
}

function runsText(node: unknown): string {
  const n = node as { runs?: { text?: string }[]; simpleText?: string } | undefined;
  return n?.runs?.map((r) => r.text ?? '').join('') ?? n?.simpleText ?? '';
}

/** One library page, a page of it at a time: grids continue as grids, song lists as song lists. */
export async function fetchLibrary(section: LibrarySection): Promise<Paged<BrowsePage>> {
  const yt = await getSignedInnertube();
  const { YTNodes } = await import('youtubei.js/web');
  const { title, browseId } = LIBRARY_SECTIONS[section];
  const response = await yt.actions.execute('/browse', { browseId, client: 'YTMUSIC', parse: true });
  const memo = response.contents_memo;
  const grids = memo?.getType(YTNodes.Grid) ?? [];
  const lists = [...(memo?.getType(YTNodes.MusicShelf) ?? []), ...(memo?.getType(YTNodes.MusicPlaylistShelf) ?? [])];
  const carousels = memo?.getType(YTNodes.MusicCarouselShelf) ?? [];
  const page = mapBrowse({ sections: [...grids, ...lists, ...carousels] }, title);
  // History is several lists ("Today", "Yesterday"); the rest is one grid or one list.
  const token = (grids[0]?.continuation ?? (lists.length === 1 ? lists[0]?.continuation : null)) || null;
  return { data: { ...page, title }, next: token ? () => orEnd(() => libraryContinuation(token, title), emptyPage(title)) : null };
}

const emptyPage = (title: string): BrowsePage => ({ title, shelves: [], grid: [], tracks: [] });

async function libraryContinuation(token: string, title: string): Promise<Paged<BrowsePage>> {
  const yt = await getSignedInnertube();
  const response = await yt.actions.execute('/browse', { continuation: token, client: 'YTMUSIC', parse: true });
  const contents = response.continuation_contents as unknown as
    | { type: string; items?: unknown[]; contents?: unknown[]; continuation?: string | null }
    | undefined;
  const section =
    contents?.type === 'GridContinuation'
      ? { type: 'Grid', items: contents.items ?? [] }
      : { type: 'MusicShelf', contents: contents?.contents ?? [] };
  const next = contents?.continuation || null;
  return {
    data: mapBrowse({ sections: [section] }, title),
    next: next ? () => orEnd(() => libraryContinuation(next, title), emptyPage(title)) : null,
  };
}

/** The user's playlists for the sidebar, in YouTube's order (most recent activity first). */
export async function fetchLibraryPlaylists(): Promise<MusicItem[]> {
  const { data } = await fetchLibrary('playlists');
  return data.grid.filter((item) => item.kind === 'playlist');
}

export type LikeStatus = 'LIKE' | 'DISLIKE' | 'INDIFFERENT';

/** The thumbs state YouTube Music shows on its player for this track. */
export async function fetchLikeStatus(videoId: string): Promise<LikeStatus> {
  const yt = await getSignedInnertube();
  const response = await yt.actions.execute('/next', { videoId, client: 'YTMUSIC' });
  const button = collect((response.data as Raw).playerOverlays, 'likeButtonRenderer')[0];
  const status = button?.likeStatus;
  return status === 'LIKE' || status === 'DISLIKE' ? status : 'INDIFFERENT';
}

/** Likes a track (it joins Liked Music) or takes the like back. */
export async function setTrackLiked(videoId: string, liked: boolean): Promise<void> {
  const yt = await getSignedInnertube();
  await yt.actions.execute(liked ? '/like/like' : '/like/removelike', { target: { videoId }, client: 'YTMUSIC' });
}

/** Adds an album or playlist to the library, or removes it: YouTube saves both by liking the list. */
export async function setListSaved(playlistId: string, saved: boolean): Promise<void> {
  const yt = await getSignedInnertube();
  await yt.actions.execute(saved ? '/like/like' : '/like/removelike', { target: { playlistId }, client: 'YTMUSIC' });
}

export interface PlaylistOption {
  playlistId: string;
  title: string;
}

/**
 * The playlists a track can be added to, as YouTube Music's "Save to
 * playlist" lists them. YouTube doesn't say which already hold the track
 * (adding is deduplicated instead), and its "Liked Music" entry is really a
 * like, which Favorite already does, so it's left out.
 */
export async function fetchPlaylistOptions(videoId: string): Promise<PlaylistOption[]> {
  const yt = await getSignedInnertube();
  const response = await yt.actions.execute('/playlist/get_add_to_playlist', { videoIds: [videoId], client: 'YTMUSIC' });
  return collect(response.data, 'playlistAddToOptionRenderer')
    .map((option) => ({
      playlistId: typeof option.playlistId === 'string' ? option.playlistId : '',
      title: runsText(option.title),
    }))
    .filter((option) => option.playlistId && option.playlistId !== LIKED_MUSIC_PLAYLIST && option.title);
}

export async function addToPlaylist(playlistId: string, videoId: string): Promise<void> {
  const yt = await getSignedInnertube();
  await yt.actions.execute('/browse/edit_playlist', {
    playlistId: playlistId.replace(/^VL/, ''),
    actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId, dedupeOption: 'DEDUPE_OPTION_SKIP' }],
    client: 'YTMUSIC',
  });
}

/**
 * A new private playlist holding [videoIds], as YtMusicRepository.createPlaylist
 * makes one (InnerTube `playlist/create`). Returns its id, without the VL.
 */
export async function createPlaylist(title: string, videoIds: string[], description = ''): Promise<string> {
  const yt = await getSignedInnertube();
  const response = await yt.actions.execute('/playlist/create', {
    title,
    description,
    privacyStatus: 'PRIVATE',
    videoIds,
    client: 'YTMUSIC',
  });
  const id = (response.data as { playlistId?: string } | undefined)?.playlistId;
  if (!id) throw new Error('YouTube Music did not make the playlist');
  return id;
}

// ---- AutoPlay (phase 6) -------------------------------------------------------------

/**
 * A music video rather than the catalogue song: YouTube marks each watch
 * endpoint with its type, ATV for the song and OMV/UGC for videos. (A radio
 * seeded on a video id is all videos; one seeded on a song is mostly songs.)
 */
function isMusicVideo(item: YTNodes.PlaylistPanelVideo): boolean {
  const type = (item.endpoint?.payload as { watchEndpointMusicSupportedConfigs?: { watchEndpointMusicConfig?: { musicVideoType?: string } } } | undefined)
    ?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType;
  return type !== undefined ? type !== 'MUSIC_VIDEO_TYPE_ATV' : !item.album;
}

/** A station, and which cut it was seeded on: a music video's station is built from music videos. */
export interface Radio {
  candidates: Candidate[];
  /** [videoId] is itself a music video, not the catalogue song. */
  seedIsVideo: boolean;
}

/**
 * The radio YouTube Music would play after [videoId]: its "RDAMVM" mix, as
 * Innertube.next asks for it on the phone. Signed in it's the user's own
 * station.
 *
 * Most rows carry both cuts of a track, and which one is taken follows what
 * is playing: a music video's station stays on music videos, a song's on the
 * catalogue cuts. The seed's own row says which of the two it is.
 */
export async function fetchRadio(videoId: string): Promise<Radio> {
  const yt = await getMusicClient();
  const panel = await yt.music.getUpNext(videoId, true);
  const rows = panel.contents as unknown as Raw[];
  const seedCut = rows.flatMap(panelCuts).find((cut) => cut.video_id === videoId);
  const seedIsVideo = seedCut ? isMusicVideo(seedCut) : false;
  return {
    candidates: rows.map((raw) => panelCandidate(raw, seedIsVideo)).filter((c): c is Candidate => c !== null),
    seedIsVideo,
  };
}

/**
 * A watch-queue row's cuts. A wrapper pairs the two cuts of one track (song
 * and music video), with either as its primary.
 */
function panelCuts(raw: Raw): YTNodes.PlaylistPanelVideo[] {
  const cuts = (raw.type === 'PlaylistPanelVideoWrapper'
    ? [raw.primary, ...((raw.counterpart as unknown[] | undefined) ?? [])]
    : [raw]) as (YTNodes.PlaylistPanelVideo | null | undefined)[];
  return cuts.filter((c): c is YTNodes.PlaylistPanelVideo => c?.type === 'PlaylistPanelVideo');
}

/** One watch-queue row as a track: the catalogue song (the cut with an album), or its music video for [wantVideo]. */
function panelCandidate(raw: Raw, wantVideo = false): Candidate | null {
  const panelVideos = panelCuts(raw);
  const item = panelVideos.find((c) => isMusicVideo(c) === wantVideo) ?? panelVideos[0];
  if (!item?.video_id) return null;
  const thumbs = [...(item.thumbnail ?? [])].sort((a, b) => b.width - a.width);
  return {
    track: {
      videoId: item.video_id,
      title: item.title?.toString() ?? '',
      artists: (item.artists ?? []).map((a) => ({ name: a.name, id: a.channel_id ?? null })),
      album: item.album ? { name: item.album.name, id: item.album.id ?? null } : null,
      durationSec: item.duration?.seconds || null,
      explicit: (item.badges ?? []).some((b) => /explicit/i.test(JSON.stringify(b))),
      thumbnail: thumbs[0]?.url ?? null,
      index: null,
      plays: null,
    },
    isVideo: isMusicVideo(item),
  };
}

// ---- Player links ---------------------------------------------------------------

/**
 * The album and artist pages a track links out to (YtMusicRepository.trackLinks).
 * Queue rows from home cards often lack them; the track's own watch-queue
 * entry always names both.
 */
export async function fetchTrackLinks(videoId: string): Promise<Track | null> {
  const yt = await getMusicClient();
  const panel = await yt.music.getUpNext(videoId, false);
  // The row holding this video, by either of its cuts; its catalogue cut names the album.
  const row = (panel.contents as unknown as Raw[]).find((raw) => panelCuts(raw).some((cut) => cut.video_id === videoId));
  return (row && panelCandidate(row)?.track) ?? null;
}

/**
 * The page of the artist called exactly [name] (YtMusicRepository.findArtistPageId):
 * a name is not an identity, so only a result that answers to it exactly is
 * opened, never the nearest one.
 */
export async function findArtistPageId(name: string): Promise<string | null> {
  if (!normalizedArtistName(name)) return null;
  const results = await fetchSearch(name);
  return [...results.top, ...results.artists].find((item) => item.kind === 'artist' && isExactArtistMatch(item.title, name))?.id ?? null;
}
