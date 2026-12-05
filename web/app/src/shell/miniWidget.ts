import { artworkAtPixels } from '@/lib/artwork';
import { getAudio, getPlayhead, usePlayer } from '@/state/player';

let activePipWindow: Window | null = null;
let unsubscribe: (() => void) | null = null;
let progressTimer: number | null = null;
let lastArtUrl: string | null = null;

const PREV_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M11.6 6.4 4.4 11.2a1 1 0 0 0 0 1.6l7.2 4.8a1 1 0 0 0 1.55-.83V7.23a1 1 0 0 0-1.55-.83Zm8.5 0-7.2 4.8a1 1 0 0 0 0 1.6l7.2 4.8a1 1 0 0 0 1.55-.83V7.23a1 1 0 0 0-1.55-.83Z"/></svg>`;
const NEXT_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12.4 6.4 19.6 11.2a1 1 0 0 1 0 1.6l-7.2 4.8a1 1 0 0 1-1.55-.83V7.23a1 1 0 0 1 1.55-.83Zm-8.5 0 7.2 4.8a1 1 0 0 1 0 1.6l-7.2 4.8A1 1 0 0 1 2.35 16.8V7.23a1 1 0 0 1 1.55-.83Z"/></svg>`;
const PLAY_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a1 1 0 0 0 1.54.84l10.2-6.4a1 1 0 0 0 0-1.68l-10.2-6.4A1 1 0 0 0 8 5.6Z"/></svg>`;
const PAUSE_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.4"/><rect x="13.5" y="5" width="4" height="14" rx="1.4"/></svg>`;

const artColorCache = new Map<string, { bg: string; accent: string }>();

async function extractArtColors(url: string): Promise<{ bg: string; accent: string }> {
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
  if (!ctx) return { bg: '30, 30, 38', accent: '250, 45, 72' };
  ctx.drawImage(img, 0, 0, 8, 8);
  const { data } = ctx.getImageData(0, 0, 8, 8);

  let r = 0;
  let g = 0;
  let b = 0;
  let bestSat = -1;
  let ar = 250;
  let ag = 45;
  let ab = 72;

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
    if (sat > bestSat && max > 70) {
      bestSat = sat;
      ar = pr;
      ag = pg;
      ab = pb;
    }
  }

  const n = data.length / 4;
  const bg = `${Math.round((r / n) * 0.45)}, ${Math.round((g / n) * 0.45)}, ${Math.round((b / n) * 0.45)}`;
  // Boost accent brightness if too dark so the play pill stays vibrant
  const aMax = Math.max(ar, ag, ab, 1);
  const boost = aMax < 165 ? 185 / aMax : 1;
  const accent = bestSat > 0.15
    ? `${Math.min(255, Math.round(ar * boost))}, ${Math.min(255, Math.round(ag * boost))}, ${Math.min(255, Math.round(ab * boost))}`
    : '250, 45, 72';

  const result = { bg, accent };
  artColorCache.set(url, result);
  return result;
}

function applyTheme(win: Window, artUrl: string | null) {
  const root = win.document.documentElement;
  if (!artUrl) {
    root.style.setProperty('--mw-bg', '26, 26, 34');
    root.style.setProperty('--mw-accent', '250, 45, 72');
    return;
  }
  void extractArtColors(artUrl)
    .then(({ bg, accent }) => {
      if (win.closed) return;
      root.style.setProperty('--mw-bg', bg);
      root.style.setProperty('--mw-accent', accent);
    })
    .catch(() => {
      if (win.closed) return;
      root.style.setProperty('--mw-bg', '26, 26, 34');
      root.style.setProperty('--mw-accent', '250, 45, 72');
    });
}

function updateProgress(win: Window) {
  const fill = win.document.getElementById('mw-progress-fill');
  if (!fill) return;
  const { nowPlaying } = usePlayer.getState();
  const audio = getAudio();
  const current = getPlayhead()?.sec ?? audio?.currentTime ?? 0;
  const dur = (audio && Number.isFinite(audio.duration) && audio.duration > 0)
    ? audio.duration
    : (nowPlaying?.durationSec ?? 0);
  const pct = dur > 0 ? Math.min(100, Math.max(0, (current / dur) * 100)) : 0;
  fill.style.width = `${pct.toFixed(2)}%`;
}

function renderWidget(win: Window) {
  const { nowPlaying, status } = usePlayer.getState();
  const doc = win.document;
  const titleEl = doc.getElementById('mw-title');
  const artistEl = doc.getElementById('mw-artist');
  const artEl = doc.getElementById('mw-art') as HTMLImageElement | null;
  const backdropEl = doc.getElementById('mw-backdrop');
  const playBtn = doc.getElementById('mw-play');

  const artUrl = nowPlaying?.artworkUrl || null;
  const displayArt = artUrl || `${location.origin}/logo.png`;

  if (titleEl) titleEl.textContent = nowPlaying?.title || 'Nothing Playing';
  if (artistEl) artistEl.textContent = nowPlaying?.artist || 'Select a song to play';
  if (artEl && artEl.src !== displayArt) artEl.src = displayArt;
  if (backdropEl) {
    backdropEl.style.backgroundImage = `url("${displayArt}")`;
  }
  if (artUrl !== lastArtUrl) {
    lastArtUrl = artUrl;
    applyTheme(win, artUrl);
  }
  if (playBtn) {
    const isPlaying = status === 'playing' || status === 'buffering';
    playBtn.innerHTML = isPlaying ? PAUSE_SVG : PLAY_SVG;
    playBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
  }
  updateProgress(win);
}

