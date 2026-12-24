import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import {
  describeWizardError,
  saveWizardToken,
  verifyWizardToken,
} from '@client/src/api/setup-wizard';
import { formatApiError } from '@shared/api-error-envelope';

interface SetupWizardTokenGateProps {
  onUnlocked: () => void;
  onInitialized: () => void;
}

/**
 * 解锁卡片：token 只从输入框/URL 进 sessionStorage，随后只走请求头。
 * 错误按服务端 code 分流：401 错 token、429 锁定、409 已完成。
 */
const SetupWizardTokenGate: React.FC<SetupWizardTokenGateProps> = ({
  onUnlocked,
  onInitialized,
}) => {
  const { t } = useTranslation('setupWizard');
  const [token, setToken] = useState<string>('');
  const [pending, setPending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const value: string = token.trim();
    if (value.length === 0 || pending) return;
    saveWizardToken(value);
    setPending(true);
    setError(null);
    void verifyWizardToken()
      .then((result: 'ok' | 'already_initialized') => {
        if (result === 'already_initialized') {
          onInitialized();
          return;
        }
        onUnlocked();
      })
      .catch((failure: unknown) => {
        const info = describeWizardError(failure, t('gate.unlockFailed'));
        setError(formatApiError(info, t('gate.unlockFailed')));
      })
      .finally(() => setPending(false));
  };

  return (
    <section
      className="bd-reveal flex flex-col gap-4 rounded-3xl border border-border bg-card p-6"
      style={{ '--bd-d': '200ms' } as React.CSSProperties}
    >
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">{t('gate.title')}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('gate.hint')}
          </p>
        </div>
      </div>

      <form className="flex flex-col gap-3" onSubmit={handleUnlock} noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="setup-wizard-token">{t('gate.tokenLabel')}</Label>
          <Input
            id="setup-wizard-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t('gate.tokenPlaceholder')}
            className="focus-visible:border-primary focus-visible:ring-primary/30"
          />
          <p className="font-mono text-xs text-muted-foreground">
            {t('gate.tokenHint')}
          </p>
        </div>

        {error !== null ? (
          <p className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="break-words">{error}</span>
          </p>
        ) : null}

        <div>
          <Button type="submit" disabled={pending || token.trim().length === 0}>
            {pending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden />
            )}
            {pending ? t('gate.unlocking') : t('gate.unlock')}
          </Button>
        </div>
      </form>
    </section>
  );
};

export default SetupWizardTokenGate;
