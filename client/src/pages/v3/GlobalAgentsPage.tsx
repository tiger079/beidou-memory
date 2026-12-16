import { useMemo, useState } from 'react';
import type { ComponentProps, KeyboardEvent, MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bot, KeyRound, Power, Search, Trash2 } from 'lucide-react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  AccessCard,
  AgentRecord,
  AgentStatus,
  BankListItem,
  BankUsage,
  CreateAgentReq,
  GlobalOverview,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import DangerAction from '@client/src/components/memory/DangerAction';
import { bankHref } from '@client/src/components/memory/bank-views';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  createAgent,
  deleteAgent,
  getAccessCard,
  listAgents,
  updateAgentStatus,
} from '@client/src/api/memory/agents';
import { listBanks } from '@client/src/api/memory/banks';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Table, TableColumnsType } from '@client/src/platform/table';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import AgentRegisterForm from '@client/src/pages/memory/agents/AgentRegisterForm';
import AccessCardDialog from '@client/src/pages/memory/agents/AccessCardDialog';
import {
  AGENT_CHANNEL_LABEL_KEYS,
  DEFAULT_FORM_VALUES,
  createAgentFormSchema,
  type AgentFormData,
} from '@client/src/pages/memory/agents/agent-constants';

const AGENTS_QUERY_KEY = ['memory', 'agents'] as const;
const AGENT_BANKS_QUERY_KEY = ['v3-agents', 'banks'] as const;
const SKELETON_COUNT = 6;

interface StatusMeta {
  label: string;
  dot: string;
  text: string;
}

/** 真实状态枚举：active / pending / disabled，文案与颜色都从这里出 */
const STATUS_META: Record<AgentStatus, StatusMeta> = {
  active: { label: '运行中', dot: 'bg-success', text: 'text-success' },
  pending: { label: '待启用', dot: 'bg-warning', text: 'text-warning' },
  disabled: { label: '已停用', dot: 'bg-muted-foreground', text: 'text-muted-foreground' },
};

interface ClickableAgentRowProps extends ComponentProps<'tr'> {
  'data-row-key'?: string;
  agent: AgentRecord | undefined;
}

const ClickableAgentRow = ({ agent, children, ...rest }: ClickableAgentRowProps) => {
  const navigate = useNavigate();
  const activate = (): void => {
    if (!agent) return;
    navigate(bankHref(agent.bankId, 'home'));
  };
  const handleClick = (event: MouseEvent<HTMLTableRowElement>): void => {
    const target: HTMLElement = event.target as HTMLElement;
    if (target.closest('[data-row-action], a, button')) return;
    activate();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLTableRowElement>): void => {
    if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
    event.preventDefault();
    activate();
  };

  return (
    <tr
      {...rest}
      className={`${rest.className ?? ''} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60`}
      tabIndex={agent ? 0 : undefined}
      role={agent ? 'link' : undefined}
      aria-label={agent ? `打开记忆库 ${agent.agentName}` : undefined}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </tr>
  );
};

const AgentCardSkeleton = () => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-4 w-16" />
    </div>
    <div className="mt-4 space-y-2">
      <Skeleton className="h-3.5 w-2/3" />
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="h-3.5 w-3/5" />
    </div>
    <div className="mt-5 flex gap-2">
      <Skeleton className="h-8 w-20" />
      <Skeleton className="h-8 w-20" />
      <Skeleton className="h-8 w-16" />
    </div>
  </div>
);

const ErrorPanel = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
    <span className="min-w-0 break-words text-destructive">{message}</span>
    <Button variant="outline" size="sm" onClick={onRetry}>
      重试
    </Button>
  </div>
);

