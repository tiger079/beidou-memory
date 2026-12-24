import { forwardRef } from 'react';

/**
 * Small local shims for link / logging / URL helpers used by the page.
 *  */
type AnyProps = Record<string, unknown> & { to?: string; children?: React.ReactNode };

function isExternal(to: string): boolean {
  return /^(https?:)?\/\//.test(to) || /^(mailto|tel):/.test(to);
}

export const UniversalLink = forwardRef<HTMLAnchorElement, AnyProps>(function UniversalLink(
  { to = '', children, ...rest },
  ref,
) {
  if (to.startsWith('#') || isExternal(to)) {
    const href = isExternal(to) ? to : to;
    return (
      <a ref={ref} href={href} {...rest}>
        {children}
      </a>
    );
  }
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

export const AppContainer = ({ children }: { children?: React.ReactNode }) => (
  <>{children}</>
);

export const ErrorRender = ({ error }: { error: Error }) => (
  <div style={{ padding: 24, color: '#dfe7f5' }}>
    <p>页面渲染出错：{String(error?.message ?? error)}</p>
  </div>
);

export const NotFoundRender = () => <div style={{ padding: 24 }}>404</div>;
