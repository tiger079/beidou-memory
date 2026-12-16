import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import AppBackdrop from '@client/src/components/AppBackdrop';
import { BankProvider, useBanks } from '@client/src/components/memory/BankContext';
import Rail from './Rail';
import HeaderBar from './HeaderBar';
import {
  BANK_GROUPS,
  GLOBAL_GROUPS,
  hrefOfItem,
  shellNavState,
  type ShellNavGroup,
  type ShellNavItem,
} from './shell-nav';

const findItem = (groups: ShellNavGroup[], id: string): ShellNavItem | undefined =>
  groups.flatMap((group) => group.items).find((item) => item.id === id);

const ShellBody = () => {
  const location = useLocation();
  const { selectedBankId } = useBanks();
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  const nav = shellNavState(location.pathname, location.search);
  const groups: ShellNavGroup[] = nav.scope === 'bank' ? BANK_GROUPS : GLOBAL_GROUPS;
  const hrefFor = (id: string): string => {
    const item: ShellNavItem | undefined = findItem(groups, id);
    return item ? hrefOfItem(item, selectedBankId) : '/';
  };

  /**
   * 换页时把主内容区滚回顶部：内容区是唯一滚动容器（`main`），
   * 用 key 重挂载内层即可，不需要再监听路由事件。
   */
  return (
    <div
      className="relative flex h-screen flex-col overflow-hidden bg-background text-foreground"
      style={{ backgroundImage: 'var(--bd-sky)' }}
    >
      <div className="pointer-events-none absolute inset-0 z-0">
        <AppBackdrop stars={110} drift={0.05} links network reportQuality />
      </div>

      <HeaderBar onOpenNav={() => setMobileOpen(true)} />

      <div className="relative z-10 flex min-h-0 flex-1">
        <Rail
          groups={groups}
          activeId={nav.activeId}
          showBackToConsole={nav.scope === 'bank'}
          hrefFor={hrefFor}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div
            key={`${location.pathname}${location.search}`}
            className="mx-auto w-full max-w-[1440px] animate-in fade-in-0 p-4 duration-150 sm:p-6"
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

/** v2 外壳：路由元素（只渲染一次，Rail 的折叠状态跨页保持）。 */
const AppFrame = () => (
  <BankProvider>
    <ShellBody />
  </BankProvider>
);

export default AppFrame;
