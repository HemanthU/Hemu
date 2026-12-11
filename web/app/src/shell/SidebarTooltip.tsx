import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface SidebarTooltipProps {
  label?: string;
  inline?: boolean;
  children: React.ReactNode;
}

/**
 * Custom glassmorphic tooltip for sidebar items and icon buttons, rendered via
 * a portal so it floats cleanly outside the scrollable sidebar without clipping.
 */
export function SidebarTooltip({ label, inline = false, children }: SidebarTooltipProps) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const show = () => {
    if (!label) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    }, 90);
  };

  const hide = () => {
    clearTimer();
    setPos(null);
  };

  useEffect(() => () => clearTimer(), []);

  if (!label) return <>{children}</>;

  return (
    <div
      ref={triggerRef}
      className={inline ? 'inline-flex' : 'block'}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: pos.top, left: pos.left }}
            className="pointer-events-none fixed z-[9999] -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/15 bg-[#1c1c1e]/95 px-2.5 py-1.5 text-[12px] font-medium leading-none tracking-tight text-white shadow-[0_8px_24px_rgba(0,0,0,0.48)] backdrop-blur-xl transition-opacity duration-100"
          >
            <span
              aria-hidden="true"
              className="absolute top-1/2 -left-1 size-2 -translate-y-1/2 rotate-45 border-b border-l border-white/15 bg-[#1c1c1e]/95"
            />
            <span className="relative">{label}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}
