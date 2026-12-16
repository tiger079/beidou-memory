import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { isChunkLoadFailure, reloadOnceForChunkFailure } from '@client/src/utils/chunk-reload';
import { LocalAuthGate } from './auth-gate';

/**
 * 本地应用外壳：替代平台 AppContainer（主线默认实现）。
 *
 * props 刻意与平台组件**保持签名兼容**（`defaultTheme` / `enableAuth` /
 * `disableToaster` 接受但忽略），因为 `client/src/index.tsx` 是平台保护文件，
 * 它会传 `defaultTheme="light"`；签名不一致会让本地版类型检查失败。
 *
 * 只提供业务真正依赖的两项能力：
 * - `QueryClientProvider`（页面 hook 用 useQuery/useMutation，此前由平台注入）
 * - antd `ConfigProvider` + zh_CN（表格分页「条/页」等中文文案）
 *
 * 平台 AppContainer 另外附带鉴权上下文、遥测与内建 Toaster；
 * 本地形态用本地会话（cookie）与 index.tsx 里的 sonner，无需这些。
 *
 * 鉴权：平台在 AppContainer 里做登录跳转，本地没有等价物，
 * 因此用 `LocalAuthGate` 补上（未配置 `CONSOLE_USERS` 时零行为）。
 */
interface AppContainerProps {
  children: ReactNode;
  /** 平台签名兼容：本地形态固定亮色主题，此参数被忽略 */
  defaultTheme?: string;
  /** 平台签名兼容：本地形态用签名 cookie，无平台鉴权上下文 */
  enableAuth?: boolean;
  /** 平台签名兼容：Toaster 由 index.tsx 自行挂载 */
  disableToaster?: boolean;
}

export const AppContainer = ({ children }: AppContainerProps) => {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ConfigProvider locale={zhCN}>
        <LocalAuthGate>{children}</LocalAuthGate>
      </ConfigProvider>
    </QueryClientProvider>
  );
};

/** 本地错误兜底：替代平台 ErrorRender，展示可读错误与重试按钮 */
export const ErrorRender = ({
  error,
  resetErrorBoundary,
}: {
  error: unknown;
  resetErrorBoundary?: (...args: unknown[]) => void;
}) => {
  const message = error instanceof Error ? error.message : String(error);
  const [reloading, setReloading] = useState(false);

  // 懒加载 chunk 拉失败时浏览器会缓存这次失败，重试按钮也救不回来 —— 整页重载一次即可（
  // 守卫窗口内只做一次，避免服务真挂时无限刷新）。
  useEffect(() => {
    if (!isChunkLoadFailure(message)) return;
    if (reloadOnceForChunkFailure()) setReloading(true);
  }, [message]);

  if (reloading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
        <div className="rounded-3xl border border-border bg-card p-8 text-center">
          <p className="text-base font-medium text-foreground">正在重新加载</p>
          <p className="mt-2 text-sm text-muted-foreground">
            刚才有资源没加载成功（通常是服务刚重启），正在重新拉取。
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <div className="rounded-3xl border border-border bg-card p-8 text-center">
        <p className="text-base font-medium text-foreground">页面渲染出错</p>
        <p className="mt-2 max-w-lg break-words font-mono text-xs text-muted-foreground">
          {message}
        </p>
        {resetErrorBoundary !== undefined && (
          <button
            type="button"
            className="mt-5 rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground"
            onClick={() => resetErrorBoundary()}
          >
            重新加载
          </button>
        )}
      </div>
    </div>
  );
};
