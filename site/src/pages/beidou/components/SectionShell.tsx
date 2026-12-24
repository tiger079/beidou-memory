import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

interface SectionShellProps {
  id: string;
  labelledBy?: string;
  index?: string;
  name?: string;
  className?: string;
  innerClassName?: string;
  aura?: boolean;
  children: ReactNode;
}

export default function SectionShell({
  id,
  labelledBy,
  index,
  name,
  className,
  innerClassName,
  aura = true,
  children,
}: SectionShellProps) {
  const hasRail = Boolean(index || name);

  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn('relative bd-section', className)}
    >
      {aura && (
        <div
          aria-hidden="true"
          className="bd-section-aura pointer-events-none absolute inset-x-0 top-0 h-72"
        />
      )}

      <div
        className={cn('relative mx-auto max-w-7xl px-6 md:px-10', innerClassName)}
      >
        <div
          className={cn(
            hasRail &&
              'lg:grid lg:grid-cols-[6.5rem_minmax(0,1fr)] lg:items-start lg:gap-12',
          )}
        >
          {hasRail && (
            <div className="mb-6 flex items-baseline gap-3 lg:sticky lg:top-28 lg:mb-0 lg:flex-col lg:gap-2 lg:self-start">
              {index && (
                <span className="font-display text-3xl leading-none text-bd-fg-muted lg:text-4xl">
                  {index}
                </span>
              )}
              {name && (
                <span className="text-xs leading-5 text-bd-fg-muted">{name}</span>
              )}
            </div>
          )}
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </section>
  );
}
