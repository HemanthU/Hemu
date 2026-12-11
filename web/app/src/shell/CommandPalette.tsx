import { PlaySquare, Radio, Search, Settings, Sparkles, Terminal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { togglePictureInPicture } from '@/state/video';

const QUICK_ROUTES = [
  { label: 'Home', to: '/home', hint: 'Music feed' },
  { label: 'Search Music', to: '/search', hint: 'Songs, artists & albums' },
  { label: 'New', to: '/new', hint: 'Explore & new releases' },
  { label: 'Radio & Streams', to: '/radio', hint: 'Live radio & custom URLs' },
  { label: 'YouTube Feed & Shorts', to: '/youtube', hint: 'Videos & Shorts' },
  { label: 'Smart Lists', to: '/smart-playlists', hint: 'Auto playlists & snapshots' },
  { label: 'Offline Library', to: '/offline', hint: 'Downloaded tracks' },
  { label: 'Settings', to: '/settings', hint: 'Appearance, audio & extension' },
];

export function CommandPalette() {
  const open = useUi((s) => s.commandPaletteOpen);
  const setOpen = useUi((s) => s.setCommandPaletteOpen);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setQuery('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  if (!open) return null;

  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();
  const routes = QUICK_ROUTES.filter(
    (r) => !qLower || r.label.toLowerCase().includes(qLower) || r.hint.toLowerCase().includes(qLower),
  );

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  return (
    <div
      className="fixed inset-0 z-[calc(var(--z-contextual-menus)+2)] flex items-start justify-center bg-black/60 px-4 pt-24 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/15 bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search size={16} className="text-secondary" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === 'Enter' && trimmed) {
                e.preventDefault();
                go(`/search?q=${encodeURIComponent(trimmed)}`);
              } else if (e.key === 'Enter' && routes[0]) {
                e.preventDefault();
                go(routes[0].to);
              }
            }}
            placeholder="Jump to page, or type to search Music / YouTube..."
            className="w-full bg-transparent text-sm text-primary outline-none placeholder:text-secondary"
          />
          <button
            type="button"
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="rounded-xl p-1 text-secondary hover:bg-white/10 hover:text-primary"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex max-h-80 flex-col gap-1 overflow-y-auto p-2">
          {trimmed && (
            <>
              <button
                type="button"
                onClick={() => go(`/search?q=${encodeURIComponent(trimmed)}`)}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-primary hover:bg-white/10"
              >
                <span className="flex items-center gap-2">
                  <Search size={14} className="text-key" />
                  Search Music for “{trimmed}”
                </span>
                <span className="text-[11px] text-secondary">Enter</span>
              </button>
              <button
                type="button"
                onClick={() => go(`/search?q=${encodeURIComponent(trimmed)}&mode=yt`)}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-primary hover:bg-white/10"
              >
                <span className="flex items-center gap-2">
                  <PlaySquare size={14} className="text-key" />
                  Search YouTube Videos for “{trimmed}”
                </span>
                <span className="text-[11px] text-secondary">YouTube</span>
              </button>
            </>
          )}

          {routes.map((r) => (
            <button
              key={r.to}
              type="button"
              onClick={() => go(r.to)}
              className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs text-primary hover:bg-white/10"
            >
              <span className="font-medium">{r.label}</span>
              <span className="text-[11px] text-secondary">{r.hint}</span>
            </button>
          ))}

          {!trimmed && (
            <div className="mt-1 flex flex-wrap gap-1.5 border-t border-white/10 px-2 pt-2.5 pb-1">
              <button
                type="button"
                onClick={() => {
                  usePlayer.getState().togglePlay();
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-white/10"
              >
                <Radio size={12} /> Play / Pause (Space)
              </button>
              <button
                type="button"
                onClick={() => {
                  void togglePictureInPicture();
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-white/10"
              >
                <Sparkles size={12} /> Picture-in-Picture (P)
              </button>
              <button
                type="button"
                onClick={() => go('/settings')}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-white/10"
              >
                <Settings size={12} /> Settings
              </button>
              <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-secondary">
                <Terminal size={12} /> J/L ±10s · M Mute · F Fullscreen
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
