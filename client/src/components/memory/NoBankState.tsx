import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Bot, Database } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';

interface NoBankStateProps {
  /** 覆盖默认标题，例如「还没有可审计的记忆库」 */
  title?: string;
  description?: string;
}

/**
 * 空库统一空态（v1.85.1）。
 *
 * 新装的实例一个库都没有时，所有依赖「当前库」的页面都必须走这里：
 * 明确说明库是怎么来的（接入智能体时自动建库，1:1），给出两个可点的主行动，
 * 不允许重定向回首页，也不允许只渲染一行「请选择库」。
 */
const NoBankState = ({ title, description }: NoBankStateProps) => {
  const { t } = useTranslation('common');
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-card p-6 sm:p-8">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-background text-primary">
        <Database className="h-4 w-4" aria-hidden />
      </span>
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-medium text-foreground">
          {title ?? t('noBank.title')}
        </p>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {description ?? t('noBank.description')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm">
          <Link to="/agents">
            <Bot className="h-4 w-4" aria-hidden />
            {t('noBank.registerAgent')}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/start">
            {t('noBank.viewSteps')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
};

export default NoBankState;
