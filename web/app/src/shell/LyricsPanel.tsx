// Registers <am-lyrics>.
import '@uimaxbai/am-lyrics/am-lyrics.js';
import { Check, ChevronDown, Loader2, Minus, Settings2, Share2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useCanvas } from '@/data/spotify/canvas';
import { getBridge } from '@/extension/bridge';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { LyricClock } from '@/lyrics/clock';
import { onUngrantedChange, ungrantedOrigins } from '@/lyrics/http';
import type { SourceState } from '@/lyrics/repository';
import { enabledSources } from '@/lyrics/settings';
import { sourceById, type LyricsSourceId } from '@/lyrics/sources';
import { useLyrics, useLyricsUi } from '@/lyrics/useLyrics';
import { getAudio, getPlayhead, usePlayer } from '@/state/player';
import { showToast } from '@/state/toast';
import { LyricsSettings } from './LyricsSettings';

type AmLyricsElement = HTMLElement & {
  currentTime: number;
  ttml?: string;
  interpolate: boolean;
  autoScroll: boolean;
  highlightColor: string;
  fontFamily?: string;
  updateComplete?: Promise<unknown>;
};

/**
 * am-lyrics' own footer offers to fetch from its own providers; ours decide
 * (prompt §10.2). It stays in the layout, only unseen: am-lyrics measures its
 * scroll range to the footer, and `display: none` collapsed that range to zero,
 * so the lyrics never scrolled.
 */
const HIDE_FOOTER = '.lyrics-footer { visibility: hidden !important; pointer-events: none !important; }';

