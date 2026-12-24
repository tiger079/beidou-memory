import React, { type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useInView } from '@client/src/hooks/useInView';

interface RevealProps {
  children: ReactNode;
  delay?: number;
  index?: number;
  className?: string;
}

const Reveal: React.FC<RevealProps> = ({
  children,
  delay = 0,
  index,
  className,
}) => {
  const [ref, inView] = useInView<HTMLDivElement>(0.15);
  const style: React.CSSProperties = {
    ...(index !== undefined ? ({ '--i': index } as React.CSSProperties) : {}),
    ...(delay > 0 ? { transitionDelay: `${delay}ms` } : {}),
  };
  return (
    <div
      ref={ref}
      className={cn('reveal', inView && 'is-inview', className)}
      style={Object.keys(style).length > 0 ? style : undefined}
    >
      {children}
    </div>
  );
};

export default Reveal;
