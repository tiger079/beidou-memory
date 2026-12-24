import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { WIZARD_STEPS, WIZARD_STEP_COUNT } from './wizard-steps';

/**
 * 带进度的连接线步骤条（v1.84.0）。
 *
 * 已完成打勾、当前项高亮、未开始灰；进度用一条琥珀渐变的填充线表达，
 * 宽度随步骤推进 300ms 过渡（`--bd-ease`）。断言取 `wizard-progress-fill`
 * 的 `getBoundingClientRect().width`，切步后必须变化。
 */
const WizardProgress: React.FC<{ step: number }> = ({ step }) => {
  const { t } = useTranslation('setupWizard');
  const percent: number =
    WIZARD_STEP_COUNT <= 1 ? 1 : Math.max(0, step) / (WIZARD_STEP_COUNT - 1);

  return (
    <div className="relative pt-1">
      <div className="absolute left-4 right-4 top-[15px] h-px bg-border" aria-hidden />
      <div
        className="absolute left-4 top-[15px] h-[2px] max-w-[calc(100%-2rem)] rounded-full bg-[linear-gradient(90deg,var(--bd-accent-soft),var(--bd-accent))] transition-[width] duration-300 ease-[var(--bd-ease)]"
        data-testid="wizard-progress-fill"
        style={{ width: `calc((100% - 2rem) * ${percent})` }}
        aria-hidden
      />
      <ol className="relative flex items-start justify-between gap-2" aria-label={t('progress.aria')}>
        {WIZARD_STEPS.map((item, index) => {
          const done: boolean = index < step;
          const current: boolean = index === step;
          return (
            <li
              key={item.id}
              className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center"
              aria-current={current ? 'step' : undefined}
            >
              <span
                className={`flex h-[30px] w-[30px] items-center justify-center rounded-full border text-xs transition-colors duration-150 ${
                  done
                    ? 'border-primary/60 bg-primary/15 text-primary'
                    : current
                      ? 'border-primary bg-primary text-primary-foreground ring-2 ring-primary/25'
                      : 'border-border bg-card text-muted-foreground'
                }`}
                aria-hidden
              >
                {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span
                className={`truncate text-xs ${
                  current
                    ? 'font-medium text-foreground'
                    : done
                      ? 'text-foreground/80'
                      : 'text-muted-foreground'
                }`}
              >
                {t(item.titleKey)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export default WizardProgress;
