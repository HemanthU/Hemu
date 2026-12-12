import { artworkAtPixels } from '@/lib/artwork';
import { getAudio, getAudioSpectrum, getPlayhead, usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';

let activePipWindow: Window | null = null;
let unsubscribe: (() => void) | null = null;
let progressTimer: number | null = null;
let lastArtUrl: string | null = null;
let nativeOpen = false;
let nativeSyncTimer: number | null = null;
let nativeUnsub: (() => void) | null = null;

const PREV_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M11.6 6.4 4.4 11.2a1 1 0 0 0 0 1.6l7.2 4.8a1 1 0 0 0 1.55-.83V7.23a1 1 0 0 0-1.55-.83Zm8.5 0-7.2 4.8a1 1 0 0 0 0 1.6l7.2 4.8a1 1 0 0 0 1.55-.83V7.23a1 1 0 0 0-1.55-.83Z"/></svg>`;
const NEXT_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12.4 6.4 19.6 11.2a1 1 0 0 1 0 1.6l-7.2 4.8a1 1 0 0 1-1.55-.83V7.23a1 1 0 0 1 1.55-.83Zm-8.5 0 7.2 4.8a1 1 0 0 1 0 1.6l-7.2 4.8A1 1 0 0 1 2.35 16.8V7.23a1 1 0 0 1 1.55-.83Z"/></svg>`;
const PLAY_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a1 1 0 0 0 1.54.84l10.2-6.4a1 1 0 0 0 0-1.68l-10.2-6.4A1 1 0 0 0 8 5.6Z"/></svg>`;
const PAUSE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.4"/><rect x="13.5" y="5" width="4" height="14" rx="1.4"/></svg>`;

const WAVE_HEIGHTS = [
  32, 54, 40, 72, 48, 86, 58, 92, 44, 68, 84, 52, 78, 38, 90, 62, 96, 70,
  46, 82, 56, 74, 42, 88, 60, 48, 76, 36, 66, 52, 80, 44, 64, 34, 50, 28,
];

const artColorCache = new Map<string, { bg: string; glow: string }>();

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

async function extractArtColors(url: string): Promise<{ bg: string; glow: string }> {
  const cached = artColorCache.get(url);
  if (cached) return cached;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  img.src = artworkAtPixels(url, 60);
  await img.decode();

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { bg: '30, 32, 40', glow: '140, 150, 175' };
  ctx.drawImage(img, 0, 0, 8, 8);
  const { data } = ctx.getImageData(0, 0, 8, 8);

  let r = 0;
  let g = 0;
  let b = 0;
  let bestSat = -1;
  let ar = 140;
  let ag = 150;
  let ab = 175;

  for (let i = 0; i < data.length; i += 4) {
    const pr = data[i]!;
    const pg = data[i + 1]!;
    const pb = data[i + 2]!;
    r += pr;
    g += pg;
    b += pb;
    const max = Math.max(pr, pg, pb);
    const min = Math.min(pr, pg, pb);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat > bestSat && max > 60) {
      bestSat = sat;
      ar = pr;
      ag = pg;
      ab = pb;
    }
  }

  const n = data.length / 4;
  const bg = `${Math.round((r / n) * 0.55)}, ${Math.round((g / n) * 0.55)}, ${Math.round((b / n) * 0.55)}`;
  const aMax = Math.max(ar, ag, ab, 1);
  const boost = aMax < 160 ? 175 / aMax : 1;
  const glow = bestSat > 0.12
    ? `${Math.min(255, Math.round(ar * boost))}, ${Math.min(255, Math.round(ag * boost))}, ${Math.min(255, Math.round(ab * boost))}`
    : `${Math.min(255, Math.round((r / n) * 1.2))}, ${Math.min(255, Math.round((g / n) * 1.2))}, ${Math.min(255, Math.round((b / n) * 1.2))}`;

  const result = { bg, glow };
  artColorCache.set(url, result);
  return result;
}

