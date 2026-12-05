import { usePlayer } from '@/state/player';

let activePipWindow: Window | null = null;
let unsubscribe: (() => void) | null = null;

function renderWidget(win: Window) {
  const { nowPlaying, status } = usePlayer.getState();
  const doc = win.document;
  const titleEl = doc.getElementById('mw-title');
  const artistEl = doc.getElementById('mw-artist');
  const artEl = doc.getElementById('mw-art') as HTMLImageElement | null;
  const playBtn = doc.getElementById('mw-play');

  if (titleEl) titleEl.textContent = nowPlaying?.title || 'Nothing Playing';
  if (artistEl) artistEl.textContent = nowPlaying?.artist || 'Select a song to play';
  if (artEl) {
    artEl.src = nowPlaying?.artworkUrl || `${location.origin}/logo.png`;
  }
  if (playBtn) {
    playBtn.textContent = status === 'playing' ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', status === 'playing' ? 'Pause' : 'Play');
  }
}

export async function toggleMiniWidget(): Promise<boolean> {
  if (activePipWindow && !activePipWindow.closed) {
    activePipWindow.close();
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
    return false;
  }

  const pip = (window as unknown as {
    documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
  }).documentPictureInPicture;

  const win = pip
    ? await pip.requestWindow({ width: 360, height: 132 })
    : window.open('', 'tunein-mini-widget', 'width=360,height=140,resizable=yes');

  if (!win) return false;
  activePipWindow = win;

  win.document.head.innerHTML = `
    <title>Mini Player</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; }
      body { background: #141418; color: #fff; display: flex; align-items: center; gap: 12px; padding: 14px; height: 100vh; overflow: hidden; user-select: none; }
      #mw-art { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; flex-shrink: 0; background: #26262b; }
      .meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      #mw-title { font-size: 14px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #mw-artist { font-size: 12px; color: rgba(255,255,255,0.68); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .controls { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
      button { border: 0; background: rgba(255,255,255,0.12); color: #fff; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 13px; display: grid; place-items: center; transition: background 0.15s; }
      button:hover { background: rgba(255,255,255,0.24); }
      #mw-play { background: #fa2d48; width: 36px; height: 36px; font-size: 14px; }
      #mw-play:hover { background: #ff3b56; }
    </style>
  `;
  win.document.body.innerHTML = `
    <img id="mw-art" alt="" />
    <div class="meta">
      <div id="mw-title"></div>
      <div id="mw-artist"></div>
      <div class="controls">
        <button id="mw-prev" aria-label="Previous">⏮</button>
        <button id="mw-play" aria-label="Play">▶</button>
        <button id="mw-next" aria-label="Next">⏭</button>
      </div>
    </div>
  `;

  win.document.getElementById('mw-prev')?.addEventListener('click', () => usePlayer.getState().previous());
  win.document.getElementById('mw-play')?.addEventListener('click', () => usePlayer.getState().togglePlay());
  win.document.getElementById('mw-next')?.addEventListener('click', () => usePlayer.getState().next());

  renderWidget(win);
  unsubscribe = usePlayer.subscribe(() => {
    if (!win.closed) renderWidget(win);
  });
  win.addEventListener('pagehide', () => {
    activePipWindow = null;
    unsubscribe?.();
    unsubscribe = null;
  });
  return true;
}
