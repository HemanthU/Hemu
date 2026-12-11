import { getAudio, getPlayhead, usePlayer } from '@/state/player';
import { claimVideoSurface } from '@/state/video';
import { useYouTubeQueue } from '@/state/youtubeQueue';

let activeVideoPip: Window | null = null;

const WAVE_BARS = [
  28, 52, 38, 70, 44, 84, 56, 90, 42, 66, 82, 50, 76, 36, 88, 60, 94, 68, 44, 80, 54, 72, 40, 86, 58, 46, 74, 34, 64,
  50, 78, 42, 62, 32, 48, 26, 54, 70, 46, 82, 58, 74, 40, 66,
];

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function isVideoPipOpen(): boolean {
  return Boolean(activeVideoPip && !activeVideoPip.closed);
}

export function closeVideoPip(): void {
  if (activeVideoPip && !activeVideoPip.closed) {
    activeVideoPip.close();
  }
  activeVideoPip = null;
}

export async function openVideoPip(): Promise<boolean> {
  if (activeVideoPip && !activeVideoPip.closed) {
    closeVideoPip();
    return false;
  }
  const docPip = (
    window as unknown as {
      documentPictureInPicture?: {
        requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
      };
    }
  ).documentPictureInPicture;
  if (!docPip) return false;

  const win = await docPip.requestWindow({ width: 420, height: 240 });
  activeVideoPip = win;

  win.document.head.innerHTML = `
    <title>Video Player</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 100%; height: 100%; overflow: hidden;
        background: #000; color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        user-select: none;
      }
      .root { position: relative; width: 100%; height: 100%; background: #000; }
      #vp-host { width: 100%; height: 100%; }
      #vp-host video { width: 100%; height: 100%; object-fit: contain; display: block; }
      .bar {
        position: absolute; left: 0; right: 0; bottom: 0;
        padding: 18px 10px 6px;
        background: linear-gradient(to top, rgba(0,0,0,0.88), rgba(0,0,0,0.45) 60%, transparent);
        opacity: 0; transition: opacity 150ms ease;
        display: flex; flex-direction: column; gap: 4px;
      }
      .root.show-controls .bar { opacity: 1; pointer-events: auto; }
      .bar { pointer-events: none; }
      .wave {
        height: 12px; width: 100%; display: flex; align-items: center; gap: 2px; cursor: pointer;
      }
      .wave i {
        flex: 1; display: block; border-radius: 2px;
        background: rgba(255,255,255,0.24);
        transition: background 80ms linear;
      }
      .wave i.on { background: rgba(255,255,255,0.95); }
      .row {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
      }
      .grp { display: flex; align-items: center; gap: 3px; }
      button {
        border: 0; background: transparent; color: rgba(255,255,255,0.88);
        width: 24px; height: 24px; border-radius: 6px;
        display: grid; place-items: center; cursor: pointer;
        font-size: 11px; font-weight: 700;
      }
      button:hover { background: rgba(255,255,255,0.16); color: #fff; }
      #vp-time { font-size: 11px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,0.9); margin-left: 4px; }
    </style>
  `;

  win.document.body.innerHTML = `
    <div class="root" id="vp-root">
      <div id="vp-host"></div>
      <div class="bar" id="vp-bar">
        <div class="wave" id="vp-wave" title="Seek">
          ${WAVE_BARS.map((h) => `<i style="height:${Math.max(25, h)}%"></i>`).join('')}
        </div>
        <div class="row">
          <div class="grp">
            <button id="vp-prev" title="Previous">⏮</button>
            <button id="vp-back" title="-10s">-10</button>
            <button id="vp-play" title="Play / Pause">▶</button>
            <button id="vp-fwd" title="+10s">+10</button>
            <button id="vp-next" title="Next">⏭</button>
            <span id="vp-time">0:00 / 0:00</span>
          </div>
          <div class="grp">
            <button id="vp-mute" title="Mute / Unmute">🔊</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const host = win.document.getElementById('vp-host')!;
  const root = win.document.getElementById('vp-root')!;
  const wave = win.document.getElementById('vp-wave')!;
  const bars = Array.from(wave.children) as HTMLElement[];
  const playBtn = win.document.getElementById('vp-play')!;
  const muteBtn = win.document.getElementById('vp-mute')!;
  const timeEl = win.document.getElementById('vp-time')!;

  const releaseSurface = claimVideoSurface(host, 'contain');

  const syncUi = () => {
    const { status, muted, nowPlaying } = usePlayer.getState();
    const playing = status === 'playing' || status === 'buffering';
    playBtn.textContent = playing ? '❚❚' : '▶';
    muteBtn.textContent = muted ? '🔇' : '🔊';
    win.document.title = nowPlaying?.title ? `${nowPlaying.title} · PiP` : 'Video Player';

    const audio = getAudio();
    const head = getPlayhead();
    const cur = head?.sec ?? audio?.currentTime ?? 0;
    const dur = audio && Number.isFinite(audio.duration) ? audio.duration : (nowPlaying?.durationSec ?? 0);
    timeEl.textContent = `${fmtClock(cur)} / ${fmtClock(dur)}`;
    const pct = dur > 0 ? Math.min(1, Math.max(0, cur / dur)) : 0;
    const filled = Math.round(pct * bars.length);
    bars.forEach((b, i) => b.classList.toggle('on', i < filled));
  };

  // Show bottom bar only on explicit tap/click inside the PiP window; hide on blur/minimize.
  let hideTimer: number | null = null;
  const hideControls = () => {
    if (hideTimer !== null) win.clearTimeout(hideTimer);
    hideTimer = null;
    root.classList.remove('show-controls');
  };
  const flashControls = () => {
    root.classList.add('show-controls');
    if (hideTimer !== null) win.clearTimeout(hideTimer);
    hideTimer = win.setTimeout(hideControls, 2500);
  };

  host.addEventListener('click', () => {
    if (root.classList.contains('show-controls')) {
      usePlayer.getState().togglePlay();
      flashControls();
    } else {
      flashControls();
    }
  });
  win.addEventListener('blur', hideControls);

  win.document.getElementById('vp-prev')?.addEventListener('click', () => {
    const ytq = useYouTubeQueue.getState();
    if (ytq.active) {
      const prev = ytq.prevItem();
      if (prev) {
        void usePlayer.getState().playVideo(prev.id, {
          title: prev.title,
          artist: prev.artists[0]?.name ?? prev.subtitle,
          artworkUrl: prev.thumbnail,
          durationSec: prev.durationSec ?? undefined,
        });
        return;
      }
    }
    usePlayer.getState().previous();
  });
  win.document.getElementById('vp-next')?.addEventListener('click', () => {
    const ytq = useYouTubeQueue.getState();
    if (ytq.active) {
      const next = ytq.nextItem();
      if (next) {
        void usePlayer.getState().playVideo(next.id, {
          title: next.title,
          artist: next.artists[0]?.name ?? next.subtitle,
          artworkUrl: next.thumbnail,
          durationSec: next.durationSec ?? undefined,
        });
        return;
      }
    }
    usePlayer.getState().next();
  });
  win.document.getElementById('vp-play')?.addEventListener('click', () => usePlayer.getState().togglePlay());
  win.document.getElementById('vp-mute')?.addEventListener('click', () => {
    usePlayer.getState().toggleMute();
    syncUi();
  });
  win.document.getElementById('vp-back')?.addEventListener('click', () => {
    const cur = getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0;
    usePlayer.getState().seek(Math.max(0, cur - 10));
    syncUi();
  });
  win.document.getElementById('vp-fwd')?.addEventListener('click', () => {
    const cur = getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0;
    usePlayer.getState().seek(cur + 10);
    syncUi();
  });
  wave.addEventListener('click', (e) => {
    const rect = wave.getBoundingClientRect();
    const audio = getAudio();
    const dur = audio && Number.isFinite(audio.duration) ? audio.duration : (usePlayer.getState().nowPlaying?.durationSec ?? 0);
    if (dur <= 0 || rect.width <= 0) return;
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    usePlayer.getState().seek(frac * dur);
    syncUi();
  });

  syncUi();
  const unsub = usePlayer.subscribe(() => {
    if (!win.closed) syncUi();
  });
  const timer = window.setInterval(() => {
    if (!win.closed) syncUi();
  }, 250);

  win.addEventListener('pagehide', () => {
    activeVideoPip = null;
    if (hideTimer !== null) win.clearTimeout(hideTimer);
    window.clearInterval(timer);
    unsub();
    releaseSurface();
  });

  return true;
}