function applyTheme(win: Window, artUrl: string | null) {
  const root = win.document.documentElement;
  if (!artUrl) {
    root.style.setProperty('--mw-bg', '30, 32, 40');
    root.style.setProperty('--mw-glow', '140, 150, 175');
    return;
  }
  void extractArtColors(artUrl)
    .then(({ bg, glow }) => {
      if (win.closed) return;
      root.style.setProperty('--mw-bg', bg);
      root.style.setProperty('--mw-glow', glow);
    })
    .catch(() => {
      if (win.closed) return;
      root.style.setProperty('--mw-bg', '30, 32, 40');
      root.style.setProperty('--mw-glow', '140, 150, 175');
    });
}

function getTiming(): { current: number; duration: number } {
  const { nowPlaying } = usePlayer.getState();
  const audio = getAudio();
  const current = getPlayhead()?.sec ?? audio?.currentTime ?? 0;
  const duration = (audio && Number.isFinite(audio.duration) && audio.duration > 0)
    ? audio.duration
    : (nowPlaying?.durationSec ?? 0);
  return { current, duration };
}

function pushNativeState() {
  if (!nativeOpen) return;
  const { nowPlaying, status } = usePlayer.getState();
  const { current, duration } = getTiming();
  const isPlaying = status === 'playing' || status === 'buffering';
  const reactive = isPlaying && useUi.getState().reactiveWaveform;
  const spectrum = reactive ? getAudioSpectrum(WAVE_HEIGHTS.length) : null;
  const levels = spectrum
    ? spectrum.map((v, i) => {
        const baseH = WAVE_HEIGHTS[i] ?? 48;
        const energy = Math.pow(v, 1.6);
        return Math.round(Math.min(100, Math.max(18, baseH * (0.55 + 0.55 * energy))));
      })
    : null;
  const hiResArt = nowPlaying?.artworkUrl ? artworkAtPixels(nowPlaying.artworkUrl, 512) : '';
  void fetch('/_bridge/mini/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: nowPlaying?.title || 'Nothing Playing',
      artist: nowPlaying?.artist || 'Select a song to play',
      artworkUrl: hiResArt,
      playing: isPlaying,
      currentSec: current,
      durationSec: duration,
      levels,
    }),
  })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { open?: boolean };
      if (data.open === false) stopNativeSync();
    })
    .catch(() => {});
}

function startNativeSync() {
  nativeOpen = true;
  pushNativeState();
  if (!nativeUnsub) {
    nativeUnsub = usePlayer.subscribe(() => pushNativeState());
  }
  if (nativeSyncTimer === null) {
    nativeSyncTimer = window.setInterval(() => pushNativeState(), 120);
  }
}

export function stopNativeSync() {
  nativeOpen = false;
  nativeUnsub?.();
  nativeUnsub = null;
  if (nativeSyncTimer !== null) {
    clearInterval(nativeSyncTimer);
    nativeSyncTimer = null;
  }
}

function updateWaveform(win: Window) {
  const barsWrap = win.document.getElementById('mw-wave');
  const elapsedEl = win.document.getElementById('mw-elapsed');
  const remEl = win.document.getElementById('mw-rem');
  if (!barsWrap) return;

  const { status } = usePlayer.getState();
  const { current, duration } = getTiming();
  const pct = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;
  const cutoff = Math.floor(pct * WAVE_HEIGHTS.length);
  const reactive = (status === 'playing' || status === 'buffering') && useUi.getState().reactiveWaveform;
  const spectrum = reactive ? getAudioSpectrum(WAVE_HEIGHTS.length) : null;

  const bars = barsWrap.children;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i] as HTMLElement;
    bar.style.background = i <= cutoff && duration > 0
      ? 'rgba(255, 255, 255, 0.92)'
      : 'rgba(255, 255, 255, 0.24)';
    const baseH = WAVE_HEIGHTS[i] ?? 40;
    const energy = spectrum ? Math.pow(spectrum[i] ?? 0, 1.6) : 0;
    const h = spectrum ? Math.round(Math.max(18, Math.min(100, baseH * (0.55 + 0.55 * energy)))) : baseH;
    bar.style.height = `${h}%`;
  }

  if (elapsedEl) elapsedEl.textContent = formatClock(current);
  if (remEl) remEl.textContent = duration > 0 ? `-${formatClock(Math.max(0, duration - current))}` : '-0:00';
}

