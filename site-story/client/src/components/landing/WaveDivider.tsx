import React from 'react';
import { cn } from '@/lib/utils';

interface WaveDividerProps {
  className?: string;
  fill?: string;
  flip?: boolean;
}

const WaveDivider: React.FC<WaveDividerProps> = ({
  className,
  fill = 'var(--sea-soft)',
  flip = false,
}) => {
  return (
    <svg
      viewBox="0 0 1440 56"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn('block h-8 w-full md:h-12', flip && 'rotate-180', className)}
    >
      <path
        d="M0 28 C120 8 240 8 360 24 C480 40 600 48 720 36 C840 24 960 8 1080 12 C1200 16 1320 36 1440 28 L1440 56 L0 56 Z"
        fill={fill}
      />
    </svg>
  );
};

export default WaveDivider;
