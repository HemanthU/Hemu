import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useToast } from '@/state/toast';

export function ToastHost() {
  const toasts = useToast((s) => s.toasts);
  if (!toasts.length) return null;

  return (
    <div
      className="pointer-events-none fixed right-0 bottom-[calc(var(--player-bottom-offset)+var(--player-pill-height)+14px)] left-(--web-navigation-width) z-[calc(var(--z-contextual-menus)+1)] flex flex-col items-center gap-2 px-4 max-sm:left-0 max-sm:bottom-24"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="flex items-center gap-2 rounded-full bg-thick-material/95 px-4 py-2 type-subhead text-primary shadow-[0_8px_28px_rgba(0,0,0,0.45)] ring-1 ring-white/15 [backdrop-filter:saturate(2)_blur(24px)]"
        >
          {t.kind === 'success' ? (
            <CheckCircle2 size={15} className="text-emerald-400" />
          ) : t.kind === 'error' ? (
            <AlertCircle size={15} className="text-red-400" />
          ) : (
            <Info size={15} className="text-key" />
          )}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
