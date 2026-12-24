import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from 'react-error-boundary';
import { createPortal } from 'react-dom';

import RoutesComponent from './app.tsx';
import './index.css';
import { Toaster } from '@client/src/components/ui/sonner';

const RAW_BASE = import.meta.env.BASE_URL || '/';
const BASENAME = RAW_BASE === '/' ? '/' : RAW_BASE.replace(/\/$/, '');

const MainApp = () => {
  return (
    <BrowserRouter basename={BASENAME}>
      <ErrorBoundary
        fallbackRender={({ error }) => (
          <div style={{ padding: 24 }}>
            页面渲染出错：{String((error as Error)?.message ?? error)}
          </div>
        )}
      >
        <RoutesComponent />
        {createPortal(<Toaster />, document.body)}
      </ErrorBoundary>
    </BrowserRouter>
  );
};

createRoot(document.getElementById('root')!).render(<MainApp />);
