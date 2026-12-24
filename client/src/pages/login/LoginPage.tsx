import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AppBackdrop from '@client/src/components/AppBackdrop';
import BrandIcon from '@client/src/components/BrandIcon';
import SplitText from '@client/src/components/SplitText';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { getLocalSession, loginWithPassword } from '@client/src/api/auth';
import { safeNext } from '@client/src/utils/login-target';

function readErrorMessage(error: unknown): string {
  const response = (
    error as { response?: { data?: { error?: { message?: string } } } }
  )?.response;
  return response?.data?.error?.message ?? '登录失败，请重试';
}

const CheckingSkeleton = () => (
  <div className="flex min-h-screen items-center justify-center bg-background p-6">
    <div className="w-full max-w-sm space-y-4">
      <div className="h-6 w-1/2 animate-pulse rounded-full bg-muted" />
      <div className="h-10 w-full animate-pulse rounded-2xl bg-muted" />
      <div className="h-10 w-full animate-pulse rounded-2xl bg-muted" />
    </div>
  </div>
);

/**
 * 自部署登录页（`/login`，v1.92.0 起从门禁内嵌改为真实路由）。
 *
 * 三个必须的行为：
 * 1. 已有有效会话 → 直接 `replace` 到 `next`（控制台），不绕登录；
 * 2. 拿不到会话结论（托管形态没有 `/api/auth/*`、重启窗口内服务未起）→ 放行到 `next`，
 *    不能把用户锁在一个不存在的登录页上；
 * 3. 不自动替用户登录：口令只存在于组件内存态，绝不写进 URL 或 storage。
 */
const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next: string = safeNext(searchParams.get('next'));
  const setupDone: boolean = searchParams.get('setup') === 'done';
  const [checking, setChecking] = useState<boolean>(true);
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [errorText, setErrorText] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      const session = await getLocalSession();
      if (cancelled) return;
      if (session === null || session.loggedIn) {
        navigate(next, { replace: true });
        return;
      }
      setChecking(false);
    })();
    return (): void => {
      cancelled = true;
    };
  }, [navigate, next]);

  const submit = useCallback(async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    setErrorText('');
    try {
      await loginWithPassword({ username, password });
      setPassword('');
      navigate(next, { replace: true });
    } catch (error) {
      setErrorText(readErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }, [navigate, next, password, submitting, username]);

  if (checking) return <CheckingSkeleton />;

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-6"
      style={{ backgroundImage: 'var(--bd-sky)' }}
      data-testid="login-page"
    >
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <AppBackdrop stars={72} drift={0.05} links />
      </div>
      <form
        className="relative z-10 w-full max-w-sm rounded-3xl border border-border bg-card p-8"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <BrandIcon size={56} className="text-primary" />
        <p className="mt-4 font-mono text-xs text-muted-foreground">BEIDOU</p>
        <h1 className="mt-2 text-xl font-medium tracking-tight text-foreground">
          <SplitText text="北斗 · 登录" />
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">知识如星，彼此相连</p>

        {setupDone ? (
          <div
            className="mt-4 flex items-start gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-3"
            data-testid="login-setup-done-hint"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <p className="text-sm leading-relaxed text-foreground">
              初始化已完成，请用你在向导第 4 步设置的账号密码登录。
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            该部署已启用账号校验，请输入控制台账号。
          </p>
        )}

        <div className="mt-6 space-y-2">
          <Label htmlFor="local-auth-username">账号</Label>
          <Input
            id="local-auth-username"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="admin"
          />
        </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="local-auth-password">密码</Label>
          <Input
            id="local-auth-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="请输入密码"
          />
        </div>

        {errorText.length > 0 && (
          <p className="mt-4 text-sm text-destructive" role="alert">
            {errorText}
          </p>
        )}

        <Button
          type="submit"
          className="mt-6 w-full"
          disabled={submitting || username.length === 0 || password.length === 0}
        >
          {submitting ? '登录中' : '登录'}
        </Button>
        {setupDone ? (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            账号与口令就是第 4 步填的那一组；忘了可以改容器的 `CONSOLE_USERS` 后重启。
          </p>
        ) : null}
      </form>
    </div>
  );
};

export default LoginPage;
