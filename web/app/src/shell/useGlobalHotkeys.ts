import { useEffect } from 'react';
import { usePlayer } from '@/state/player';

/** Polls the local Windows launcher (`/_bridge/hotkeys`) for system-wide media hotkeys. */
export function useGlobalHotkeys() {
  useEffect(() => {
    const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isLocalHost) return;

    let active = true;
    let lastSeq: number | null = null;

    const poll = async () => {
      if (!active) return;
      try {
        const res = await fetch('/_bridge/hotkeys', { cache: 'no-store' });
        if (!res.ok) return;
        const ctype = res.headers.get('content-type') || '';
        if (!ctype.includes('application/json')) return;
        const data = (await res.json()) as { seq?: number; cmd?: string };
        const seq = typeof data.seq === 'number' ? data.seq : 0;
        if (lastSeq === null) {
          lastSeq = seq;
          return;
        }
        if (seq > lastSeq) {
          lastSeq = seq;
          const player = usePlayer.getState();
          if (data.cmd === 'toggle') player.togglePlay();
          else if (data.cmd === 'next') player.next();
          else if (data.cmd === 'prev') player.previous();
          else if (data.cmd && data.cmd.startsWith('seek:')) {
            const sec = Number(data.cmd.slice(5));
            if (Number.isFinite(sec)) player.seek(sec);
          }
        }
      } catch {
        // Ignore transient errors when launcher is restarting
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 300);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
}
