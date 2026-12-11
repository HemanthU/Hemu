import { create } from 'zustand';

export type SidePanel = 'up-next' | 'lyrics' | null;
export type FullScreenPanel = 'lyrics' | 'queue' | null;
export type ThemePreset = 'frosted' | 'oled' | 'indigo' | 'emerald' | 'amber';

interface UiState {
  /** The right-hand glass panel (report §7); one of Up Next or Lyrics at a time. */
  sidePanel: SidePanel;
  toggleSidePanel: (panel: Exclude<SidePanel, null>) => void;
  closeSidePanel: () => void;
  /** The full-screen player: artwork, controls and lyrics over the artwork's mesh (report §7). */
  fullScreen: boolean;
  setFullScreen: (open: boolean) => void;
  /** Active right-hand column inside the full-screen player (lyrics, queue, or null). */
  fullScreenPanel: FullScreenPanel;
  setFullScreenPanel: (panel: FullScreenPanel) => void;
  /** Ctrl+K Command Palette. */
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  /** Keyboard Shortcuts help modal (`?`). */
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  /** The sidebar as a drawer, below 484px where it's otherwise hidden. */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  /** The extension install banner, dismissed for this tab only. */
  installBannerDismissed: boolean;
  dismissInstallBanner: () => void;
  /** Collapsed sidebar (compact icon rail on desktop). */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  /** Visual theme preset. */
  theme: ThemePreset;
  setTheme: (theme: ThemePreset) => void;
  /** Glassmorphism specular highlights and depth blur. */
  glassMorphism: boolean;
  setGlassMorphism: (enabled: boolean) => void;
  /** Custom background image (Data URL or URL). */
  customBackground: string | null;
  setCustomBackground: (url: string | null) => void;
  /** Background opacity (0.05 to 1.0). */
  backgroundOpacity: number;
  setBackgroundOpacity: (opacity: number) => void;
  /** Optional dark fade/scrim layer over the background. */
  backgroundFade: boolean;
  setBackgroundFade: (enabled: boolean) => void;
  /** Background blur in pixels (0 to 24). */
  backgroundBlur: number;
  setBackgroundBlur: (blur: number) => void;
  /** Background brightness multiplier (0.3 to 1.5). */
  backgroundBrightness: number;
  setBackgroundBrightness: (brightness: number) => void;
  /** Horizontal focal position of the background photo (0% left to 100% right). */
  backgroundPositionX: number;
  setBackgroundPositionX: (posX: number) => void;
  /** Vertical focal position of the background photo (0% top to 100% bottom). */
  backgroundPositionY: number;
  setBackgroundPositionY: (posY: number) => void;
  /** Zoom/crop scale of the background photo (100% to 200%). */
  backgroundZoom: number;
  setBackgroundZoom: (zoom: number) => void;
  /** Real-time audio-reactive waveform bars in Mini Player and Full-Screen Player. */
  reactiveWaveform: boolean;
  setReactiveWaveform: (enabled: boolean) => void;
  /** Show center -10s / Play / +10s overlay buttons on YouTube videos. */
  videoCenterControls: boolean;
  setVideoCenterControls: (enabled: boolean) => void;
  /** Video bottom progress bar placement: 'above' (Option A) or 'inline' (Option B). */
  videoBarLayout: 'above' | 'inline';
  setVideoBarLayout: (layout: 'above' | 'inline') => void;
}

