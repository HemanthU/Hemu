import { Keyboard, X } from 'lucide-react';
import { useEffect } from 'react';
import { useUi } from '@/state/ui';

interface ShortcutGroup {
  title: string;
  items: { keys: string[]; label: string }[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Playback',
    items: [
      { keys: ['Space'], label: 'Play / Pause' },
      { keys: ['J', 'L'], label: 'Seek -10s / +10s' },
      { keys: ['Ctrl', '← / →'], label: 'Previous / Next track' },
      { keys: ['Alt', ', / .'], label: 'Previous / Next track (alt)' },
      { keys: ['Ctrl', '↑ / ↓'], label: 'Volume Up / Down' },
      { keys: ['M'], label: 'Mute / Unmute' },
      { keys: ['[', ']'], label: 'Speed -0.25x / +0.25x' },
      { keys: ['\\'], label: 'Reset speed to 1.0x' },
    ],
  },
  {
    title: 'Navigation & View',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Command Palette' },
      { keys: ['/'], label: 'Focus Search' },
      { keys: ['F'], label: 'Browser Fullscreen' },
      { keys: ['Shift', 'F'], label: 'Full-Screen Player' },
      { keys: ['T'], label: 'Theater mode (Video)' },
      { keys: ['P'], label: 'Picture-in-Picture video' },
      { keys: ['?'], label: 'Show Keyboard Shortcuts' },
      { keys: ['Esc'], label: 'Close Player / Panel / Modal' },
    ],
  },
];

export function ShortcutsModal() {
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      className="fixed inset-0 z-[9998] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#1c1c1e]/95 p-5 text-primary shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Keyboard size={18} className="text-key" />
            <h2 className="text-base font-semibold tracking-tight">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close shortcuts"
            className="grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-white/10 hover:text-primary"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-4 max-h-[70vh] overflow-y-auto pr-1">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-secondary">
                {group.title}
              </h3>
              <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-white/[0.03]">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
                  >
                    <span className="text-primary">{item.label}</span>
                    <span className="flex flex-none items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