/** Strips macrons, underdots, and other combining diacritics so romanized lyrics read as clean ASCII English. */
function cleanRomanizedText(text: string): string {
  return text
    .replace(/[śṣŚṢ]/g, (ch) => (ch === 'Ś' || ch === 'Ṣ' ? 'Sh' : 'sh'))
    .replace(/[ñÑ]/g, (ch) => (ch === 'Ñ' ? 'N' : 'n'))
    .replace(/[łŁ]/g, (ch) => (ch === 'Ł' ? 'L' : 'l'))
    .replace(/[øØ]/g, (ch) => (ch === 'Ø' ? 'O' : 'o'))
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

let romanFetchPatched = false;
function installRomanizationFetchCleaner(): void {
  if (romanFetchPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  romanFetchPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const res = await origFetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes('translate.googleapis.com/translate_a/single') || !url.includes('dt=rm')) {
      return res;
    }
    try {
      const data = (await res.clone().json()) as unknown;
      if (Array.isArray(data) && Array.isArray(data[0])) {
        for (const row of data[0] as unknown[]) {
          if (Array.isArray(row) && typeof row[3] === 'string') {
            row[3] = cleanRomanizedText(row[3]);
          }
        }
        return new Response(JSON.stringify(data), {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
      }
    } catch {
      // Leave original response untouched if parsing fails
    }
    return res;
  };
}
installRomanizationFetchCleaner();

function scrubShadowRomanization(root: ShadowRoot): void {
  const nodes = root.querySelectorAll('.transliteration, .lyrics-romanization-container, [class*="roman"], [part*="roman"]');
  nodes.forEach((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      const original = current.nodeValue;
      if (original) {
        const cleaned = cleanRomanizedText(original);
        if (cleaned !== original) current.nodeValue = cleaned;
      }
      current = walker.nextNode();
    }
  });
}

/** The phone's lyric typeface (@font-face in styles/global.css), then the app's. */
const LYRIC_FONT = "'TuneIN SF Pro Display', 'DM Sans', system-ui, sans-serif";

let lyricFont: Promise<void> | null = null;
let lyricFontLoaded = false;

/**
 * Both weights, fetched once. am-lyrics measures its lines for the scroll and
 * the wipe, so it's only built once the face is in: built earlier, it laid
 * out in the fallback and then jumped when the font arrived. A slow network
 * gives up after 1.5 s and lets the fallback show.
 */
function loadLyricFont(): Promise<void> {
  lyricFont ??= Promise.race([
    Promise.all([document.fonts.load(`700 28px ${LYRIC_FONT}`), document.fonts.load(`400 28px ${LYRIC_FONT}`)]),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ])
    .catch(() => undefined)
    .then(() => {
      lyricFontLoaded = true;
    });
  return lyricFont;
}

function useLyricFont(): boolean {
  const [ready, setReady] = useState(lyricFontLoaded);
  useEffect(() => {
    if (!ready) void loadLyricFont().then(() => setReady(true));
  }, [ready]);
  return ready;
}

/**
 * am-lyrics fades the four lines either side of the current one (0.7, 0.58,
 * 0.46) and leaves every line past them at its base 0.8, so the fifth line on
 * came back brighter. Those stay at the farthest step. Gaps keep their own
 * opacity, and the library's !important rules (scrolling by hand, unsynced
 * lyrics) still win.
 */
const FAR_LINES =
  '.lyrics-line:not(.active):not(.pre-active):not(.lyrics-activest):not(.post-active-line):not(.next-active-line)' +
  ':not(.prev-2):not(.prev-3):not(.next-2):not(.next-3):not(.lyrics-gap) { opacity: 0.46; }';

/**
 * The full-screen player's sizing (report §7): its line size, set on the host
 * by breakpoint, replaces all three of am-lyrics' container tiers, and the
 * current line sits a third of the way down. Scoped to `data-full`, so the
 * side panel keeps the library's own sizes.
 */
const FULL_SIZE =
  ':host([data-full]) .lyrics-container { --lyplus-font-size-base: var(--bitchord-lyric-size, 34px);' +
  ' --am-lyrics-line-height: 1.2; --am-lyrics-line-spacing: calc(var(--bitchord-lyric-size, 34px) * 0.7);' +
  ' --lyrics-scroll-padding-top: 30%; --am-lyrics-inline-padding: 0px; }';

/**
 * am-lyrics, exactly as it is, fed our TTML and a steered clock (prompt §10.2).
 * The clock reads the media time each frame, stamps the reading with when it
 * was taken, and is told about every seek and track change: the "lyric clock
 * dates readings by sample time" lesson. No React state per frame: the time is
 * written straight onto the element.
 */
function LyricsView({ ttml, full, offsetMs = 0, active = true }: { ttml: string; full: boolean; offsetMs?: number; active?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const element = useRef<AmLyricsElement | null>(null);
  const deck = usePlayer((s) => s.deck);
  const mixing = usePlayer((s) => s.mixing);
  const videoId = usePlayer((s) => s.nowPlaying?.videoId);
  const offsetRef = useRef(offsetMs);
  offsetRef.current = offsetMs;

  // Created by hand, with its TTML set before it's attached: am-lyrics starts
  // loading the moment it connects, and through React the properties arrive
  // a beat later, so its first load went to its own providers with no title
  // and finished after ours, wiping it.
  useEffect(() => {
    const el = document.createElement('am-lyrics') as AmLyricsElement;
    el.ttml = ttml;
    el.interpolate = true;
    el.autoScroll = true;
    el.highlightColor = '#ffffff';
    el.fontFamily = LYRIC_FONT;
    el.className = 'block min-h-0 flex-1 overflow-hidden [--am-lyrics-highlight-color:#fff]';
    el.toggleAttribute('data-full', full);
    const onLineClick = (event: Event) => {
      const timestamp = (event as CustomEvent<{ timestamp: number }>).detail?.timestamp;
      if (typeof timestamp !== 'number') return;
      usePlayer.getState().seek(timestamp / 1000);
      // Ensure auto-scroll re-engages immediately even if the user scrolled romanized/translated lyrics beforehand.
      el.autoScroll = true;
      const am = el as AmLyricsElement & {
        isUserScrolling?: boolean;
        setUserScrolling?: (v: boolean) => void;
        scrollToActiveLine?: () => void;
      };
      am.isUserScrolling = false;
      am.setUserScrolling?.(false);
      el.currentTime = Math.max(0, timestamp + offsetRef.current);
      void Promise.resolve(el.updateComplete).then(() => {
        if (element.current !== el) return;
        am.isUserScrolling = false;
        am.scrollToActiveLine?.();
      });
    };
    el.addEventListener('line-click', onLineClick);
    host.current?.append(el);
    element.current = el;
    const unmounted = new AbortController();
    void Promise.resolve(el.updateComplete).then(() => {
      const root = el.shadowRoot;
      if (!root) return;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(HIDE_FOOTER + FAR_LINES + FULL_SIZE);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      scrubShadowRomanization(root);
      const romanObserver = new MutationObserver(() => scrubShadowRomanization(root));
      romanObserver.observe(root, { childList: true, subtree: true, characterData: true });
      unmounted.signal.addEventListener('abort', () => romanObserver.disconnect(), { once: true });
      // The full-screen column fades its top edge, but am-lyrics' toolbar
      // (romanize, translate, download) sits at the top of the same scroller
      // until the lines push it away. The fade grows with the scroll instead,
      // so the toolbar is never under it.
      const scroller = root.querySelector('.lyrics-container');
      const target = host.current;
      if (!full || !scroller || !target) return;
      const fade = () => target.style.setProperty('--lyrics-top-fade', `${Math.min(scroller.scrollTop, 80)}px`);
      fade();
      scroller.addEventListener('scroll', fade, { passive: true, signal: unmounted.signal });
    });
    return () => {
      unmounted.abort();
      el.removeEventListener('line-click', onLineClick);
      el.remove();
      element.current = null;
    };
    // Mounted once; a new provider's TTML is handed over below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    if (el.ttml !== ttml) el.ttml = ttml;
    void Promise.resolve(el.updateComplete).then(() => {
      const audio = getAudio();
      if (audio && element.current === el) {
        el.currentTime = Math.max(0, audio.currentTime * 1000 + offsetRef.current);
      }
    });
  }, [ttml]);

  useEffect(() => {
    const audio = getAudio();
    const el = element.current;
    if (!audio || !el || !active) return;
    if (mixing) {
      // A loop mix plays the song from a deck while its element sits paused:
      // follow the mix's playhead, which loops and moves at the ramped tempo.
      // A loop's wrap (or the handover) is a jump on purpose, not drift to steer out.
      const start = getPlayhead()?.sec ?? audio.currentTime;
      const clock = new LyricClock(start * 1000);
      let discontinuity = 0;
      let last = start;
      let frame = 0;
      const tick = () => {
        const now = performance.now();
        const sec = getPlayhead()?.sec ?? last;
        if (sec < last - 0.15 || sec > last + 1) discontinuity++;
        last = sec;
        el.currentTime = Math.max(0, clock.frame(now, Math.trunc(sec * 1000), now, discontinuity) + offsetRef.current);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    }
    const clock = new LyricClock(audio.currentTime * 1000);
    let discontinuity = 0;
    let frame = 0;
    let buffering = false;
    const hold = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      const ms = audio.currentTime * 1000;
      clock.hold(ms, performance.now());
      el.currentTime = Math.max(0, ms + offsetRef.current);
    };
    const tick = () => {
      if (audio.paused || buffering) {
        hold();
        return;
      }
      const now = performance.now();
      // The reading and its stamp are taken together.
      el.currentTime = Math.max(0, clock.frame(now, Math.trunc(audio.currentTime * 1000), now, discontinuity) + offsetRef.current);
      frame = requestAnimationFrame(tick);
    };
    const resume = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (audio.paused) {
        hold();
        return;
      }
      buffering = false;
      const ms = audio.currentTime * 1000;
      clock.hold(ms, performance.now());
      el.currentTime = Math.max(0, ms + offsetRef.current);
      frame = requestAnimationFrame(tick);
    };
    const onWaiting = () => {
      buffering = true;
      hold();
    };
    const onPlaying = () => {
      buffering = false;
      resume();
    };
    const onSeeking = () => {
      discontinuity++;
      const ms = audio.currentTime * 1000;
      clock.hold(ms, performance.now());
      el.currentTime = Math.max(0, ms + offsetRef.current);
      if (audio.paused) hold();
    };
    audio.addEventListener('seeking', onSeeking);
    audio.addEventListener('seeked', onSeeking);
    audio.addEventListener('pause', hold);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onWaiting);
    audio.addEventListener('play', resume);
    audio.addEventListener('playing', onPlaying);
    if (audio.paused) hold();
    else resume();
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener('seeking', onSeeking);
      audio.removeEventListener('seeked', onSeeking);
      audio.removeEventListener('pause', hold);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onWaiting);
      audio.removeEventListener('play', resume);
      audio.removeEventListener('playing', onPlaying);
    };
  }, [deck, videoId, ttml, mixing, offsetMs, active]);

  // am-lyrics renders and scrolls itself; it only needs the space. Full screen fades it out at the top and bottom.
  return (
    <div
      ref={host}
      className={
        full
          ? 'flex min-h-0 flex-1 [mask-image:linear-gradient(180deg,transparent,#000_var(--lyrics-top-fade,0px),#000_50%,transparent)]'
          : 'flex min-h-0 flex-1'
      }
    />
  );
}

