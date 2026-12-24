import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormContext } from 'react-hook-form';
import { Check } from 'lucide-react';
import { useMotionDisabled } from '@client/src/platform/motion-preference';
import { cn } from '@client/src/lib/utils';
import type { WizardFormValues } from './wizard-form';

/**
 * 字段级反馈（v1.84.0）：校验失败抖动一次、错误文案由 FormMessage 淡入；通过后右上角打勾淡入。
 *
 * 抖动走**类名切换**而不是重挂载：`key` 变化会让 input 重新挂载、丢掉焦点与光标。
 * 因此每次错误变化都「摘类 → 强制重排 → 加类」，动画结束再摘，同样的错误重复出现也能再抖一次。
 * `data-motion=off`（或系统 reduce）时直接不抖——CSS 侧也把 `.bd-shake-once` 压回终态。
 */
const FieldFeedback: React.FC<{
  name: keyof WizardFormValues;
  /** 布局类（如模型两步字段在 flex 行里的 min-w/flex-1），不能只给内层 FormItem */
  className?: string;
  children: ReactNode;
}> = ({ name, className, children }) => {
  const { t } = useTranslation('setupWizard');
  const form = useFormContext<WizardFormValues>();
  const disabled = useMotionDisabled();
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const rawMessage: unknown = form.formState.errors[name]?.message;
  const errorText: string | null = typeof rawMessage === 'string' ? rawMessage : null;
  const rawValue: unknown = form.watch(name);
  const value: string = typeof rawValue === 'string' ? rawValue : '';
  const touched: boolean = form.formState.touchedFields[name] === true;
  const valid: boolean = errorText === null && touched && value.trim().length > 0;

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    element.classList.remove('bd-shake-once');
    if (errorText === null || disabled) return;
    // 强制重排：同一段错误文案重复出现时，动画要能重新播放
    void element.offsetWidth;
    element.classList.add('bd-shake-once');
  }, [errorText, disabled]);

  const clearShake = (): void => {
    wrapperRef.current?.classList.remove('bd-shake-once');
  };

  return (
    <div
      ref={wrapperRef}
      data-field-name={name}
      onAnimationEnd={clearShake}
      className={cn('relative', className)}
    >
      {children}
      {valid ? (
        <span
          data-testid={`field-check-${name}`}
          className="bd-reveal pointer-events-none absolute right-1 top-0 flex h-5 items-center text-primary"
          style={{ '--bd-dur-reveal': '200ms' } as React.CSSProperties}
        >
          <Check className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">{t('fieldFeedback.valid')}</span>
        </span>
      ) : null}
    </div>
  );
};

export default FieldFeedback;
