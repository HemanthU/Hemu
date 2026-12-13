import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useToast } from '@/state/toast';

export function ToastHost() {
  const toasts = useToast((s) => s.toasts);
  if (!toasts.length) return null;

  return (
    <div
      className="pointer-events-none fixed top-4 left-1/2 z-[calc(var(--z-contextual-menus)+2)] flex -translate-x-1/2 flex-col items-center gap-2 px-4"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="flex items-center gap-2.5 rounded-2xl border border-white/20 bg-black/55 px-4 py-2.5 type-subhead text-white shadow-[0_12px_36px_rgba(0,0,0,0.45)] [backdrop-filter:saturate(1.9)_blur(24px)]"
        >
          {t.kind === 'success' ? (
            <CheckCircle2 size={15} className="flex-none text-emerald-400" />
          ) : t.kind === 'error' ? (
            <AlertCircle size={15} className="flex-none text-red-400" />
          ) : (
            <Info size={15} className="flex-none text-key" />
          )}
          <span className="whitespace-nowrap">{t.message}</span>
        </div>
      ))}
    </div>
  );
}