function useUngranted(): string[] {
  return useSyncExternalStore(onUngrantedChange, () => [...ungrantedOrigins].join(','), () => '')
    .split(',')
    .filter(Boolean);
}

const NO_STATES: Partial<Record<LyricsSourceId, SourceState>> = {};

const LYRIC_SCALE_KEY = 'hemu:lyric-scale';

function readLyricScale(): number {
  try {
    const v = Number(localStorage.getItem(LYRIC_SCALE_KEY));
    return Number.isFinite(v) && v >= 0.7 && v <= 1.5 ? v : 1;
  } catch {
    return 1;
  }
}

function parseTtmlLines(ttml: string): { beginMs: number; text: string }[] {
  try {
    const doc = new DOMParser().parseFromString(ttml, 'application/xml');
    const ps = [...doc.querySelectorAll('p')];
    const toMs = (t: string | null) => {
      if (!t) return 0;
      const parts = t.split(':').map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return 0;
      return parts.reduce((acc, n) => acc * 60 + n, 0) * 1000;
    };
    return ps
      .map((p) => ({
        beginMs: toMs(p.getAttribute('begin')),
        text: (p.textContent ?? '').replace(/\s+/g, ' ').trim(),
      }))
      .filter((l) => l.text.length > 0);
  } catch {
    return [];
  }
}

