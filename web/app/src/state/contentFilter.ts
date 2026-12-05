import { create } from 'zustand';
import type { MusicItem, Track } from '@/data/music/types';

export interface ContentFilterSettings {
  hideExplicit: boolean;
  hideAiGenerated: boolean;
  autoSkipDuplicates: boolean;
  autoSkipDisliked: boolean;
  dislikedIds: string[];
}

interface ContentFilterState extends ContentFilterSettings {
  setHideExplicit: (on: boolean) => void;
  setHideAiGenerated: (on: boolean) => void;
  setAutoSkipDuplicates: (on: boolean) => void;
  setAutoSkipDisliked: (on: boolean) => void;
  toggleDislikeTrack: (videoId: string) => boolean;
}

const STORAGE_KEY = 'hemu:content-filter';

function load(): ContentFilterSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ContentFilterSettings>;
    return {
      hideExplicit: Boolean(parsed.hideExplicit),
      hideAiGenerated: Boolean(parsed.hideAiGenerated),
      autoSkipDuplicates: parsed.autoSkipDuplicates !== undefined ? Boolean(parsed.autoSkipDuplicates) : true,
      autoSkipDisliked: parsed.autoSkipDisliked !== undefined ? Boolean(parsed.autoSkipDisliked) : true,
      dislikedIds: Array.isArray(parsed.dislikedIds) ? parsed.dislikedIds.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { hideExplicit: false, hideAiGenerated: false, autoSkipDuplicates: true, autoSkipDisliked: true, dislikedIds: [] };
  }
}

function save(s: ContentFilterSettings) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      hideExplicit: s.hideExplicit,
      hideAiGenerated: s.hideAiGenerated,
      autoSkipDuplicates: s.autoSkipDuplicates,
      autoSkipDisliked: s.autoSkipDisliked,
      dislikedIds: s.dislikedIds,
    }),
  );
}

export const useContentFilter = create<ContentFilterState>((set, get) => ({
  ...load(),
  setHideExplicit(hideExplicit) {
    set({ hideExplicit });
    save(get());
  },
  setHideAiGenerated(hideAiGenerated) {
    set({ hideAiGenerated });
    save(get());
  },
  setAutoSkipDuplicates(autoSkipDuplicates) {
    set({ autoSkipDuplicates });
    save(get());
  },
  setAutoSkipDisliked(autoSkipDisliked) {
    set({ autoSkipDisliked });
    save(get());
  },
  toggleDislikeTrack(videoId) {
    const cur = get().dislikedIds;
    const exists = cur.includes(videoId);
    const dislikedIds = exists ? cur.filter((id) => id !== videoId) : [...cur.slice(-199), videoId];
    set({ dislikedIds });
    save(get());
    return !exists;
  },
}));

const AI_PATTERNS = [
  /\b(ai\s*cover|ai\s*generated|ai\s*music|ai\s*song|ai\s*version)\b/i,
  /[\[(]\s*ai\s*[\])]/i,
  /\b(suno\s*ai|udio\s*ai|made\s+with\s+(suno|udio))\b/i,
];

export function looksAiGenerated(text: string): boolean {
  return AI_PATTERNS.some((re) => re.test(text));
}

export function isTrackAllowed(track: Pick<Track, 'videoId' | 'title' | 'artists' | 'explicit'>, filter: ContentFilterSettings): boolean {
  if (filter.autoSkipDisliked && filter.dislikedIds.includes(track.videoId)) return false;
  if (filter.hideExplicit && track.explicit) return false;
  if (filter.hideAiGenerated) {
    const combined = `${track.title} ${track.artists.map((a) => a.name).join(' ')}`;
    if (looksAiGenerated(combined)) return false;
  }
  return true;
}

export function isItemAllowed(item: Pick<MusicItem, 'title' | 'subtitle' | 'explicit'>, filter: ContentFilterSettings): boolean {
  if (filter.hideExplicit && item.explicit) return false;
  if (filter.hideAiGenerated) {
    if (looksAiGenerated(`${item.title} ${item.subtitle}`)) return false;
  }
  return true;
}
