import React, { type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import Reveal from '@client/src/components/landing/Reveal';
import SectionHeading from '@client/src/components/landing/SectionHeading';
import type { SectionId } from '@client/src/pages/landing/site';

interface SectionShellProps {
  id: SectionId;
  eyebrow?: string;
  title: string;
  lead?: string;
  tone?: 'warm' | 'sea';
  children: ReactNode;
  className?: string;
}

const SectionShell: React.FC<SectionShellProps> = ({
  id,
  eyebrow,
  title,
  lead,
  tone = 'warm',
  children,
  className,
}) => {
  return (
    <section
      id={id}
      className={cn(
        'relative z-10 scroll-mt-20 py-20 md:py-32',
        tone === 'sea' ? 'bg-sea-soft' : 'bg-background',
        className,
      )}
    >
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <Reveal>
          <SectionHeading eyebrow={eyebrow} title={title} lead={lead} />
        </Reveal>
        {children}
      </div>
    </section>
  );
};

export default SectionShell;