export const CURATED_WALLPAPERS: { id: string; name: string; preview: string; url: string }[] = [
  {
    id: 'abstract-mesh',
    name: 'Abstract Mesh',
    preview: 'radial-gradient(circle at 20% 30%, #ff2d55, transparent 55%), radial-gradient(circle at 80% 70%, #5856d6, #111116)',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><defs><radialGradient id="a" cx="20%" cy="25%" r="60%"><stop offset="0%" stop-color="#ff2d55" stop-opacity="0.85"/><stop offset="100%" stop-color="#111118" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="80%" cy="75%" r="65%"><stop offset="0%" stop-color="#5e5ce6" stop-opacity="0.85"/><stop offset="100%" stop-color="#0a0a0f" stop-opacity="0"/></radialGradient><radialGradient id="c" cx="65%" cy="20%" r="50%"><stop offset="0%" stop-color="#ff9f0a" stop-opacity="0.45"/><stop offset="100%" stop-color="#0a0a0f" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="800" fill="#0d0d14"/><rect width="1200" height="800" fill="url(#a)"/><rect width="1200" height="800" fill="url(#b)"/><rect width="1200" height="800" fill="url(#c)"/></svg>',
    )}`,
  },
  {
    id: 'midnight-aurora',
    name: 'Midnight Aurora',
    preview: 'linear-gradient(135deg, #042f2e 0%, #0f172a 55%, #1e1b4b 100%)',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#03191e"/><stop offset="55%" stop-color="#0b132b"/><stop offset="100%" stop-color="#1b1444"/></linearGradient><radialGradient id="g1" cx="35%" cy="30%" r="55%"><stop offset="0%" stop-color="#10b981" stop-opacity="0.55"/><stop offset="100%" stop-color="#03191e" stop-opacity="0"/></radialGradient><radialGradient id="g2" cx="75%" cy="65%" r="55%"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45"/><stop offset="100%" stop-color="#0b132b" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="800" fill="url(#bg)"/><rect width="1200" height="800" fill="url(#g1)"/><rect width="1200" height="800" fill="url(#g2)"/></svg>',
    )}`,
  },
  {
    id: 'minimal-dark',
    name: 'Minimal Dark',
    preview: 'linear-gradient(160deg, #27272a 0%, #121214 60%, #09090b 100%)',
    url: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><defs><radialGradient id="m" cx="50%" cy="20%" r="75%"><stop offset="0%" stop-color="#3f3f46" stop-opacity="0.55"/><stop offset="60%" stop-color="#18181b" stop-opacity="0.9"/><stop offset="100%" stop-color="#09090b" stop-opacity="1"/></radialGradient></defs><rect width="1200" height="800" fill="url(#m)"/></svg>',
    )}`,
  },
];

const BANNER_KEY = 'hemu:install-banner-dismissed';
const SIDEBAR_COLLAPSED_KEY = 'hemu:sidebar-collapsed';
const THEME_KEY = 'hemu:theme-preset';
const GLASS_KEY = 'hemu:glassmorphism';
const BG_IMAGE_KEY = 'hemu:custom-background';
const BG_OPACITY_KEY = 'hemu:background-opacity';
const BG_FADE_KEY = 'hemu:background-fade';
const BG_BLUR_KEY = 'hemu:background-blur';
const BG_BRIGHTNESS_KEY = 'hemu:background-brightness';

const initialTheme: ThemePreset = (typeof localStorage !== 'undefined' && (localStorage.getItem(THEME_KEY) as ThemePreset)) || 'frosted';
const initialGlass: boolean = typeof localStorage === 'undefined' || localStorage.getItem(GLASS_KEY) !== 'false';
const initialBgImage: string | null = (typeof localStorage !== 'undefined' && localStorage.getItem(BG_IMAGE_KEY)) || null;
const initialBgOpacity: number = (() => {
  if (typeof localStorage === 'undefined') return 1;
  const raw = Number(localStorage.getItem(BG_OPACITY_KEY));
  return Number.isFinite(raw) && raw >= 0.05 && raw <= 1 ? raw : 1;
})();
const initialBgFade: boolean = typeof localStorage !== 'undefined' && localStorage.getItem(BG_FADE_KEY) === 'true';
const initialBgBlur: number = (() => {
  if (typeof localStorage === 'undefined') return 0;
  const raw = Number(localStorage.getItem(BG_BLUR_KEY));
  return Number.isFinite(raw) && raw >= 0 && raw <= 24 ? raw : 0;
})();
const initialBgBrightness: number = (() => {
  if (typeof localStorage === 'undefined') return 1;
  const raw = Number(localStorage.getItem(BG_BRIGHTNESS_KEY));
  return Number.isFinite(raw) && raw >= 0.3 && raw <= 1.5 ? raw : 1;
})();

if (typeof document !== 'undefined') {
  document.documentElement.setAttribute('data-theme', initialTheme);
  document.documentElement.setAttribute('data-glassmorphism', String(initialGlass));
  document.documentElement.setAttribute('data-custom-bg', String(Boolean(initialBgImage)));
}

export const useUi = create<UiState>()((set) => ({
  sidePanel: null,
  toggleSidePanel: (panel) => set((s) => ({ sidePanel: s.sidePanel === panel ? null : panel })),
  closeSidePanel: () => set({ sidePanel: null }),
  fullScreen: false,
  setFullScreen: (fullScreen) => set({ fullScreen }),
  fullScreenPanel: 'lyrics',
  setFullScreenPanel: (fullScreenPanel) => set({ fullScreenPanel }),
  commandPaletteOpen: false,
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  shortcutsOpen: false,
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  drawerOpen: false,
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  installBannerDismissed: sessionStorage.getItem(BANNER_KEY) === '1',
  dismissInstallBanner: () => {
    sessionStorage.setItem(BANNER_KEY, '1');
    set({ installBannerDismissed: true });
  },
  sidebarCollapsed: localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1',
  toggleSidebar: () =>
    set((s) => {
      const next = !s.sidebarCollapsed;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {}
      return { sidebarCollapsed: next };
    }),
  setSidebarCollapsed: (sidebarCollapsed) => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {}
    set({ sidebarCollapsed });
  },
  theme: initialTheme,
  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
      document.documentElement.setAttribute('data-theme', theme);
    } catch {}
    set({ theme });
  },
  glassMorphism: initialGlass,
  setGlassMorphism: (glassMorphism) => {
    try {
      localStorage.setItem(GLASS_KEY, String(glassMorphism));
      document.documentElement.setAttribute('data-glassmorphism', String(glassMorphism));
    } catch {}
    set({ glassMorphism });
  },
  customBackground: initialBgImage,
  setCustomBackground: (customBackground) => {
    try {
      document.documentElement.setAttribute('data-custom-bg', String(Boolean(customBackground)));
      if (customBackground) localStorage.setItem(BG_IMAGE_KEY, customBackground);
      else localStorage.removeItem(BG_IMAGE_KEY);
    } catch {}
    set({ customBackground });
  },
  backgroundOpacity: initialBgOpacity,
  setBackgroundOpacity: (opacity) => {
    const backgroundOpacity = Math.min(1, Math.max(0.05, opacity));
    try {
      localStorage.setItem(BG_OPACITY_KEY, String(backgroundOpacity));
    } catch {}
    set({ backgroundOpacity });
  },
  backgroundFade: initialBgFade,
  setBackgroundFade: (backgroundFade) => {
    try {
      localStorage.setItem(BG_FADE_KEY, String(backgroundFade));
    } catch {}
    set({ backgroundFade });
  },
  backgroundBlur: initialBgBlur,
  setBackgroundBlur: (blur) => {
    const backgroundBlur = Math.min(24, Math.max(0, Math.round(blur)));
    try {
      localStorage.setItem(BG_BLUR_KEY, String(backgroundBlur));
    } catch {}
    set({ backgroundBlur });
  },
  backgroundBrightness: initialBgBrightness,
  setBackgroundBrightness: (brightness) => {
    const backgroundBrightness = Math.min(1.5, Math.max(0.3, brightness));
    try {
      localStorage.setItem(BG_BRIGHTNESS_KEY, String(backgroundBrightness));
    } catch {}
    set({ backgroundBrightness });
  },
  backgroundPositionX: (() => {
    if (typeof localStorage === 'undefined') return 50;
    const raw = Number(localStorage.getItem('hemu:bg-pos-x'));
    return Number.isFinite(raw) && raw >= 0 && raw <= 100 ? raw : 50;
  })(),
  setBackgroundPositionX: (posX) => {
    const backgroundPositionX = Math.min(100, Math.max(0, Math.round(posX)));
    try {
      localStorage.setItem('hemu:bg-pos-x', String(backgroundPositionX));
    } catch {}
    set({ backgroundPositionX });
  },
  backgroundPositionY: (() => {
    if (typeof localStorage === 'undefined') return 50;
    const raw = Number(localStorage.getItem('hemu:bg-pos-y'));
    return Number.isFinite(raw) && raw >= 0 && raw <= 100 ? raw : 50;
  })(),
  setBackgroundPositionY: (posY) => {
    const backgroundPositionY = Math.min(100, Math.max(0, Math.round(posY)));
    try {
      localStorage.setItem('hemu:bg-pos-y', String(backgroundPositionY));
    } catch {}
    set({ backgroundPositionY });
  },
  backgroundZoom: (() => {
    if (typeof localStorage === 'undefined') return 100;
    const raw = Number(localStorage.getItem('hemu:bg-zoom'));
    return Number.isFinite(raw) && raw >= 100 && raw <= 200 ? raw : 100;
  })(),
  setBackgroundZoom: (zoom) => {
    const backgroundZoom = Math.min(200, Math.max(100, Math.round(zoom)));
    try {
      localStorage.setItem('hemu:bg-zoom', String(backgroundZoom));
    } catch {}
    set({ backgroundZoom });
  },
  reactiveWaveform: typeof localStorage === 'undefined' ? true : localStorage.getItem('hemu:reactive-waveform') !== '0',
  setReactiveWaveform: (reactiveWaveform) => {
    try {
      localStorage.setItem('hemu:reactive-waveform', reactiveWaveform ? '1' : '0');
    } catch {}
    set({ reactiveWaveform });
  },
  videoCenterControls: typeof localStorage === 'undefined' ? true : localStorage.getItem('hemu:video-center-controls') !== '0',
  setVideoCenterControls: (videoCenterControls) => {
    try {
      localStorage.setItem('hemu:video-center-controls', videoCenterControls ? '1' : '0');
    } catch {}
    set({ videoCenterControls });
  },
  videoBarLayout:
    typeof localStorage !== 'undefined' && localStorage.getItem('hemu:video-bar-layout') === 'inline'
      ? 'inline'
      : 'above',
  setVideoBarLayout: (videoBarLayout) => {
    try {
      localStorage.setItem('hemu:video-bar-layout', videoBarLayout);
    } catch {}
    set({ videoBarLayout });
  },
}));

// For browser-driven tests, next to __bcPlayer.
if (import.meta.env.DEV) Object.assign(window, { __bcUi: useUi });
