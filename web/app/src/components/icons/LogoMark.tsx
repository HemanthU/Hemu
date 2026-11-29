import logoUrl from '@/assets/logo.png';

export function LogoMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <img
      src={logoUrl}
      alt="TuneIN"
      width={size}
      height={size}
      className={`rounded-[6px] object-contain flex-none ${className ?? ''}`}
    />
  );
}
