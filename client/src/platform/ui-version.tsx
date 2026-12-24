import * as React from 'react';
import {
  applyUiVersionToDocument,
  persistUiVersion,
  readQueryUiVersion,
  readStoredUiVersion,
  resolveUiVersion,
  UI_VERSION_PARAM,
  type UiVersion,
} from './local/ui-flag';

export type UiVersionSource = 'query' | 'storage' | 'default';

interface UiVersionContextValue {
  version: UiVersion;
  source: UiVersionSource;
  /** 用户显式选择：写 localStorage、清掉地址栏 `?ui=`、立即生效（不需要刷新） */
  setVersion: (version: UiVersion) => void;
}

const UiVersionContext = React.createContext<UiVersionContextValue | null>(null);

function sourceOf(): UiVersionSource {
  const fromQuery: UiVersion | null = readQueryUiVersion(
    typeof window === 'undefined' ? '' : window.location.search,
  );
  if (fromQuery) return 'query';
  return readStoredUiVersion() ? 'storage' : 'default';
}

/** 从地址栏去掉 `ui` 参数，避免它长期压住用户后来的选择 */
function stripUiParam(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(UI_VERSION_PARAM)) return;
  url.searchParams.delete(UI_VERSION_PARAM);
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, '', next);
}

export const UiVersionProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = React.useState<{ version: UiVersion; source: UiVersionSource }>(() => ({
    version: resolveUiVersion(),
    source: sourceOf(),
  }));

  // `?ui=v1` 是一次性覆盖：命中即写回 localStorage，之后刷新仍是这一版
  React.useEffect(() => {
    const fromQuery: UiVersion | null = readQueryUiVersion(window.location.search);
    if (fromQuery) {
      persistUiVersion(fromQuery);
      setState({ version: fromQuery, source: 'query' });
    }
  }, []);

  React.useEffect(() => {
    applyUiVersionToDocument(state.version);
  }, [state.version]);

  const setVersion = React.useCallback((version: UiVersion) => {
    persistUiVersion(version);
    stripUiParam();
    applyUiVersionToDocument(version);
    setState({ version, source: 'storage' });
  }, []);

  const value = React.useMemo<UiVersionContextValue>(
    () => ({ version: state.version, source: state.source, setVersion }),
    [state.version, state.source, setVersion],
  );

  return <UiVersionContext.Provider value={value}>{children}</UiVersionContext.Provider>;
};

export const useUiVersion = (): UiVersionContextValue => {
  const context = React.useContext(UiVersionContext);
  if (!context) {
    throw new Error('useUiVersion 必须在 UiVersionProvider 内使用');
  }
  return context;
};