function renderWidget(win: Window) {
  const { nowPlaying, status } = usePlayer.getState();
  const doc = win.document;
  const titleEl = doc.getElementById('mw-title');
  const artistEl = doc.getElementById('mw-artist');
  const artEl = doc.getElementById('mw-art') as HTMLImageElement | null;
  const playBtn = doc.getElementById('mw-play');

  const artUrl = nowPlaying?.artworkUrl || null;
  const displayArt = artUrl ? artworkAtPixels(artUrl, 512) : `${location.origin}/logo.png`;

  doc.title = nowPlaying?.title ? `${nowPlaying.title} · Mini Player` : 'Mini Player';
  if (titleEl) titleEl.textContent = nowPlaying?.title || 'Nothing Playing';
  if (artistEl) artistEl.textContent = nowPlaying?.artist || 'Select a song to play';
  if (artEl && artEl.src !== displayArt) artEl.src = displayArt;
  if (artUrl !== lastArtUrl) {
    lastArtUrl = artUrl;
    applyTheme(win, artUrl);
  }
  if (playBtn) {
    const isPlaying = status === 'playing' || status === 'buffering';
    playBtn.innerHTML = isPlaying ? PAUSE_SVG : PLAY_SVG;
    playBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
  }
  updateWaveform(win);
}

