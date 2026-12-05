import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  Object.assign(globalThis, {
    window: globalThis,
    localStorage: storage,
    sessionStorage: storage,
    document: {
      documentElement: { setAttribute: () => {} },
    },
  });
});

import { EQ_PRESETS } from '@/playback/audio/dsp';
import { usePlayer } from '@/state/player';
import { CURATED_WALLPAPERS, useUi } from '@/state/ui';

describe('Appearance, Sleep Timer & EQ Presets', () => {
  beforeEach(() => {
    useUi.getState().setCustomBackground(null);
    useUi.getState().setBackgroundBlur(0);
    useUi.getState().setBackgroundBrightness(1);
    useUi.getState().setBackgroundFade(false);
    usePlayer.getState().setSleepTimer('off');
  });

  it('provides curated wallpapers and clamps blur and brightness', () => {
    expect(CURATED_WALLPAPERS.length).toBeGreaterThanOrEqual(3);
    useUi.getState().setCustomBackground(CURATED_WALLPAPERS[0]!.url);
    expect(useUi.getState().customBackground).toBe(CURATED_WALLPAPERS[0]!.url);

    useUi.getState().setBackgroundBlur(30);
    expect(useUi.getState().backgroundBlur).toBe(24);
    useUi.getState().setBackgroundBlur(-5);
    expect(useUi.getState().backgroundBlur).toBe(0);

    useUi.getState().setBackgroundBrightness(2.5);
    expect(useUi.getState().backgroundBrightness).toBe(1.5);
    useUi.getState().setBackgroundBrightness(0.1);
    expect(useUi.getState().backgroundBrightness).toBe(0.3);

    useUi.getState().setBackgroundFade(true);
    expect(useUi.getState().backgroundFade).toBe(true);
  });

  it('sets and clears sleep timer modes', () => {
    usePlayer.getState().setSleepTimer('15m');
    expect(usePlayer.getState().sleepTimerMode).toBe('15m');
    expect(usePlayer.getState().sleepTimerEnd).toBeGreaterThan(Date.now());

    usePlayer.getState().setSleepTimer('end-of-track');
    expect(usePlayer.getState().sleepTimerMode).toBe('end-of-track');
    expect(usePlayer.getState().sleepTimerEnd).toBeNull();

    usePlayer.getState().setSleepTimer('off');
    expect(usePlayer.getState().sleepTimerMode).toBe('off');
  });

  it('includes Bass Boost, Vocal Clarity, Electronic, Pop, and Rock EQ presets', () => {
    expect(EQ_PRESETS['Bass Boost']).toHaveLength(10);
    expect(EQ_PRESETS['Vocal Clarity']).toHaveLength(10);
    expect(EQ_PRESETS['Electronic']).toHaveLength(10);
    expect(EQ_PRESETS['Pop']).toHaveLength(10);
    expect(EQ_PRESETS['Rock']).toHaveLength(10);
  });
});
