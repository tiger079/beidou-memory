import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { getLocalSession } from '@client/src/api/auth';
import { LOGIN_PATH, loginHref, nextTargetOf } from '@client/src/utils/login-target';

/**
 * 本地形态的登录门（仅自部署使用；托管版走平台 AppContainer 的登录跳转）。
 *
 * 触发条件：服务端配置了 `CONSOLE_USERS` 时，身份中间件不再注入固定身份，
 * 未登录的写请求会被 401 拒绝。
 *
 * v1.92.0 起门禁只管「判会话 + 跳转」，登录界面搬到真实路由 `/login`
 * （安装向导自动重启后需要 `replace` 到登录页并带「初始化已完成」提示，
 * 内嵌表单给不了地址）。未配置账号（纯内网单用户模式）时 `/api/auth/me`
 * 返回 `loggedIn: true`，门禁直接放行，行为与加这个门之前一致。
 */

type SessionState = 'unknown' | 'in' | 'out';

const CheckingSkeleton = () => (
  <div className="flex min-h-screen items-center justify-center bg-background p-6">
    <div className="w-full max-w-sm space-y-4">
      <div className="h-6 w-1/2 animate-pulse rounded-full bg-muted" />
      <div className="h-10 w-full animate-pulse rounded-2xl bg-muted" />
      <div className="h-10 w-full animate-pulse rounded-2xl bg-muted" />
    </div>
  </div>
);

export const LocalAuthGate = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<SessionState>('unknown');
  const location = useLocation();
  const onLoginPath: boolean = location.pathname === LOGIN_PATH;

  // 登录页自己判会话（已有会话即跳 next），门禁不再重复请求一轮再套骨架
  useEffect(() => {
    if (onLoginPath) return undefined;
    let cancelled = false;
    setSession('unknown');
    void (async (): Promise<void> => {
      const current = await getLocalSession();
      if (cancelled) return;
      if (current === null) {
        // 拿不到结论（托管形态无 /api/auth/*、重启窗口内服务未起）时放行：
        // 此时锁到登录页只会让用户面对一个永远打不开的表单
        setSession('in');
        return;
      }
      setSession(current.loggedIn ? 'in' : 'out');
    })();
    return (): void => {
      cancelled = true;
    };
  }, [location.pathname, onLoginPath]);

  if (onLoginPath) return <>{children}</>;
  if (session === 'unknown') return <CheckingSkeleton />;
  if (session === 'in') return <>{children}</>;

  return (
    <Navigate
      to={loginHref({
        next: nextTargetOf(location.pathname, location.search),
        carrySearch: location.search,
      })}
      replace
    />
  );
};