async function exportLyricCard(ttml: string) {
  const np = usePlayer.getState().nowPlaying;
  if (!np) return;
  const lines = parseTtmlLines(ttml);
  if (lines.length === 0) {
    showToast('No lyrics lines to share', 'info');
    return;
  }
  const curMs = (getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0) * 1000;
  let activeIdx = lines.findIndex((l, i) => {
    const next = lines[i + 1];
    return curMs >= l.beginMs && (!next || curMs < next.beginMs);
  });
  if (activeIdx < 0) activeIdx = 0;
  const snippet = lines.slice(activeIdx, activeIdx + 4).map((l) => l.text);

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#1f1c2c');
  grad.addColorStop(0.5, '#2b1b3d');
  grad.addColorStop(1, '#101018');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.roundRect(72, 110, W - 144, H - 220, 44);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (np.artworkUrl) {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej();
        img.src = np.artworkUrl!;
      });
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(128, 170, 140, 140, 22);
      ctx.clip();
      ctx.drawImage(img, 128, 170, 140, 140);
      ctx.restore();
    } catch {
      // Proceed without artwork if CORS blocks canvas read
    }
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 40px system-ui, sans-serif';
  ctx.fillText(np.title.slice(0, 32), 296, 228);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.font = '500 30px system-ui, sans-serif';
  ctx.fillText(np.artist.slice(0, 38), 296, 276);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 50px system-ui, sans-serif';
  let y = 450;
  for (const line of snippet) {
    const words = line.split(' ');
    let row = '';
    for (const w of words) {
      const test = row ? `${row} ${w}` : w;
      if (ctx.measureText(test).width > W - 260) {
        ctx.fillText(row, 128, y);
        y += 66;
        row = w;
      } else {
        row = test;
      }
    }
    if (row) {
      ctx.fillText(row, 128, y);
      y += 88;
    }
    if (y > H - 220) break;
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '600 24px system-ui, sans-serif';
  const brand = document.title.includes('TuneIN') ? 'TuneIN' : 'Hemu';
  ctx.fillText(brand, 128, H - 155);

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `${np.title.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 30)}-lyrics.png`;
  a.click();
  showToast('Lyric card saved', 'success');
}

