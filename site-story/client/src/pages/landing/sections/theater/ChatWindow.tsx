import React, { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type FrameTone = 'light' | 'deep';
type ChipTone = 'sea' | 'lemon' | 'deep';
type BubbleMotion = 'in' | 'gray' | 'relight';

interface ChatFrameProps {
  title: string;
  subtitle?: string;
  tone?: FrameTone;
  children: ReactNode;
  className?: string;
}

export const ChatFrame: React.FC<ChatFrameProps> = ({
  title,
  subtitle,
  tone = 'light',
  children,
  className,
}) => {
  const deep: boolean = tone === 'deep';
  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden rounded-xl border shadow-[var(--shadow-md)]',
        deep
          ? 'border-primary-foreground/20 bg-primary-foreground/10'
          : 'border-border bg-background',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2 border-b px-4 py-3',
          deep ? 'border-primary-foreground/15' : 'border-border/70',
        )}
      >
        <span className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-coral" />
          <span className="h-2.5 w-2.5 rounded-full bg-lemon" />
          <span
            className={cn(
              'h-2.5 w-2.5 rounded-full',
              deep ? 'bg-primary-foreground/40' : 'bg-primary/35',
            )}
          />
        </span>
        <span
          className={cn(
            'ml-1 truncate text-sm font-semibold',
            deep ? 'text-primary-foreground' : 'text-foreground',
          )}
        >
          {title}
        </span>
        {subtitle ? (
          <span
            className={cn(
              'ml-auto shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium',
              deep
                ? 'bg-primary-foreground/10 text-primary-foreground'
                : 'bg-sea-soft text-accent-dark',
            )}
          >
            {subtitle}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-3 p-4 md:p-5">{children}</div>
    </div>
  );
};

interface BubbleProps {
  side: 'user' | 'agent';
  animate: boolean;
  delay?: number;
  tone?: FrameTone;
  motion?: BubbleMotion;
  grayed?: boolean;
  className?: string;
  children: ReactNode;
}

export const Bubble: React.FC<BubbleProps> = ({
  side,
  animate,
  delay = 0,
  tone = 'light',
  motion = 'in',
  grayed = false,
  className,
  children,
}) => {
  const deep: boolean = tone === 'deep';
  const motionClass: string | undefined = grayed
    ? 'theater-bubble-grayed'
    : animate && motion === 'gray'
      ? 'theater-bubble-gray'
      : animate && motion === 'relight'
        ? 'theater-bubble-relight'
        : animate
          ? 'theater-bubble'
          : undefined;
  const sideClass: string =
    side === 'user'
      ? deep
        ? 'rounded-br-md border border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground'
        : 'rounded-br-md border border-primary/20 bg-primary/10 text-foreground'
      : deep
        ? 'rounded-bl-md border border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground'
        : 'rounded-bl-md border border-border bg-card text-card-foreground shadow-[var(--shadow-xs)]';
  return (
    <div className={cn('flex', side === 'user' ? 'justify-end' : 'justify-start')}>
      <p
        className={cn(
          'max-w-[86%] break-words rounded-xl px-4 py-2.5 text-sm leading-relaxed md:text-base',
          sideClass,
          motionClass,
          className,
        )}
        style={animate ? { animationDelay: `${delay}ms` } : undefined}
      >
        {children}
      </p>
    </div>
  );
};

interface TagChipProps {
  animate: boolean;
  delay?: number;
  tone?: ChipTone;
  icon?: ReactNode;
  children: ReactNode;
}

export const TagChip: React.FC<TagChipProps> = ({
  animate,
  delay = 0,
  tone = 'sea',
  icon,
  children,
}) => {
  const toneClass: string =
    tone === 'lemon'
      ? 'border-lemon/60 bg-lemon-soft text-sea-deep'
      : tone === 'deep'
        ? 'border-primary-foreground/40 bg-primary-foreground/15 text-primary-foreground'
        : 'border-primary/20 bg-sea-soft text-accent-dark';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium md:text-sm',
        toneClass,
        animate && 'theater-chip',
      )}
      style={animate ? { animationDelay: `${delay}ms` } : undefined}
    >
      {icon}
      {children}
    </span>
  );
};

interface TypeLineProps {
  text: string;
  animate: boolean;
  delay?: number;
  step?: number;
  className?: string;
}

export const TypeLine: React.FC<TypeLineProps> = ({
  text,
  animate,
  delay = 0,
  step = 45,
  className,
}) => {
  if (!animate) {
    return <span className={className}>{text}</span>;
  }
  const chars: string[] = Array.from(text);
  return (
    <span className={cn('whitespace-pre-wrap', className)}>
      {chars.map((char: string, index: number) => (
        <span
          key={index}
          className="theater-char"
          style={{ animationDelay: `${delay + index * step}ms` }}
        >
          {char}
        </span>
      ))}
    </span>
  );
};
