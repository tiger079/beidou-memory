import type { LucideIcon } from 'lucide-react';
import SplitText from '@client/src/components/SplitText';

interface PageShellProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const PageShell = ({ title, description, icon: Icon, actions, children }: PageShellProps) => (
  <div className="flex flex-col gap-5 pb-6 sm:gap-6 sm:pb-10">
    <div className="bd-reveal flex flex-wrap items-start justify-between gap-3 sm:gap-4">
      <div className="flex items-start gap-3">
        {Icon && (
          <Icon className="mt-1.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <div>
          <h1 className="font-sans text-2xl font-bold leading-tight tracking-tight sm:text-[26px]">
            <SplitText text={title} />
          </h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </div>
);

export default PageShell;