/** The provider picker: which provider these lyrics are from, and the others' answers for this track. */
function ProviderPicker({
  current,
  full,
  offsetMs,
  onOffsetChange,
  fontScale,
  onFontScaleChange,
  onShare,
}: {
  current: LyricsSourceId | null;
  full: boolean;
  offsetMs: number;
  onOffsetChange: (next: number) => void;
  fontScale: number;
  onFontScaleChange: (next: number) => void;
  onShare?: () => void;
}) {
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? '');
  const states = useLyricsUi((s) => s.states[videoId]) ?? NO_STATES;
  const picked = useLyricsUi((s) => s.picked[videoId]);
  const pick = useLyricsUi((s) => s.pick);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [settings, setSettings] = useState(false);
  const close = useCallback(() => setAnchor(null), []);
  const label = current ? sourceById(current)?.label : 'Lyrics';

  return (
    // In full screen the picker sits quietly above the lines, shown on hover.
    <div
      className={
        full
          ? 'flex items-center justify-between pb-1 opacity-0 transition-opacity duration-200 group-hover/panel:opacity-100 focus-within:opacity-100'
          : 'flex items-center justify-between px-4 pt-4 pb-1'
      }
    >
      <button
        className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 type-callout-emphasized text-secondary hover:bg-quinary"
        aria-haspopup="menu"
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <span>{label}</span>
        <ChevronDown size={14} />
      </button>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] text-secondary hover:bg-quinary"
          title="Smaller lyrics"
          onClick={() => onFontScaleChange(Math.max(0.7, Math.round((fontScale - 0.1) * 10) / 10))}
        >
          A-
        </button>
        <button
          type="button"
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] text-secondary hover:bg-quinary"
          title="Larger lyrics"
          onClick={() => onFontScaleChange(Math.min(1.5, Math.round((fontScale + 0.1) * 10) / 10))}
        >
          A+
        </button>
        <button
          type="button"
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] text-secondary hover:bg-quinary"
          title="Delay lyrics (-0.5s)"
          onClick={() => onOffsetChange(offsetMs - 500)}
        >
          -0.5s
        </button>
        {offsetMs !== 0 && (
          <button
            type="button"
            className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium text-key hover:bg-quinary"
            title="Reset lyrics sync offset"
            onClick={() => onOffsetChange(0)}
          >
            {offsetMs > 0 ? `+${(offsetMs / 1000).toFixed(1)}s` : `${(offsetMs / 1000).toFixed(1)}s`}
          </button>
        )}
        <button
          type="button"
          className="rounded-[6px] px-1.5 py-0.5 text-[11px] text-secondary hover:bg-quinary"
          title="Advance lyrics (+0.5s)"
          onClick={() => onOffsetChange(offsetMs + 500)}
        >
          +0.5s
        </button>
        {onShare && (
          <button
            type="button"
            className="grid size-7 place-items-center rounded-[8px] text-secondary hover:bg-quinary"
            aria-label="Share lyric card"
            title="Export lyric card image"
            onClick={onShare}
          >
            <Share2 size={14} />
          </button>
        )}
        <button
          className="grid size-7 place-items-center rounded-[8px] text-secondary hover:bg-quinary"
          aria-label="Lyric settings"
          onClick={() => setSettings(true)}
        >
          <Settings2 size={16} />
        </button>
      </div>
      {anchor && (
        <Menu anchor={anchor} placement="below-end" onClose={close} label="Lyrics provider">
          <MenuItem checked={!picked} onSelect={() => (close(), pick(videoId, null))}>
            Best available
          </MenuItem>
          <MenuSeparator />
          <MenuHeader>Providers</MenuHeader>
          {enabledSources().map((id) => {
            const state = states[id];
            return (
              <MenuItem
                key={id}
                checked={picked === id}
                trailing={
                  state === 'pending' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : state === 'found' ? (
                    <Check size={13} />
                  ) : state === 'missing' ? (
                    <Minus size={13} />
                  ) : undefined
                }
                onSelect={() => (close(), pick(videoId, id))}
              >
                {sourceById(id)?.label}
              </MenuItem>
            );
          })}
          <MenuSeparator />
          <MenuItem onSelect={() => (close(), setSettings(true))}>Lyric Settings…</MenuItem>
        </Menu>
      )}
      {settings && <LyricsSettings onClose={() => setSettings(false)} />}
    </div>
  );
}

function PermissionNotice({ origins }: { origins: string[] }) {
  const names = origins.map((o) => new URL(o).host.replace(/^www\./, ''));
  return (
    <div className="mx-4 my-1.5 flex items-center gap-2.5 rounded-[10px] bg-quinary px-2.5 py-2 type-callout text-secondary">
      <span>
        {names.slice(0, 2).join(', ')}
        {names.length > 2 ? ` and ${names.length - 2} more` : ''} need the extension’s permission.
      </span>
      <button
        className="flex-none type-callout-emphasized text-key"
        // The notice stays until the extension confirms the grant (checked when this tab comes back).
        onClick={() => void getBridge()?.call('lyrics.requestPermissions', { origins })}
      >
        Allow
      </button>
    </div>
  );
}

/**
 * The track's Spotify Canvas behind the lyrics, dimmed so they stay legible.
 * Muted and looping, it fades in once it can play and pauses with the music.
 *
 * The blur runs on a quarter-size video that is then scaled up 4×: a 3px blur
 * there reads as about 12px on screen for a sixteenth of the pixels, which is
 * what keeps a blurred, playing video cheap. The 5% overscan on each side
 * keeps the soft edges out of view.
 */
