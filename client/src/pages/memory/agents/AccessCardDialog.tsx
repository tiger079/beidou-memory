import { useEffect, useRef, useState } from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Trans, useTranslation } from 'react-i18next';
import type { AccessCard } from '@shared/api.interface';
import { updateAgentApiKeyRef } from '@client/src/api/memory/agents';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { AGENT_CHANNEL_LABEL_KEYS } from './agent-constants';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';
import {
  ACCESS_CARD_SPEC_VERSION,
  buildCardText,
  buildMcpConnections,
  mcpFormHintKey,
  resolveCardUrls,
} from './access-card-text';
import type { McpConnectionItem } from '@shared/mcp-connections';

const KEY_REVEAL_TTL_MS = 60_000;

interface AccessCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: AccessCard | null;
  loading: boolean;
  error: string | null;
  onCopy: (text: string, successMessage: string) => void;
  onCardUpdate: (card: AccessCard) => void;
}

const AccessCardDialog = ({
  open,
  onOpenChange,
  card,
  loading,
  error,
  onCopy,
  onCardUpdate,
}: AccessCardDialogProps) => {
  const { t } = useTranslation('agents');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [keySecretInput, setKeySecretInput] = useState('');
  const [keyReveal, setKeyReveal] = useState<{ refName: string; secret: string } | null>(null);
  const [revealExpired, setRevealExpired] = useState(false);
  const [savingKey, setSavingKey] = useState(false);

  const secretRef = useRef<string>('');
  const refNameRef = useRef<string>('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAgentIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextAgentId: string | null = card?.agentId ?? null;
    if (lastAgentIdRef.current === nextAgentId) return;
    lastAgentIdRef.current = nextAgentId;
    setApiKeyInput(card?.apiKeyRef ?? '');
    setKeySecretInput('');
    setKeyReveal(null);
    setRevealExpired(false);
    secretRef.current = '';
    refNameRef.current = '';
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [card]);

  useEffect(() => {
    if (open) return;
    setKeySecretInput('');
    setKeyReveal(null);
    setRevealExpired(false);
    secretRef.current = '';
    refNameRef.current = '';
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [open]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const startRevealTimer = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setKeyReveal(null);
      setRevealExpired(true);
    }, KEY_REVEAL_TTL_MS);
  };

  const revealSecret = (refName: string, secret: string) => {
    secretRef.current = secret;
    refNameRef.current = refName;
    setKeyReveal({ refName, secret });
    setRevealExpired(false);
    startRevealTimer();
  };

  const handleRevealAgain = () => {
    if (secretRef.current.length === 0) return;
    revealSecret(refNameRef.current, secretRef.current);
  };

  const handleCollapse = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    secretRef.current = '';
    refNameRef.current = '';
    setKeyReveal(null);
    setRevealExpired(false);
  };

  const handleConfirmKey = async () => {
    if (!card) return;
    const refName = apiKeyInput.trim();
    const secret = keySecretInput.trim();
    if (secret.length > 0 && refName.length === 0) {
      toast.error(t('card.keyRefRequired'));
      return;
    }
    setSavingKey(true);
    try {
      const updated = await updateAgentApiKeyRef(card.agentId, refName);
      onCardUpdate({ ...card, apiKeyRef: updated.apiKeyRef });
      toast.success(
        updated.apiKeyRef ? t('card.keyRegistered') : t('card.keyCleared')
      );
      if (secret.length > 0) {
        revealSecret(refName, secret);
        setKeySecretInput('');
      }
    } catch (err) {
      logger.error('登记 Key 标识失败', err);
      toast.error(getErrorMessage(err, t('card.keySaveFailed')));
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen: boolean) => onOpenChange(nextOpen)}
    >
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" aria-hidden />
            {t('card.title')}
          </DialogTitle>
          <DialogDescription>{t('card.description')}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            {t('card.generating')}
          </div>
        ) : error ? (
          <div className="py-6 text-sm text-destructive">{error}</div>
        ) : card ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl border border-primary/40 bg-primary/5 p-4">
              <p className="font-mono text-xs font-semibold text-primary">
                {t('card.stepsHeading')}
              </p>
              <pre className="mt-2 font-mono text-xs whitespace-pre-wrap break-words text-foreground/90">
                {t('card.steps')}
              </pre>
            </div>

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.bankIdLabel')}
              </p>
              <button
                type="button"
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1 text-left font-mono text-sm break-all hover:bg-muted/40"
                aria-label={t('card.copyBankIdAria', { id: card.bankId })}
                onClick={() => onCopy(card.bankId, t('copied'))}
              >
                <span className="text-primary">{card.bankId}</span>
                <Copy className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </div>

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.agentIdLabel')}
              </p>
              <button
                type="button"
                className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1 text-left font-mono text-sm break-all hover:bg-muted/40"
                aria-label={t('card.copyAgentIdAria', { id: card.agentId })}
                onClick={() => onCopy(card.agentId, t('copied'))}
              >
                <span className="text-primary">{card.agentId}</span>
                <Copy className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </div>

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.keySectionLabel')}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={t('card.keyRefPlaceholder')}
                  aria-label={t('card.keyRefAria')}
                />
                <Input
                  type="password"
                  value={keySecretInput}
                  onChange={(e) => setKeySecretInput(e.target.value)}
                  placeholder={t('card.keySecretPlaceholder')}
                  aria-label={t('card.keySecretAria')}
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    savingKey ||
                    (apiKeyInput.trim() === (card.apiKeyRef ?? '') &&
                      keySecretInput.trim() === '')
                  }
                  onClick={() => void handleConfirmKey()}
                >
                  {savingKey ? t('card.savingKey') : t('card.confirmKey')}
                </Button>
              </div>
              {SELF_HOST_BUILD ? (
                <div className="mt-2 space-y-2">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <Trans
                      t={t}
                      i18nKey="card.selfHostHint"
                      components={{ code: <code className="font-mono" /> }}
                    />
                  </p>
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed p-3">
                    <code className="font-mono text-xs break-all text-foreground">
                      {`OPENAPI_API_KEYS='{"${card?.agentId ?? '<agentId>'}":"<key>"}'`}
                    </code>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onCopy(
                          `OPENAPI_API_KEYS='{"${card?.agentId ?? '<agentId>'}":"<key>"}'`,
                          t('card.sampleCopied')
                        )
                      }
                    >
                      <Copy className="h-4 w-4" aria-hidden />
                      {t('card.copySample')}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {t('card.hostedHint')}
                </p>
              )}
              {keyReveal ? (
                <div className="mt-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                  <p className="font-mono text-xs font-semibold text-primary">
                    {t('card.revealTitle')}
                  </p>
                  <div className="mt-2 flex items-start justify-between gap-3">
                    <p className="font-mono text-sm break-all text-foreground">
                      {keyReveal.secret}
                    </p>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        onClick={() => onCopy(keyReveal.secret, t('card.keyCopied'))}
                      >
                        <Copy className="h-4 w-4" aria-hidden />
                        {t('card.quickCopy')}
                      </Button>
                      <Button size="sm" variant="outline" onClick={handleCollapse}>
                        {t('card.collapse')}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : revealExpired ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed p-4">
                  <span className="text-xs text-muted-foreground">
                    {t('card.expired')}
                  </span>
                  <Button size="sm" variant="outline" onClick={handleRevealAgain}>
                    {t('card.revealAgain')}
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.channelHeading', {
                  channel: card.channel,
                  name: t(AGENT_CHANNEL_LABEL_KEYS[card.channel]),
                })}
              </p>
              <pre className="mt-2 font-mono text-xs whitespace-pre-wrap break-words text-foreground/90">
                {resolveCardUrls(card.channelGuide)}
              </pre>
            </div>

            {card.channel === 'D' && (
              <div className="rounded-2xl border p-4">
                <p className="font-mono text-xs font-semibold text-muted-foreground">
                  {t('card.mcpSectionLabel')}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t(mcpFormHintKey())}
                </p>
                <div className="mt-2 flex flex-col gap-4">
                  {buildMcpConnections(card).map(
                    (connection: McpConnectionItem) => (
                      <div
                        key={connection.url}
                        className="flex flex-col gap-2 rounded-xl bg-muted/30 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            {connection.label}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onCopy(
                                connection.command,
                                connection.requiresBankId
                                  ? t('card.copyMultiCommand')
                                  : t('card.copySingleCommand')
                              )
                            }
                          >
                            <Copy className="h-4 w-4" aria-hidden />
                            {t('card.copy')}
                          </Button>
                        </div>
                        <pre className="font-mono text-xs whitespace-pre-wrap break-all text-foreground/90">
                          {connection.command}
                        </pre>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.retainSpecLabel')}
              </p>
              <pre className="mt-2 font-mono text-xs whitespace-pre-wrap break-words text-foreground/90">
                {card.retainFieldsSpec}
              </pre>
            </div>

            <div className="rounded-2xl border p-4">
              <p className="font-mono text-xs font-semibold text-muted-foreground">
                {t('card.recallExampleLabel')}
              </p>
              <pre className="mt-2 font-mono text-xs whitespace-pre-wrap break-words text-foreground/90">
                {resolveCardUrls(card.recallExample)}
              </pre>
            </div>

            <p className="font-mono text-xs text-muted-foreground">
              {t('card.specVersion', { version: ACCESS_CARD_SPEC_VERSION })}
            </p>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            variant="outline"
            disabled={!card}
            onClick={() => card && onCopy(buildCardText(card, t), t('copied'))}
          >
            <Copy className="h-4 w-4" aria-hidden />
            {t('card.copyWholeCard')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AccessCardDialog;
