import { forwardRef } from 'react';

type AnyProps = Record<string, unknown> & { to?: string; children?: React.ReactNode };

export const UniversalLink = forwardRef<HTMLAnchorElement, AnyProps>(function UniversalLink(
  { to = '', children, ...rest },
  ref,
) {
  return (
    <a ref={ref} href={to} {...rest}>
      {children}
    </a>
  );
});

export const logger = {
  error: (...args: unknown[]) => console.error(...args),
  warn: (...args: unknown[]) => console.warn(...args),
  info: (...args: unknown[]) => console.info(...args),
  debug: (...args: unknown[]) => console.debug(...args),
};

export function resolveAppUrl(path: string): string {
  try {
    return new URL(path, document.baseURI).toString();
  } catch {
    return path;
  }
}

export const NotFoundRender = () => <div style={{ padding: 24 }}>404</div>;

export const ErrorRender = ({ error }: { error?: Error }) => (
  <div style={{ padding: 24 }}>页面渲染出错：{String(error?.message ?? error)}</div>
);

export const AppContainer = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
