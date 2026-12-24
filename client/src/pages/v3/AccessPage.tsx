import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KeyRound, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { AccessCard, AgentRecord, BankListItem } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import AccessCardDialog from '@client/src/pages/memory/agents/AccessCardDialog';
import AccessCredentialSections from '@client/src/pages/v3/AccessCredentialSections';
import AgentConnectPromptCard from '@client/src/pages/v3/access/AgentConnectPromptCard';
import { AgentStatusBadge } from '@client/src/pages/memory/agents/agent-constants';
import { getAccessCard, listAgents } from '@client/src/api/memory/agents';
import { listBanks } from '@client/src/api/memory/banks';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';

const AGENTS_QUERY_KEY = ['access-agents'] as const;

const CardSkeleton = () => (
  <div className="grid gap-4 xl:grid-cols-2">
    {Array.from({ length: 2 }).map((_, index) => (
      <Skeleton key={index} className="h-72 w-full rounded-2xl" />
    ))}
  </div>
);

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 py-2 last:border-0">
    <span className="text-xs text-muted-foreground">{label}</span>
    <div className="min-w-0 text-right text-sm text-foreground">{children}</div>
  </div>
);

const AcceptanceRow = ({ label }: { label: string }) => {
  const { t } = useTranslation('access');
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-foreground/90">
        <Minus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{label}</span>
      </span>
      <Badge variant="outline" className="border-border text-muted-foreground">
        {t('acceptance.notRun')}
      </Badge>
    </div>
  );
};

const AccessPage = () => {
  const { t } = useTranslation('access');
  const queryClient = useQueryClient();
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [card, setCard] = useState<AccessCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);

  const agents = useQuery<AgentRecord[]>({
    queryKey: AGENTS_QUERY_KEY,
    queryFn: () => listAgents(),
  });
  const banks = useQuery<BankListItem[]>({
    queryKey: ['access-banks'],
    queryFn: () => listBanks(),
  });

  const bankNames = useMemo<Map<string, string>>(() => {
    const map: Map<string, string> = new Map<string, string>();
    (banks.data ?? []).forEach((bank: BankListItem) => map.set(bank.id, bank.name));
    return map;
  }, [banks.data]);

  const openCard = async (agentId: string): Promise<void> => {
    setActiveAgentId(agentId);
    setCard(null);
    setCardError(null);
    setCardLoading(true);
    try {
      const next: AccessCard = await getAccessCard(agentId);
      setCard(next);
    } catch (err: unknown) {
      setCardError(getErrorMessage(err, t('error.cardLoadFailed')));
    } finally {
      setCardLoading(false);
    }
  };

  const handleDialogOpenChange = (nextOpen: boolean): void => {
    if (nextOpen) return;
    setActiveAgentId(null);
    setCard(null);
    setCardError(null);
    setCardLoading(false);
  };

  const handleCopy = async (text: string, successMessage: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch (err: unknown) {
      logger.error('复制接入卡内容失败', err);
      toast.error(t('toast.copyFailed'));
    }
  };

  const agentList: AgentRecord[] = agents.data ?? [];

  const channelLabelOf = (channel: string): string => {
    if (channel === 'A') return t('channelNames.A');
    if (channel === 'B') return t('channelNames.B');
    if (channel === 'C') return t('channelNames.C');
    if (channel === 'D') return t('channelNames.D');
    return channel;
  };

  return (
    <PageShell
      title={t('page.title')}
      description={t('page.description')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-border text-muted-foreground">
            {t('page.connected')}
          </Badge>
          <Button asChild variant="outline" size="sm" className="gap-1">
            <Link to="/agents">
              <Plus className="h-4 w-4" aria-hidden />
              {t('actions.registerAgent')}
            </Link>
          </Button>
        </div>
      }
    >
      {agents.isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <span className="break-words">
            {getErrorMessage(agents.error, t('error.agentsLoadFailed'))}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void agents.refetch();
            }}
          >
            {t('actions.retry')}
          </Button>
        </div>
      )}

      {agents.isPending ? (
        <CardSkeleton />
      ) : agentList.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {t('page.emptyAgents')}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/agents">{t('actions.goRegister')}</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <AgentConnectPromptCard
            agents={agentList}
            bankNames={bankNames}
            onCopy={(text: string, successMessage: string) => {
              void handleCopy(text, successMessage);
            }}
          />
          <div className="grid gap-4 xl:grid-cols-2">
          {agentList.map((agent: AgentRecord) => (
            <section
              key={agent.id}
              className="bd-card flex h-full flex-col rounded-2xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold text-foreground">
                      {agent.agentName}
                    </h2>
                    <AgentStatusBadge status={agent.status} />
                  </div>
                  <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                    {agent.id}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  onClick={() => {
                    void openCard(agent.id);
                  }}
                >
                  <KeyRound className="h-4 w-4" aria-hidden />
                  {t('actions.viewCard')}
                </Button>
              </div>

              <div className="mt-3">
                <Field label={t('fields.channel')}>
                  <Badge variant="outline">
                    {agent.channel} · {channelLabelOf(agent.channel)}
                  </Badge>
                </Field>
                <Field label={t('fields.bank')}>
                  <div className="min-w-0">
                    <div className="truncate">{bankNames.get(agent.bankId) ?? '—'}</div>
                    <div className="truncate font-mono text-xs text-muted-foreground">
                      {agent.bankId}
                    </div>
                  </div>
                </Field>
                <Field label={t('fields.onboardedAt')}>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatDateTime(agent.onboardedAt)}
                  </span>
                </Field>
              </div>

              <div className="mt-3 rounded-lg border border-border/70 bg-background/40 p-3">
                <div className="mb-2 text-xs font-medium text-muted-foreground">{t('fields.acceptance')}</div>
                <div className="space-y-1.5">
                  <AcceptanceRow label={t('acceptance.handshake')} />
                  <AcceptanceRow label={t('acceptance.toolsList')} />
                  <AcceptanceRow label={t('acceptance.recallSuccess')} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('acceptance.note')}
                </p>
              </div>

              <div className="mt-auto flex items-center gap-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                <KeyRound className="h-3.5 w-3.5" aria-hidden />
                {t('page.credentialHint')}
              </div>
            </section>
          ))}
          </div>
        </div>
      )}

      <AccessCredentialSections agents={agentList} />

      <p className="text-xs text-muted-foreground">
        {t('page.footerNote')}
      </p>

      <AccessCardDialog
        open={activeAgentId !== null}
        onOpenChange={handleDialogOpenChange}
        card={card}
        loading={cardLoading}
        error={cardError}
        onCopy={(text: string, successMessage: string) => {
          void handleCopy(text, successMessage);
        }}
        onCardUpdate={(next: AccessCard) => {
          setCard(next);
          void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
        }}
      />
    </PageShell>
  );
};

export default AccessPage;
