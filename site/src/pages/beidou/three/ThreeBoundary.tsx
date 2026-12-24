import type { ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { logger } from '@/shims/toolkit';

interface ThreeBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
  onError?: () => void;
}

export default function ThreeBoundary({
  children,
  fallback,
  onError,
}: ThreeBoundaryProps) {
  return (
    <ErrorBoundary
      fallbackRender={() => <>{fallback}</>}
      onError={(error) => {
        logger.error('3D scene failed', error);
        onError?.();
      }}
    >
      {children}
    </ErrorBoundary>
  );
}
