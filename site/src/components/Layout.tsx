import React from 'react';
import { Outlet } from 'react-router-dom';

import { UniversalLink } from '@/shims/toolkit';

import BrandHeader from './BrandHeader';

function Layout4Desktop() {
  return (
    <div className="flex min-h-screen flex-col bg-bd-bg text-bd-fg">
      <UniversalLink
        to="#main"
        className="sr-only z-[70] focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:inline-flex focus:items-center focus:rounded-full focus:border focus:border-bd-border focus:bg-bd-surface focus:px-4 focus:py-2 focus:text-sm focus:text-bd-fg"
      >
        跳到主要内容
      </UniversalLink>
      <BrandHeader />
      <div className="flex-1">
        <Outlet />
      </div>
    </div>
  );
}

export default function Layout() {
  return <Layout4Desktop />;
}