const GlobalAgentsPage = () => {
  const { t } = useTranslation('agents');
  const { refresh: refreshBanks } = useBanks();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [registerOpen, setRegisterOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [card, setCard] = useState<AccessCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);

  const formSchema = useMemo(() => createAgentFormSchema(t), [t]);
  const form = useForm<AgentFormData>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  });

  const agentsQuery = useQuery<AgentRecord[]>({
    queryKey: AGENTS_QUERY_KEY,
    queryFn: listAgents,
  });
  const banksQuery = useQuery<BankListItem[]>({
    queryKey: AGENT_BANKS_QUERY_KEY,
    queryFn: listBanks,
  });
  const overviewQuery = useQuery<GlobalOverview>({
    queryKey: ['v3-agents', 'overview'],
    queryFn: () => getGlobalOverview(),
  });

  const agents: AgentRecord[] = agentsQuery.data ?? [];
  const banks: BankListItem[] = banksQuery.data ?? [];

  const bankNameById = useMemo(() => {
    const map = new Map<string, string>();
    banks.forEach((bank: BankListItem) => map.set(bank.id, bank.name));
    return map;
  }, [banks]);

  const usageByBank = useMemo(() => {
    const map = new Map<string, BankUsage>();
    (overviewQuery.data?.banks ?? []).forEach((row: BankUsage) =>
      map.set(row.bankId, row),
    );
    return map;
  }, [overviewQuery.data]);

  const filtered = useMemo(() => {
    const keyword: string = query.trim().toLowerCase();
    return agents.filter((agent: AgentRecord) => {
      if (statusFilter !== 'all' && agent.status !== statusFilter) return false;
      if (keyword.length === 0) return true;
      const bankName: string = bankNameById.get(agent.bankId) ?? '';
      return (
        agent.agentName.toLowerCase().includes(keyword) ||
        bankName.toLowerCase().includes(keyword) ||
        agent.id.toLowerCase().includes(keyword) ||
        agent.bankId.toLowerCase().includes(keyword)
      );
    });
  }, [agents, bankNameById, query, statusFilter]);

  const compact = (value: number): string =>
    new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(
      value,
    );

  const agentByKey = useMemo(() => {
    const map = new Map<string, AgentRecord>();
    agents.forEach((agent: AgentRecord) => map.set(agent.id, agent));
    return map;
  }, [agents]);

  const tableComponents = useMemo(
    () => ({
      body: {
        row: (props: ClickableAgentRowProps) => {
          const key: string | undefined = props['data-row-key'];
          return (
            <ClickableAgentRow
              {...props}
              agent={key === undefined ? undefined : agentByKey.get(key)}
            />
          );
        },
      },
    }),
    [agentByKey],
  );

  const columns: TableColumnsType<AgentRecord> = [
    {
      title: '智能体',
      key: 'agent',
      width: 160,
      render: (_value: unknown, agent: AgentRecord) => (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-foreground">{agent.agentName}</div>
          <div className="truncate font-mono text-xs text-muted-foreground">
            {agent.id} · {agent.agentType}
          </div>
        </div>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 64,
      className: 'whitespace-nowrap',
      render: (_value: unknown, agent: AgentRecord) => {
        const status: StatusMeta = STATUS_META[agent.status];
        return (
          <span className="flex items-center gap-1.5 text-xs font-medium">
            <span className={`h-2 w-2 rounded-full ${status.dot}`} aria-hidden />
            <span className={status.text}>{status.label}</span>
          </span>
        );
      },
    },
    {
      title: '记忆库',
      key: 'bank',
      width: 150,
      render: (_value: unknown, agent: AgentRecord) => (
        <div className="min-w-0">
          <Link
            to={bankHref(agent.bankId, 'home')}
            className="block truncate text-sm text-foreground hover:text-primary"
          >
            {bankNameById.get(agent.bankId) ?? '库名不可用'}
          </Link>
          <span className="block truncate font-mono text-xs text-muted-foreground">
            {agent.bankId}
          </span>
        </div>
      ),
    },
    {
      title: '主通道',
      key: 'channel',
      width: 100,
      className: 'whitespace-nowrap',
      render: (_value: unknown, agent: AgentRecord) => (
        <div className="whitespace-nowrap text-xs">
          <div className="text-foreground/90">{t(AGENT_CHANNEL_LABEL_KEYS[agent.channel])}</div>
          <div className="font-mono text-muted-foreground">{agent.channel}</div>
        </div>
      ),
    },
    {
      title: '记忆量',
      key: 'memories',
      width: 70,
      align: 'right',
      className: 'whitespace-nowrap',
      render: (_value: unknown, agent: AgentRecord) => {
        const usage: BankUsage | undefined = usageByBank.get(agent.bankId);
        const total: number = usage
          ? usage.facts + usage.experiences + usage.observations + usage.mentalModels
          : 0;
        return (
          <span className="font-mono text-sm tabular-nums text-foreground">
            {usage ? compact(total) : '—'}
          </span>
        );
      },
    },
    {
      title: '实体',
      key: 'entities',
      width: 56,
      align: 'right',
      className: 'whitespace-nowrap',
      render: (_value: unknown, agent: AgentRecord) => {
        const usage: BankUsage | undefined = usageByBank.get(agent.bankId);
        return (
          <span className="font-mono text-sm tabular-nums text-muted-foreground">
            {usage ? compact(usage.entities) : '—'}
          </span>
        );
      },
    },
    {
      title: '最近活动',
      key: 'lastWrite',
      width: 120,
      className: 'whitespace-nowrap',
      render: (_value: unknown, agent: AgentRecord) => {
        const usage: BankUsage | undefined = usageByBank.get(agent.bankId);
        const last: string | null = usage?.lastWriteAt ?? null;
        return (
          <span className="font-mono text-xs text-muted-foreground">
            {last ? formatDateTime(last) : formatDateTime(agent.onboardedAt)}
          </span>
        );
      },
    },
    {
      title: '操作',
      key: 'actions',
      width: 340,
      render: (_value: unknown, agent: AgentRecord) => (
        <div
          className="flex items-center gap-0.5 whitespace-nowrap"
          data-row-action
          onClick={(event) => event.stopPropagation()}
        >
          <Button variant="ghost" size="sm" className="gap-1 px-1.5" asChild>
            <Link
              to={bankHref(agent.bankId, 'home')}
              aria-label={`打开记忆库 ${agent.agentName}`}
            >
              <ArrowUpRight className="h-4 w-4" aria-hidden />
              打开库
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 px-1.5"
            aria-label={`查看接入卡：${agent.agentName}`}
            onClick={() => void openAccessCard(agent)}
          >
            <KeyRound className="h-4 w-4" aria-hidden />
            接入卡
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 px-1.5"
            aria-label={`${agent.status === 'active' ? '停用' : '启用'}智能体 ${agent.agentName}`}
            disabled={togglingId === agent.id}
            onClick={() => handleToggleStatus(agent)}
          >
            <Power className="h-4 w-4" aria-hidden />
            {agent.status === 'active' ? '停用' : '启用'}
          </Button>
          <DangerAction
            title={`删除智能体：${agent.agentName}`}
            impact={
              <>
                <p>
                  将删除智能体「{agent.agentName}」，并级联删除记忆库「{agent.bankId}」中的全部事实、经验、观察、心智模型、链接与审计记录。
                </p>
                <p className="font-medium text-destructive">
                  删除后数据无法恢复，也无法只删智能体而保留记忆库。
                </p>
              </>
            }
            confirm={{
              kind: 'typeName',
              expected: agent.agentName,
              prompt: '请输入智能体名称以确认',
              mismatch: '与智能体名称不一致，无法执行。',
            }}
            confirmLabel="删除智能体及其记忆库"
            cancelLabel="取消"
            busyLabel="删除中…"
            errorFallback="删除失败，请稍后重试。"
            triggerLabel="删除"
            triggerIcon={<Trash2 className="h-4 w-4" aria-hidden />}
            triggerSize="sm"
            triggerDisabled={agent.status !== 'disabled'}
            triggerTitle="仅停用状态的智能体可删除，请先停用"
            onConfirm={async (): Promise<void> => {
              await deleteMutation.mutateAsync(agent);
            }}
          />
        </div>
      ),
    },
  ];

  const invalidateAll = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: AGENT_BANKS_QUERY_KEY }),
      refreshBanks(),
    ]);
  };

  const registerMutation = useMutation({
    mutationFn: (req: CreateAgentReq): Promise<AgentRecord> => createAgent(req),
    retry: false,
    onSuccess: async () => {
      toast.success('智能体已注册');
      form.reset(DEFAULT_FORM_VALUES);
      setRegisterOpen(false);
      await invalidateAll();
    },
    onError: (err: unknown) => {
      logger.error('注册智能体失败', err);
      toast.error(getErrorMessage(err, '注册智能体失败'));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (record: AgentRecord): Promise<AgentStatus> => {
      const nextStatus: AgentStatus = record.status === 'active' ? 'disabled' : 'active';
      await updateAgentStatus(record.id, nextStatus);
      return nextStatus;
    },
    retry: false,
    onSuccess: async (status: AgentStatus) => {
      toast.success(status === 'active' ? '智能体已启用' : '智能体已停用');
      await invalidateAll();
    },
    onError: (err: unknown) => {
      logger.error('更新智能体状态失败', err);
      toast.error(getErrorMessage(err, '状态更新失败'));
    },
    onSettled: () => setTogglingId(null),
  });

  const deleteMutation = useMutation({
    mutationFn: (record: AgentRecord): Promise<{ id: string }> => deleteAgent(record.id),
    retry: false,
    onSuccess: async (_res: { id: string }, record: AgentRecord) => {
      toast.success(`已删除智能体「${record.agentName}」及其记忆库`);
      await invalidateAll();
    },
    onError: (err: unknown) => {
      // 失败原因由 DangerAction 在弹窗内展示（含重试）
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

  const openAccessCard = async (record: AgentRecord): Promise<void> => {
    setCardOpen(true);
    setCard(null);
    setCardError(null);
    setCardLoading(true);
    try {
      const cardData: AccessCard = await getAccessCard(record.id);
      setCard(cardData);
    } catch (err) {
      logger.error('加载接入卡失败', err);
      setCardError(getErrorMessage(err, '接入卡加载失败'));
    } finally {
      setCardLoading(false);
    }
  };

  const copyText = async (text: string, successMessage: string): Promise<void> => {
    try {
      if (!navigator.clipboard) {
        throw new Error('当前浏览器不支持剪贴板');
      }
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch (err) {
      logger.error('复制失败', err);
      toast.error('复制失败');
    }
  };

  const listError: string | null = agentsQuery.isError
    ? getErrorMessage(agentsQuery.error, '智能体列表加载失败')
    : null;

  const registerButton = (
    <Button size="sm" onClick={() => setRegisterOpen(true)}>
      注册智能体
    </Button>
  );

  return (
    <PageShell
      title="智能体"
      description="一个智能体对应一个记忆库（1:1），在这里注册、看接入、停用或删除"
      icon={Bot}
      actions={registerButton}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索智能体名 / ID / 记忆库名"
            aria-label="搜索智能体"
            className="pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[140px]" aria-label="按状态筛选">
            <SelectValue placeholder="全部状态" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="active">运行中</SelectItem>
            <SelectItem value="pending">待启用</SelectItem>
            <SelectItem value="disabled">已停用</SelectItem>
          </SelectContent>
        </Select>
        <span className="font-mono text-xs text-muted-foreground">
          {filtered.length} / {agents.length}
        </span>
      </div>

      {listError ? (
        <ErrorPanel
          message={listError}
          onRetry={() => void agentsQuery.refetch()}
        />
      ) : (
        <div className="bd-card overflow-hidden rounded-2xl border border-border bg-card">
          <Table<AgentRecord>
            rowKey="id"
            columns={columns}
            dataSource={filtered}
            loading={agentsQuery.isPending || overviewQuery.isPending}
            pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: false }}
            tableLayout="fixed"
            scroll={{ x: 1060 }}
            components={tableComponents}
            locale={{
              emptyText:
                agents.length === 0
                  ? '还没有智能体：注册后会自动创建并绑定一个记忆库'
                  : '没有匹配的智能体',
            }}
          />
        </div>
      )}

      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>注册智能体</DialogTitle>
            <DialogDescription>
              注册后自动创建并绑定一个记忆库（1:1），库名与智能体同名。
            </DialogDescription>
          </DialogHeader>
          <AgentRegisterForm
            form={form}
            submitting={registerMutation.isPending}
            onSubmit={onSubmit}
          />
        </DialogContent>
      </Dialog>

      <AccessCardDialog
        open={cardOpen}
        onOpenChange={setCardOpen}
        card={card}
        loading={cardLoading}
        error={cardError}
        onCopy={(text: string, successMessage: string) => void copyText(text, successMessage)}
        onCardUpdate={(updated: AccessCard) => {
          setCard(updated);
          void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
        }}
      />

    </PageShell>
  );
};

export default GlobalAgentsPage;
