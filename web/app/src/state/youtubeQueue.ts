import { create } from 'zustand';
import type { MusicItem } from '@/data/music/types';
import { showToast } from './toast';

const YT_QUEUE_KEY = 'hemu:yt-queue';

interface PersistedYtQueue {
  items: MusicItem[];
  index: number;
  autoPlayNext: boolean;
}

function loadYtQueue(): PersistedYtQueue {
  try {
    const raw = localStorage.getItem(YT_QUEUE_KEY);
    if (!raw) return { items: [], index: -1, autoPlayNext: true };
    const parsed = JSON.parse(raw) as Partial<PersistedYtQueue>;
    const items = Array.isArray(parsed.items) ? parsed.items.slice(0, 100) : [];
    const index =
      typeof parsed.index === 'number' && parsed.index >= 0 && parsed.index < items.length ? parsed.index : items.length ? 0 : -1;
    const autoPlayNext = typeof parsed.autoPlayNext === 'boolean' ? parsed.autoPlayNext : true;
    return { items, index, autoPlayNext };
  } catch {
    return { items: [], index: -1, autoPlayNext: true };
  }
}

function saveYtQueue(state: Pick<PersistedYtQueue, 'items' | 'index' | 'autoPlayNext'>) {
  try {
    localStorage.setItem(
      YT_QUEUE_KEY,
      JSON.stringify({
        items: state.items.slice(0, 100),
        index: state.index,
        autoPlayNext: state.autoPlayNext,
      }),
    );
  } catch {}
}

interface YouTubeQueueState extends PersistedYtQueue {
  active: boolean;
  setActive: (active: boolean) => void;
  setAutoPlayNext: (on: boolean) => void;
  playItem: (item: MusicItem, replaceWithList?: MusicItem[]) => void;
  playNext: (item: MusicItem) => void;
  addToQueue: (item: MusicItem) => void;
  removeAt: (idx: number) => void;
  clearUpcoming: () => void;
  jumpTo: (idx: number) => MusicItem | null;
  nextItem: (relatedFallback?: MusicItem | null) => MusicItem | null;
  prevItem: () => MusicItem | null;
}

const initial = loadYtQueue();

export const useYouTubeQueue = create<YouTubeQueueState>()((set, get) => ({
  ...initial,
  active: false,

  setActive(active) {
    set({ active });
  },

  setAutoPlayNext(autoPlayNext) {
    set({ autoPlayNext });
    saveYtQueue({ ...get(), autoPlayNext });
  },

  playItem(item, replaceWithList) {
    const state = get();
    let items: MusicItem[];
    let index: number;
    if (replaceWithList && replaceWithList.length > 0) {
      items = replaceWithList;
      index = Math.max(
        0,
        items.findIndex((x) => x.id === item.id),
      );
    } else {
      const existing = state.items.findIndex((x) => x.id === item.id);
      if (existing >= 0) {
        items = state.items;
        index = existing;
      } else {
        const at = state.index >= 0 ? state.index + 1 : 0;
        items = [...state.items.slice(0, at), item, ...state.items.slice(at)];
        index = at;
      }
    }
    set({ items, index, active: true });
    saveYtQueue({ items, index, autoPlayNext: state.autoPlayNext });
  },

  playNext(item) {
    const state = get();
    const filtered = state.items.filter((x, i) => x.id !== item.id || i === state.index);
    const curIdx = state.index >= 0 ? filtered.findIndex((x) => x.id === state.items[state.index]?.id) : -1;
    const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
    const items = [...filtered.slice(0, insertAt), item, ...filtered.slice(insertAt)];
    const index = curIdx >= 0 ? curIdx : -1;
    set({ items, index });
    saveYtQueue({ items, index, autoPlayNext: state.autoPlayNext });
    showToast(`Playing next in YT: ${item.title}`);
  },

  addToQueue(item) {
    const state = get();
    if (state.items.some((x) => x.id === item.id)) {
      showToast('Already in YT Queue');
      return;
    }
    const items = [...state.items, item];
    set({ items });
    saveYtQueue({ items, index: state.index, autoPlayNext: state.autoPlayNext });
    showToast(`Added to YT Queue: ${item.title}`);
  },

  removeAt(idx) {
    const state = get();
    if (idx < 0 || idx >= state.items.length || idx === state.index) return;
    const items = state.items.filter((_, i) => i !== idx);
    const index = idx < state.index ? state.index - 1 : state.index;
    set({ items, index });
    saveYtQueue({ items, index, autoPlayNext: state.autoPlayNext });
  },

  clearUpcoming() {
    const state = get();
    if (state.index < 0) {
      set({ items: [], index: -1 });
      saveYtQueue({ items: [], index: -1, autoPlayNext: state.autoPlayNext });
      return;
    }
    const items = state.items.slice(0, state.index + 1);
    set({ items });
    saveYtQueue({ items, index: state.index, autoPlayNext: state.autoPlayNext });
  },

  jumpTo(idx) {
    const state = get();
    const item = state.items[idx];
    if (!item) return null;
    set({ index: idx, active: true });
    saveYtQueue({ items: state.items, index: idx, autoPlayNext: state.autoPlayNext });
    return item;
  },

  nextItem(relatedFallback) {
    const state = get();
    if (state.index + 1 < state.items.length) {
      const nextIdx = state.index + 1;
      const item = state.items[nextIdx]!;
      set({ index: nextIdx, active: true });
      saveYtQueue({ items: state.items, index: nextIdx, autoPlayNext: state.autoPlayNext });
      return item;
    }
    if (state.autoPlayNext && relatedFallback) {
      const items = [...state.items, relatedFallback];
      const nextIdx = items.length - 1;
      set({ items, index: nextIdx, active: true });
      saveYtQueue({ items, index: nextIdx, autoPlayNext: state.autoPlayNext });
      return relatedFallback;
    }
    return null;
  },

  prevItem() {
    const state = get();
    if (state.index > 0) {
      const prevIdx = state.index - 1;
      const item = state.items[prevIdx]!;
      set({ index: prevIdx, active: true });
      saveYtQueue({ items: state.items, index: prevIdx, autoPlayNext: state.autoPlayNext });
      return item;
    }
    return null;
  },
}));
