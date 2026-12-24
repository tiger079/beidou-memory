import React from 'react';
import { cn } from '@/lib/utils';

interface SectionHeadingProps {
  eyebrow?: string;
  title: string;
  lead?: string;
  className?: string;
}

const SectionHeading: React.FC<SectionHeadingProps> = ({
  eyebrow,
  title,
  lead,
  className,
}) => {
  return (
    <div className={cn('mb-10 max-w-3xl md:mb-14', className)}>
      {eyebrow ? (
        <span className="pixel-eyebrow inline-flex items-center gap-2 rounded-full bg-accent-light px-4 py-1.5 text-xs font-medium text-accent-dark">
          {eyebrow}
        </span>
      ) : null}
      <h2 className="font-display mt-4 text-balance text-[36px] font-bold leading-[0.95] text-sea-deep md:text-[56px] md:leading-[0.92]">
        {title}
      </h2>
      <svg
        viewBox="0 0 72 10"
        width="72"
        height="10"
        aria-hidden="true"
        className="mt-3"
      >
        <path
          d="M2 6 Q9 1 16 6 T30 6 T44 6 T58 6 T70 6"
          stroke="var(--coral)"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {lead ? (
        <p className="mt-4 max-w-3xl text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
          {lead}
        </p>
      ) : null}
    </div>
  );
};

export default SectionHeading;
