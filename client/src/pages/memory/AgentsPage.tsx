import { useMemo, useState } from 'react';
import { Bot } from 'lucide-react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Table } from '@client/src/platform/table';
import { toast } from 'sonner';
import type { AccessCard, AgentRecord, AgentStatus, CreateAgentReq } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  createAgent,
  deleteAgent,
  getAccessCard,
  listAgents,
  updateAgentStatus,
} from '@client/src/api/memory/agents';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { buildAgentColumns } from './agents/agent-columns';
import { createAgentFormSchema, DEFAULT_FORM_VALUES, type AgentFormData } from './agents/agent-constants';
import AgentRegisterForm from './agents/AgentRegisterForm';
import AccessCardDialog from './agents/AccessCardDialog';
import DeleteAgentDialog from './agents/DeleteAgentDialog';

const AgentsPage = () => {
  const { t, i18n } = useTranslation('agents');
  const { refresh: refreshBanks } = useBanks();
  const queryClient = useQueryClient();

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [card, setCard] = useState<AccessCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgentRecord | null>(null);
  const [listRefreshSignal, setListRefreshSignal] = useState(0);

  // 校验文案随语言切换重建 schema
  const formSchema = useMemo(() => createAgentFormSchema(t), [t, i18n.language]);

  const form = useForm<AgentFormData>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  });

  const agentsQuery = useQuery({
    queryKey: ['memory', 'agents', listRefreshSignal],
    queryFn: listAgents,
  });

  const agents: AgentRecord[] = agentsQuery.data ?? [];
  const listError: string | null = agentsQuery.isError
    ? getErrorMessage(agentsQuery.error, t('listLoadFailed'))
    : null;

  const invalidateAgents = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: ['memory', 'agents'] });

  const registerMutation = useMutation({
    mutationFn: (req: CreateAgentReq): Promise<AgentRecord> => createAgent(req),
    retry: false,
    onSuccess: async () => {
      toast.success(t('registerSuccess'));
      form.reset(DEFAULT_FORM_VALUES);
      await Promise.all([invalidateAgents(), refreshBanks()]);
    },
    onError: (err: unknown) => {
      logger.error('注册智能体失败', err);
      toast.error(getErrorMessage(err, t('registerFailed')));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (record: AgentRecord): Promise<{ status: AgentStatus }> => {
      const nextStatus: AgentStatus = record.status === 'active' ? 'disabled' : 'active';
      await updateAgentStatus(record.id, nextStatus);
      return { status: nextStatus };
    },
    retry: false,
    onSuccess: async (result: { status: AgentStatus }) => {
      toast.success(result.status === 'active' ? t('activated') : t('disabledToast'));
      await invalidateAgents();
    },
    onError: (err: unknown) => {
      logger.error('更新智能体状态失败', err);
      toast.error(getErrorMessage(err, t('statusUpdateFailed')));
    },
    onSettled: () => setTogglingId(null),
  });

  const deleteMutation = useMutation({
    mutationFn: (record: AgentRecord): Promise<{ id: string }> => deleteAgent(record.id),
    retry: false,
    onSuccess: async (_res: { id: string }, record: AgentRecord) => {
      toast.success(t('deleteSuccess', { name: record.agentName }));
      setDeleteTarget(null);
      await Promise.all([invalidateAgents(), refreshBanks()]);
    },
    onError: (err: unknown) => {
      // 失败原因由 DangerAction 在弹窗内展示（含重试），不再叠一层 toast
      logger.error('删除智能体失败', err);
    },
  });

  const onSubmit = (data: AgentFormData): void => {
    const req: CreateAgentReq = {
      agentName: data.agentName,
      agentType: data.agentType,
      channel: data.channel,
      background:
        data.background && data.background.trim().length > 0 ? data.background : undefined,
    };
    registerMutation.mutate(req);
  };

  const handleToggleStatus = (record: AgentRecord): void => {
    setTogglingId(record.id);
    toggleMutation.mutate(record);
  };

  const handleDeleteAgent = async (): Promise<void> => {
    if (!deleteTarget) return;
    await deleteMutation.mutateAsync(deleteTarget);
  };

  const openAccessCard = async (record: AgentRecord): Promise<void> => {
    setCardOpen(true);
    setCard(null);
    setCardError(null);
    setCardLoading(true);
    try {
      const cardData = await getAccessCard(record.id);
      setCard(cardData);
    } catch (err) {
      logger.error('加载接入卡失败', err);
      setCardError(getErrorMessage(err, t('cardLoadFailed')));
    } finally {
      setCardLoading(false);
    }
  };

  const handleCardUpdate = (updated: AccessCard): void => {
    setCard(updated);
    void invalidateAgents();
  };

  const copyText = async (text: string, successMessage: string): Promise<void> => {
    try {
      if (!navigator.clipboard) {
        throw new Error(t('clipboardUnsupported'));
      }
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch (err) {
      logger.error('复制失败', err);
      toast.error(t('copyFailed'));
    }
  };

  const columns = buildAgentColumns({
    t,
    togglingId,
    onOpenAccessCard: (record: AgentRecord) => void openAccessCard(record),
    onToggleStatus: handleToggleStatus,
    onDelete: (record: AgentRecord) => setDeleteTarget(record),
  });

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Bot}
    >
      <AgentRegisterForm
        form={form}
        submitting={registerMutation.isPending}
        onSubmit={onSubmit}
      />

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('registered')}</CardTitle>
        </CardHeader>
        <CardContent>
          {listError ? (
            <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
              {listError}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setListRefreshSignal((signal: number) => signal + 1)}
              >
                {t('common:retry')}
              </Button>
            </div>
          ) : (
            <Table
              columns={columns}
              dataSource={agents}
              loading={agentsQuery.isLoading}
              rowKey="id"
              scroll={{ x: 1000, y: 500 }}
              locale={{ emptyText: t('emptyList') }}
            />
          )}
        </CardContent>
      </Card>

      <AccessCardDialog
        open={cardOpen}
        onOpenChange={setCardOpen}
        card={card}
        loading={cardLoading}
        error={cardError}
        onCopy={(text: string, successMessage: string) => void copyText(text, successMessage)}
        onCardUpdate={handleCardUpdate}
      />

      <DeleteAgentDialog
        open={deleteTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDeleteTarget(null);
        }}
        agent={deleteTarget}
        onConfirm={handleDeleteAgent}
      />
    </PageShell>
  );
};

export default AgentsPage;