export async function toggleMiniWidget(): Promise<boolean> {
  if (activePipWindow && !activePipWindow.closed) {
    activePipWindow.close();
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
    if (progressTimer !== null) clearInterval(progressTimer);
    progressTimer = null;
    lastArtUrl = null;
    return false;
  }

  const pip = (window as unknown as {
    documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
  }).documentPictureInPicture;

  const win = pip
    ? await pip.requestWindow({ width: 380, height: 118 })
    : window.open('', 'bitchord-mini-widget', 'width=380,height=124,resizable=yes');

  if (!win) return false;
  activePipWindow = win;
  lastArtUrl = null;

  win.document.head.innerHTML = `
    <title>Mini Player</title>
    <style>
      :root { --mw-bg: 26, 26, 34; --mw-accent: 250, 45, 72; }
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; }
      body {
        position: relative;
        height: 100vh;
        overflow: hidden;
        user-select: none;
        background: rgb(var(--mw-bg));
        color: #fff;
        display: flex;
        align-items: center;
        padding: 10px;
      }
      #mw-backdrop {
        position: fixed;
        inset: -24px;
        background-size: cover;
        background-position: center;
        filter: blur(28px) saturate(1.7) brightness(0.58);
        transform: scale(1.15);
        transition: background-image 0.45s ease;
        z-index: 0;
      }
      .tint {
        position: fixed;
        inset: 0;
        background: radial-gradient(circle at 20% 20%, rgba(var(--mw-accent), 0.24), transparent 65%),
                    linear-gradient(135deg, rgba(var(--mw-bg), 0.52), rgba(10, 10, 14, 0.72));
        transition: background 0.45s ease;
        z-index: 1;
      }
      .glass {
        position: relative;
        z-index: 2;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 14px;
        border-radius: 20px;
        background: rgba(255, 255, 255, 0.09);
        backdrop-filter: blur(26px) saturate(1.9);
        -webkit-backdrop-filter: blur(26px) saturate(1.9);
        border: 1px solid rgba(255, 255, 255, 0.18);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.16);
        overflow: hidden;
      }
      #mw-art {
        width: 64px;
        height: 64px;
        border-radius: 12px;
        object-fit: cover;
        flex-shrink: 0;
        background: rgba(255, 255, 255, 0.08);
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.38);
      }
      .meta {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      #mw-title {
        font-size: 13.5px;
        font-weight: 650;
        letter-spacing: -0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
      }
      #mw-artist {
        font-size: 11.5px;
        color: rgba(255, 255, 255, 0.74);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .controls {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      button {
        border: 0;
        background: rgba(255, 255, 255, 0.11);
        color: rgba(255, 255, 255, 0.92);
        width: 32px;
        height: 32px;
        border-radius: 999px;
        cursor: pointer;
        display: grid;
        place-items: center;
        transition: background 0.15s ease, transform 0.12s ease;
      }
      button:hover { background: rgba(255, 255, 255, 0.22); }
      button:active { transform: scale(0.93); }
      #mw-play {
        width: 38px;
        height: 38px;
        background: rgba(var(--mw-accent), 0.92);
        color: #fff;
        box-shadow: 0 4px 14px rgba(var(--mw-accent), 0.45);
      }
      #mw-play:hover { background: rgb(var(--mw-accent)); }
      .progress {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 3px;
        background: rgba(255, 255, 255, 0.12);
      }
      #mw-progress-fill {
        height: 100%;
        width: 0%;
        background: rgb(var(--mw-accent));
        transition: width 0.35s linear, background 0.45s ease;
      }
    </style>
  `;

  win.document.body.innerHTML = `
    <div id="mw-backdrop"></div>
    <div class="tint"></div>
    <div class="glass">
      <img id="mw-art" alt="" />
      <div class="meta">
        <div id="mw-title"></div>
        <div id="mw-artist"></div>
      </div>
      <div class="controls">
        <button id="mw-prev" aria-label="Previous" title="Previous">${PREV_SVG}</button>
        <button id="mw-play" aria-label="Play" title="Play / Pause">${PLAY_SVG}</button>
        <button id="mw-next" aria-label="Next" title="Next">${NEXT_SVG}</button>
      </div>
      <div class="progress"><div id="mw-progress-fill"></div></div>
    </div>
  `;

  win.document.getElementById('mw-prev')?.addEventListener('click', () => usePlayer.getState().previous());
  win.document.getElementById('mw-play')?.addEventListener('click', () => usePlayer.getState().togglePlay());
  win.document.getElementById('mw-next')?.addEventListener('click', () => usePlayer.getState().next());

  renderWidget(win);
  unsubscribe = usePlayer.subscribe(() => {
    if (!win.closed) renderWidget(win);
  });
  progressTimer = window.setInterval(() => {
    if (!win.closed) updateProgress(win);
  }, 500);
  win.addEventListener('pagehide', () => {
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
    if (progressTimer !== null) clearInterval(progressTimer);
    progressTimer = null;
    lastArtUrl = null;
  });
  return true;
}
