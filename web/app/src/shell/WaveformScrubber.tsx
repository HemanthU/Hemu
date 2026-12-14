import { useEffect, useRef, useState, useCallback } from 'react';
import { getAudio, getAudioSpectrum, getMixBeat, getPlayhead, usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { clock, stepPulse } from './useScrubber';

/**
 * Deterministic hash based on track videoId or title,
 * matching ThinSlider.kt's trackSeed algorithm.
 */
function trackSeedOf(id: string | null | undefined): number {
  if (!id) return 1042;
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return hash === 0 ? 1042 : Math.abs(hash);
}

/**
 * Namida / SoundCloud vertical audio waveform spectrum bars scrubber,
 * matching ThinSlider.kt from the TuneIN mobile app.
 */
export interface VideoChapter {
  sec: number;
  label: string;
}

export function WaveformScrubber({
  className = '',
  compact = false,
  liveSync = true,
  active = true,
  chapters,
}: {
  className?: string;
  compact?: boolean;
  liveSync?: boolean;
  active?: boolean;
  chapters?: VideoChapter[];
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoverTipRef = useRef<HTMLSpanElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const remainingRef = useRef<HTMLSpanElement | null>(null);
  const mixLabelRef = useRef<HTMLSpanElement | null>(null);

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const status = usePlayer((s) => s.status);
  const deck = usePlayer((s) => s.deck);
  const mixing = usePlayer((s) => s.mixing);
  const seek = usePlayer((s) => s.seek);

  const [dragging, setDragging] = useState<number | null>(null);
  const hoverFractionRef = useRef<number | null>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const pulseRef = useRef({ cover: 0, depth: 0, phase: 0, locked: false, last: performance.now() });

  const seed = trackSeedOf(nowPlaying?.videoId ?? nowPlaying?.title);

  // Compute progress fraction from pointer event
  const fractionFromEvent = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  }, []);

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!getAudio()) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(fractionFromEvent(e));
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const frac = fractionFromEvent(e);
      hoverFractionRef.current = frac;
      const tip = hoverTipRef.current;
      const audio = getAudio();
      const dur = audio?.duration ?? 0;
      if (tip && Number.isFinite(dur) && dur > 0) {
        const sec = frac * dur;
        let chapterLabel = '';
        if (chapters && chapters.length > 0) {
          for (let i = chapters.length - 1; i >= 0; i--) {
            if (chapters[i]!.sec <= sec) {
              chapterLabel = chapters[i]!.label;
              break;
            }
          }
        }
        tip.textContent = chapterLabel ? `${clock(sec)} · ${chapterLabel}` : clock(sec);
        tip.style.left = `${Math.min(92, Math.max(8, frac * 100)).toFixed(2)}%`;
        tip.style.opacity = '1';
      }
      drawRef.current?.();
      if (dragging !== null) setDragging(frac);
    },
    onPointerLeave: () => {
      hoverFractionRef.current = null;
      if (hoverTipRef.current) hoverTipRef.current.style.opacity = '0';
      drawRef.current?.();
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (dragging === null) return;
      const audio = getAudio();
      const frac = fractionFromEvent(e);
      if (audio && Number.isFinite(audio.duration)) {
        seek(frac * audio.duration);
      }
      setDragging(null);
    },
    onPointerCancel: () => {
      setDragging(null);
      hoverFractionRef.current = null;
      drawRef.current?.();
    },
  };

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let frame = 0;
    const dpr = window.devicePixelRatio || 1;
    let cachedWidth = 0;
    let cachedHeight = 42;
    let lastElapsed = '';
    let lastRemaining = '';

    const resize = () => {
      const rect = container.getBoundingClientRect();
      cachedWidth = rect.width;
      cachedHeight = rect.height || 42;
      const w = Math.floor(cachedWidth);
      const h = Math.floor(cachedHeight);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
    };
    resize();
    const ro = new ResizeObserver(() => {
      resize();
      draw();
    });
    ro.observe(container);

    const draw = () => {
      const audio = getAudio();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const width = cachedWidth;
      const height = cachedHeight;
      if (width <= 0) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const duration = audio?.duration ?? 0;
      const head = getPlayhead();
      const paused = head?.paused ?? audio?.paused ?? true;
      const time =
        dragging !== null && Number.isFinite(duration)
          ? dragging * duration
          : (head?.sec ?? audio?.currentTime ?? 0);

      const baseProgress = Math.min(1, Math.max(0, duration > 0 ? time / duration : 0));
      const beat = dragging === null ? getMixBeat() : null;
      const mix = stepPulse(pulseRef.current, performance.now(), beat, paused);
      const currentProgress = baseProgress + (1 - baseProgress) * mix.cover;

      // Update text timestamps only when the displayed second changes
      const nextElapsed = clock(time);
      if (elapsedRef.current && nextElapsed !== lastElapsed) {
        lastElapsed = nextElapsed;
        elapsedRef.current.textContent = nextElapsed;
      }
      const nextRemaining = `-${clock(Math.max(0, (duration || 0) - time))}`;
      if (remainingRef.current && nextRemaining !== lastRemaining) {
        lastRemaining = nextRemaining;
        remainingRef.current.textContent = nextRemaining;
      }
      if (mixLabelRef.current) {
        mixLabelRef.current.style.opacity = mix.active ? String(mix.cover * (0.35 + 0.65 * mix.alpha)) : '0';
      }

      // Discrete spectrum bars matching ThinSlider.kt
      const barWidth = 3;
      const barGap = compact ? 4 : 2;
      const stride = barWidth + barGap;
      const count = Math.max(1, Math.floor(width / stride));
      const startX = (width - (count * stride - barGap)) / 2;
      const maxWaveHeight = compact ? Math.max(6, height) : Math.max(28, height - 6);
      const minWaveHeight = compact ? 2 : 6;
      const s = seed;

      const filledX = currentProgress * width;
      const hoverX = hoverFractionRef.current !== null ? hoverFractionRef.current * width : -1;
      const reactive = liveSync && useUi.getState().reactiveWaveform && !paused;
      const spectrum = reactive ? getAudioSpectrum(Math.min(48, count)) : null;

      for (let i = 0; i < count; i++) {
        const bx = startX + i * stride + barWidth / 2;

        // LCG hash for discrete bar amplitude
        const hVal = ((i * 2654435761) ^ (s * 3432918353)) | 0;
        const pseudoRand = (hVal & 0xffff) / 65535;
        let amp = 0.28 + 0.3 * pseudoRand;

        if (i % 6 === 0 || i % 8 === 2) {
          amp = Math.min(1.0, amp + 0.36 + 0.12 * (((hVal >>> 16) & 0xff) / 255));
        } else if (i % 7 === 3) {
          amp = Math.max(0.18, amp - 0.18);
        }

        if (spectrum && spectrum.length > 0) {
          const specIdx = Math.floor((i / count) * spectrum.length);
          const live = spectrum[specIdx] ?? 0;
          const energy = Math.pow(live, 1.6);
          amp = Math.min(1.0, Math.max(0.14, amp * (0.55 + 0.55 * energy)));
        }

        const c1 = Math.floor(count * 0.35);
        const c2 = Math.floor(count * 0.7);
        if (i >= c1 - 8 && i <= c1 + 10) {
          amp = Math.min(1.0, amp * 1.3);
        } else if (i >= c2 - 8 && i <= c2 + 12) {
          amp = Math.min(1.0, amp * 1.35);
        }

        const rawAmp = Math.max(0.18, Math.min(1.0, amp));
        const isDraggingThis = dragging !== null;
        const dragBoost = isDraggingThis ? 1.08 : 1.0;
        const barH = Math.min(height, minWaveHeight + (maxWaveHeight - minWaveHeight) * rawAmp * dragBoost);
        const barY = (height - barH) / 2;

        const isPlayed = bx <= filledX;
        const isHovered = !isPlayed && hoverX >= 0 && bx <= hoverX;

        if (isPlayed) {
          const alpha = mix.active ? 0.85 * mix.alpha : 0.95;
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        } else if (isHovered) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        }

        // Draw rounded discrete bar
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(startX + i * stride, barY, barWidth, barH, 2);
          ctx.fill();
        } else {
          ctx.fillRect(startX + i * stride, barY, barWidth, barH);
        }
      }

      if (chapters && chapters.length > 0 && duration > 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        for (const ch of chapters) {
          if (ch.sec <= 0 || ch.sec >= duration) continue;
          const cx = (ch.sec / duration) * width;
          ctx.fillRect(cx - 1, 0, 2, height);
        }
      }

      ctx.restore();

      if ((liveSync && !paused) || dragging !== null || mix.active || beat) {
        frame = requestAnimationFrame(draw);
      }
    };

    drawRef.current = draw;
    draw();

    const audio = getAudio();
    const onRedraw = () => draw();
    audio?.addEventListener('seeked', onRedraw);
    audio?.addEventListener('timeupdate', onRedraw);
    audio?.addEventListener('play', onRedraw);
    audio?.addEventListener('pause', onRedraw);

    return () => {
      drawRef.current = null;
      cancelAnimationFrame(frame);
      ro.disconnect();
      audio?.removeEventListener('seeked', onRedraw);
      audio?.removeEventListener('timeupdate', onRedraw);
      audio?.removeEventListener('play', onRedraw);
      audio?.removeEventListener('pause', onRedraw);
    };
  }, [active, status, deck, dragging, mixing, seed, compact, liveSync, chapters]);

  return (
    <div className={`${compact ? '' : 'mt-3.5 '}select-none ${className}`}>
      <div
        ref={containerRef}
        className={`relative ${compact ? 'h-2' : 'h-11'} w-full cursor-pointer touch-none flex items-center justify-center group`}
        {...handlers}
      >
        <span
          ref={hoverTipRef}
          className="pointer-events-none absolute -top-6 z-20 max-w-[220px] -translate-x-1/2 truncate rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white opacity-0 shadow-md transition-opacity duration-100"
          aria-hidden="true"
        />
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          style={{ width: '100%', height: '100%' }}
        />
      </div>
      {!compact && (
        <div className="relative mt-1 flex justify-between type-[500_11px/14px] tabular-nums text-tertiary">
          <span ref={elapsedRef}>0:00</span>
          <span
            ref={mixLabelRef}
            className="pointer-events-none absolute inset-x-0 text-center text-secondary opacity-0 transition-opacity"
            aria-hidden="true"
          >
            Mixing
          </span>
          <span ref={remainingRef}>-0:00</span>
        </div>
      )}
    </div>
  );
}