export async function toggleMiniWidget(): Promise<'opened' | 'closed' | 'unavailable'> {
  // Prefer the frameless native Always-on-Top window when running via local desktop launcher
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    try {
      const res = await fetch('/_bridge/mini/toggle', { method: 'POST' });
      const ctype = res.headers.get('content-type') || '';
      if (res.ok && ctype.includes('application/json')) {
        const data = (await res.json()) as { open?: boolean };
        if (data.open) {
          startNativeSync();
          return 'opened';
        }
        stopNativeSync();
        return 'closed';
      }
    } catch {
      // Fall back to browser PiP window
    }
  }

  if (activePipWindow && !activePipWindow.closed) {
    activePipWindow.close();
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
    if (progressTimer !== null) clearInterval(progressTimer);
    progressTimer = null;
    lastArtUrl = null;
    return 'closed';
  }

  const pip = (window as unknown as {
    documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
  }).documentPictureInPicture;

  let win: Window | null = null;
  try {
    win = pip
      ? await pip.requestWindow({ width: 410, height: 108 })
      : window.open('', 'bitchord-mini-widget', 'width=410,height=116,resizable=yes');
  } catch {
    win = null;
  }

  if (!win) return 'unavailable';
  activePipWindow = win;
  lastArtUrl = null;

  const waveBarsHtml = WAVE_HEIGHTS.map(
    (h) => `<span style="flex:1;height:${h}%;border-radius:99px;background:rgba(255,255,255,0.24);transition:background 0.15s ease;"></span>`,
  ).join('');

  win.document.head.innerHTML = `
    <title>Mini Player</title>
    <style>
      :root { --mw-bg: 30, 32, 40; --mw-glow: 140, 150, 175; }
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; }
      body {
        position: relative;
        height: 100vh;
        overflow: hidden;
        user-select: none;
        background: linear-gradient(125deg, rgba(var(--mw-glow), 0.28), rgba(var(--mw-bg), 0.94) 50%, rgba(16, 18, 24, 0.96));
        color: #fff;
        display: flex;
        align-items: center;
        padding: 0;
        transition: background 0.45s ease;
      }
      .glass {
        position: relative;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        background: linear-gradient(115deg, rgba(var(--mw-glow), 0.16), rgba(var(--mw-bg), 0.54) 50%, rgba(var(--mw-glow), 0.14));
        backdrop-filter: blur(28px) saturate(1.75);
        -webkit-backdrop-filter: blur(28px) saturate(1.75);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
        transition: background 0.45s ease;
      }
      #mw-art {
        width: 82px;
        height: 82px;
        border-radius: 14px;
        object-fit: cover;
        flex-shrink: 0;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.36);
      }
      .center {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
      }
      #mw-title {
        font-size: 13px;
        font-weight: 650;
        letter-spacing: -0.01em;
        color: rgba(255, 255, 255, 0.95);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #mw-artist {
        font-size: 11px;
        color: rgba(255, 255, 255, 0.65);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-bottom: 6px;
      }
      #mw-wave-wrap { cursor: pointer; }
      #mw-wave { display: flex; align-items: center; gap: 2px; height: 18px; }
      .times {
        display: flex;
        justify-content: space-between;
        margin-top: 3px;
        font-size: 10px;
        color: rgba(255, 255, 255, 0.56);
        font-variant-numeric: tabular-nums;
      }
      .controls {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      button {
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.07);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        color: rgba(255, 255, 255, 0.88);
        width: 30px;
        height: 30px;
        border-radius: 10px;
        cursor: pointer;
        display: grid;
        place-items: center;
        transition: background 0.15s ease, border-color 0.2s ease, transform 0.12s ease;
      }
      button:hover { background: rgba(255, 255, 255, 0.15); color: #fff; }
      button:active { transform: scale(0.93); }
      #mw-play {
        width: 36px;
        height: 36px;
        background: rgba(var(--mw-glow), 0.18);
        border-color: rgba(var(--mw-glow), 0.32);
        box-shadow: 0 4px 14px rgba(var(--mw-glow), 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.14);
      }
      #mw-play:hover { background: rgba(var(--mw-glow), 0.28); }
    </style>
  `;

  win.document.body.innerHTML = `
    <div class="glass">
      <img id="mw-art" alt="" />
      <div class="center">
        <div id="mw-title"></div>
        <div id="mw-artist"></div>
        <div id="mw-wave-wrap" title="Click to seek">
          <div id="mw-wave">${waveBarsHtml}</div>
          <div class="times">
            <span id="mw-elapsed">0:00</span>
            <span id="mw-rem">-0:00</span>
          </div>
        </div>
      </div>
      <div class="controls">
        <button id="mw-prev" aria-label="Previous" title="Previous">${PREV_SVG}</button>
        <button id="mw-play" aria-label="Play" title="Play / Pause">${PLAY_SVG}</button>
        <button id="mw-next" aria-label="Next" title="Next">${NEXT_SVG}</button>
      </div>
    </div>
  `;

  win.document.getElementById('mw-prev')?.addEventListener('click', () => usePlayer.getState().previous());
  win.document.getElementById('mw-play')?.addEventListener('click', () => usePlayer.getState().togglePlay());
  win.document.getElementById('mw-next')?.addEventListener('click', () => usePlayer.getState().next());
  win.document.getElementById('mw-wave-wrap')?.addEventListener('click', (e) => {
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const { duration } = getTiming();
    if (duration <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    usePlayer.getState().seek(ratio * duration);
    updateWaveform(win);
  });

  renderWidget(win);
  unsubscribe = usePlayer.subscribe(() => {
    if (!win.closed) renderWidget(win);
  });
  progressTimer = window.setInterval(() => {
    if (!win.closed) updateWaveform(win);
  }, 120);
  win.addEventListener('pagehide', () => {
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
    if (progressTimer !== null) clearInterval(progressTimer);
    progressTimer = null;
    lastArtUrl = null;
  });
  return 'opened';
}