function CanvasBackdrop({ url }: { url: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  useEffect(() => setReady(false), [url]);
  useEffect(() => {
    const el = video.current;
    if (!el || !ready) return;
    if (playing) void el.play().catch(() => undefined);
    else el.pause();
  }, [playing, ready]);
  return (
    <video
      ref={video}
      key={url}
      className="absolute top-[-5%] left-[-5%] -z-1 size-[27.5%] origin-[0_0] scale-400 object-cover opacity-0 blur-[3px] transition-opacity duration-600 [mask-image:linear-gradient(to_bottom,rgb(0_0_0/1),rgb(0_0_0/0.85))] data-ready:opacity-85"
      data-ready={ready || undefined}
      src={url}
      muted
      loop
      playsInline
      preload="auto"
      aria-hidden="true"
      onCanPlay={() => setReady(true)}
      onError={() => setReady(false)}
    />
  );
}

const panel = 'group/panel relative isolate flex min-h-0 flex-1 flex-col overflow-hidden';
// The full-screen player's column (report §7): lines 26px, then 30px from 980px, 36px from 1320px and 42px from 1680px.
const fullSizes =
  '[--bitchord-lyric-size:26px] min-[980px]:[--bitchord-lyric-size:30px] min-[1320px]:[--bitchord-lyric-size:36px] min-[1680px]:[--bitchord-lyric-size:42px]';

/**
 * The lyrics, with their provider picker and empty states: the side panel
 * (report §7), and the right-hand column of the full-screen player, where the
 * lines are larger and the player's mesh stands in for the Canvas.
 */
export function LyricsPanel({ variant = 'panel', active = true }: { variant?: 'panel' | 'full'; active?: boolean }) {
  const lyrics = useLyrics();
  const hasTrack = usePlayer((s) => s.nowPlaying !== null);
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? '');
  // A provider picked by hand that came back with nothing is named in the
  // empty state: the lyrics didn't go missing, this one provider hasn't got them.
  const picked = useLyricsUi((s) => s.picked[videoId]);
  const ungranted = useUngranted();
  const canvas = useCanvas();
  const fontReady = useLyricFont();
  const [offsetMs, setOffsetMs] = useState(0);
  const [fontScale, setFontScale] = useState(readLyricScale);
  const updateFontScale = (next: number) => {
    setFontScale(next);
    try {
      localStorage.setItem(LYRIC_SCALE_KEY, String(next));
    } catch {}
  };
  useEffect(() => {
    setOffsetMs(0);
  }, [videoId]);
  const result = lyrics.data;
  const full = variant === 'full';
  const empty = full
    ? 'flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center type-title-3 text-secondary'
    : 'flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-20 text-center type-[400_12px/16px] text-secondary';
  const emptyTitle = full ? 'type-title-1-emphasized text-primary' : 'type-[600_12px/16px]';

  return (
    <div
      className={full ? `${panel} ${fullSizes}` : panel}
      style={fontScale !== 1 ? { ['--bitchord-lyric-size' as any]: `${Math.round(34 * fontScale)}px`, fontSize: `${Math.round(100 * fontScale)}%` } : undefined}
    >
      {canvas && variant === 'panel' && <CanvasBackdrop url={canvas} />}
      <ProviderPicker
        current={result?.source ?? null}
        full={full}
        offsetMs={offsetMs}
        onOffsetChange={setOffsetMs}
        fontScale={fontScale}
        onFontScaleChange={updateFontScale}
        onShare={result?.ttml ? () => void exportLyricCard(result.ttml) : undefined}
      />
      {/* Only worth raising when nothing was found: then the hosts behind the extension might have it. */}
      {ungranted.length > 0 && !result && !lyrics.isFetching && <PermissionNotice origins={ungranted} />}
      {!hasTrack ? (
        <div className={empty}>
          <p className={emptyTitle}>No lyrics available</p>
          <p>Play a song to see its lyrics here.</p>
        </div>
      ) : (lyrics.isPending && lyrics.fetchStatus !== 'idle') || (result && !fontReady) ? (
        <div className={empty}>
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : result ? (
        <LyricsView ttml={result.ttml} full={full} offsetMs={offsetMs} active={active} />
      ) : picked ? (
        <div className={empty}>
          <p className={emptyTitle}>Not on {sourceById(picked)?.label ?? 'this provider'}</p>
          <p>This provider hasn’t got this song. Pick another, or Best available, in the list above.</p>
        </div>
      ) : (
        <div className={empty}>
          <p className={emptyTitle}>No lyrics available</p>
          <p>None of the lyric providers has this song. Try another in the list above.</p>
        </div>
      )}
    </div>
  );
}
