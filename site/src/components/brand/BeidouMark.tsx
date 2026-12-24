import { cn } from '@/lib/utils';
import { BEIDOU_COLORS } from '@/styles/beidouColors';

interface BeidouMarkProps {
  className?: string;
}

export default function BeidouMark({ className }: BeidouMarkProps) {
  return (
    <svg
      viewBox="0 0 28 28"
      aria-hidden="true"
      fill="none"
      className={cn('size-7', className)}
    >
      <path
        d="M4 17.5 L8 22 L14 23 L17 18 L4 17.5"
        stroke="var(--bd-veil-16)"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 18 L20.5 13 L23.5 8 L25.5 4.5"
        stroke="var(--bd-veil-16)"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="4" cy="17.5" r="1.7" fill={BEIDOU_COLORS.accent} />
      <circle cx="8" cy="22" r="1.2" fill="var(--bd-fg-muted)" />
      <circle cx="14" cy="23" r="1.2" fill="var(--bd-fg-muted)" />
      <circle cx="17" cy="18" r="1.2" fill="var(--bd-fg-muted)" />
      <circle cx="20.5" cy="13" r="1.2" fill="var(--bd-fg-muted)" />
      <circle cx="23.5" cy="8" r="1.2" fill="var(--bd-fg-muted)" />
      <circle cx="25.5" cy="4.5" r="1.9" fill={BEIDOU_COLORS.accent} />
    </svg>
  );
}
