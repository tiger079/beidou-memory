import { useMemo, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  API_CHANNELS,
  API_CHANNEL_LABELS,
  API_KEY_STATUS_LABELS,
  type AgentRecord,
  type ApiCallLog,
  type ApiCallLogList,
  type ApiChannel,
  type ApiKeyListResponse,
  type ApiKeyRecord,
  type CreateApiKeyResult,
} from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  createApiKey,
  disableApiKey,
  listApiCallLogs,
  listApiKeys,
} from '@client/src/api/memory/v193';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';

/** 接入凭证 label 上限，与后端 api-keys.service 的 LABEL_MAX 对齐 */
const LABEL_MAX = 100;
const LOG_PAGE_SIZE = 20;
const ALL_CHANNELS = 'all';

type ChannelFilter = ApiChannel | 'all';

const isChannelFilter = (value: string): value is ChannelFilter =>
  value === ALL_CHANNELS || (API_CHANNELS as readonly string[]).includes(value);

const KEY_CELL_COUNT = 7;
const LOG_CELL_COUNT = 7;

const keyStatusClass = (status: string): string =>
  status === 'disabled'
    ? 'border-border text-muted-foreground'
    : 'border-transparent bg-success/15 text-success';

const SectionShell = ({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-medium text-foreground">{title}</h2>
        <p className="mt-1 break-words text-xs text-muted-foreground">{description}</p>
      </div>
      {actions}
    </div>
    <div className="mt-3">{children}</div>
  </section>
);

const TableSkeletonRows = ({ cols, rows }: { cols: number; rows: number }) => (
  <>
    {Array.from({ length: rows }).map((_, rowIndex: number) => (
      <tr key={rowIndex} className="border-b border-border/60 last:border-0">
        {Array.from({ length: cols }).map((__, colIndex: number) => (
          <td key={colIndex} className="py-2.5 pr-3">
            <Skeleton className="h-4 w-full" />
          </td>
        ))}
      </tr>
    ))}
  </>
);

const EmptyRow = ({ cols, children }: { cols: number; children: ReactNode }) => (
  <tr className="border-0">
    <td colSpan={cols} className="px-4 py-8 text-center text-xs text-muted-foreground">
      {children}
    </td>
  </tr>
);

const ErrorRow = ({
  cols,
  message,
  onRetry,
}: {
  cols: number;
  message: string;
  onRetry: () => void;
}) => (
  <tr className="border-0">
    <td colSpan={cols} className="px-4 py-6 text-center">
      <span className="break-words text-xs text-destructive">{message}</span>
      <Button variant="outline" size="sm" className="ml-3" onClick={onRetry}>
        重试
      </Button>
    </td>
  </tr>
);

interface AgentPanelProps {
  agent: AgentRecord | null;
}

/** 接入凭证：按智能体列 Key，签发只回一次明文，禁用幂等 */
const ApiKeysPanel = ({ agent }: AgentPanelProps) => {
  const queryClient = useQueryClient();
  const [signOpen, setSignOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [disableTarget, setDisableTarget] = useState<ApiKeyRecord | null>(null);

  const agentId: string = agent?.id ?? '';
  const bankId: string = agent?.bankId ?? '';

  const keysQuery = useQuery<ApiKeyListResponse>({
    queryKey: ['api-keys', bankId, agentId],
    enabled: agent !== null,
    queryFn: () => listApiKeys({ agentId, bankId }),
  });

  const signMutation = useMutation<CreateApiKeyResult, Error, string>({
    mutationFn: (value: string) => createApiKey({ agentId, label: value }),
    retry: false,
    onSuccess: (result: CreateApiKeyResult) => {
      setPlaintext(result.plaintext);
      setCopied(false);
      setLabel('');
      setLabelError(null);
      void queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      void queryClient.invalidateQueries({ queryKey: ['api-call-logs'] });
    },
  });

  const disableMutation = useMutation<{ record: ApiKeyRecord }, Error, string>({
    mutationFn: (id: string) => disableApiKey(id),
    retry: false,
    onSuccess: () => {
      toast.success('凭证已禁用，持有方下一次调用即失效。');
      setDisableTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });

  const rows: ApiKeyRecord[] = keysQuery.data?.items ?? [];
  const envManaged: boolean = keysQuery.data?.managedBy === 'env';

  const resetSignState = (): void => {
    setLabel('');
    setLabelError(null);
    setPlaintext(null);
    setCopied(false);
    signMutation.reset();
  };

  const handleSignOpenChange = (open: boolean): void => {
    setSignOpen(open);
    if (!open) resetSignState();
  };

  const handleSignSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed: string = label.trim();
    if (trimmed.length === 0) {
      setLabelError('凭证名称必填（1-100 个字符）。');
      return;
    }
    if (trimmed.length > LABEL_MAX) {
      setLabelError(`凭证名称不能超过 ${LABEL_MAX} 个字符。`);
      return;
    }
    setLabelError(null);
    signMutation.mutate(trimmed);
  };

  const handleCopyPlaintext = async (): Promise<void> => {
    if (plaintext === null) return;
    try {
      await navigator.clipboard.writeText(plaintext);
      setCopied(true);
      toast.success('凭证已复制，请保存到安全位置。');
    } catch (err: unknown) {
      logger.error('复制凭证明文失败', err);
      toast.error('复制失败：浏览器未授权剪贴板，请手动选中文本复制。');
    }
  };

  const handleDisableConfirm = (): void => {
    if (disableTarget === null) return;
    disableMutation.mutate(disableTarget.id);
  };

  const renderKeyRows = (): ReactNode => {
    if (agent === null) {
      return (
        <EmptyRow cols={KEY_CELL_COUNT}>
          还没有注册智能体：凭证按智能体签发，先在「智能体」页注册一个并绑定记忆库。
        </EmptyRow>
      );
    }
    if (keysQuery.isPending) return <TableSkeletonRows cols={KEY_CELL_COUNT} rows={3} />;
    if (keysQuery.isError) {
      return (
        <ErrorRow
          cols={KEY_CELL_COUNT}
          message={getErrorMessage(keysQuery.error, '凭证列表加载失败。')}
          onRetry={() => {
            void keysQuery.refetch();
          }}
        />
      );
    }
    if (rows.length === 0) {
      return (
        <EmptyRow cols={KEY_CELL_COUNT}>
          {agent.agentName} 还没有凭证，点右上「签发凭证」生成第一枚。
        </EmptyRow>
      );
    }
    return rows.map((record: ApiKeyRecord) => {
      const disabledAlready: boolean = record.status === 'disabled';
      return (
        <tr key={record.id} className="border-b border-border/60 last:border-0">
          <td className="min-w-[160px] py-2.5 pl-4 pr-3">
            <span className="break-words text-sm text-foreground">{record.label}</span>
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3">
            <span className="font-mono text-xs text-muted-foreground">{record.prefix}…</span>
          </td>
          <td className="py-2.5 pr-3">
            <Badge variant="outline" className={keyStatusClass(record.status)}>
              {API_KEY_STATUS_LABELS[record.status]}
            </Badge>
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-foreground/90">
            {record.calls24h}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
            {record.lastUsedAt ? formatDateTime(record.lastUsedAt) : '从未使用'}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
            {formatDateTime(record.createdAt)}
          </td>
          <td className="py-2.5 pl-3 pr-4 text-right">
            <Button
              variant="outline"
              size="sm"
              disabled={disabledAlready || disableMutation.isPending}
              title={disabledAlready ? '该凭证已禁用' : '禁用后持有方立即失效'}
              onClick={() => {
                disableMutation.reset();
                setDisableTarget(record);
              }}
            >
              禁用
            </Button>
          </td>
        </tr>
      );
    });
  };

  return (
    <SectionShell
      title="接入凭证"
      description={`按智能体签发库内 Key：明文只在签发那一刻出现一次，列表只保留前缀。${
        agent ? `当前智能体 ${agent.agentName}。` : ''
      }`}
      actions={
        <Button
          size="sm"
          className="gap-1"
          disabled={agent === null || envManaged}
          onClick={() => setSignOpen(true)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          签发凭证
        </Button>
      }
    >
      {envManaged && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="break-words">
            当前部署的凭证由环境变量（OPENAPI_API_KEYS）管理，库内签发未启用，列表可能为空。
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
              {['名称', '前缀', '状态', '24h 调用', '最近使用', '创建时间', '操作'].map(
                (heading: string) => (
                  <th key={heading} scope="col" className="py-2.5 pl-4 pr-3 font-medium last:pr-4">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>{renderKeyRows()}</tbody>
        </table>
      </div>

      <Dialog open={signOpen} onOpenChange={handleSignOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>签发接入凭证</DialogTitle>
            <DialogDescription>
              凭证绑定当前所选智能体{agent ? `（${agent.agentName}）` : ''}，签发后只能看到一次明文。
            </DialogDescription>
          </DialogHeader>

          {plaintext === null ? (
            <form onSubmit={handleSignSubmit} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="api-key-label">凭证名称</Label>
                <Input
                  id="api-key-label"
                  value={label}
                  maxLength={LABEL_MAX}
                  autoFocus
                  placeholder="例如：防火墙日志分析专家 · 生产"
                  aria-invalid={labelError !== null}
                  onChange={(event) => {
                    setLabel(event.target.value);
                    if (labelError !== null) setLabelError(null);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  1-100 个字符，用于区分同一智能体的多枚凭证。
                </p>
                {labelError !== null && (
                  <p className="text-xs text-destructive">{labelError}</p>
                )}
              </div>
              {signMutation.isError && (
                <p className="break-words text-xs text-destructive">
                  {getErrorMessage(signMutation.error, '签发失败，请稍后重试。')}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleSignOpenChange(false)}
                >
                  取消
                </Button>
                <Button type="submit" disabled={signMutation.isPending}>
                  {signMutation.isPending ? '签发中…' : '签发'}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="break-words">
                  关闭后无法再查看这串明文：服务端只保存哈希。请立即复制并保存到安全位置。
                </span>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <div className="text-xs font-medium text-muted-foreground">凭证明文（仅此一次）</div>
                <p className="mt-1 break-all font-mono text-xs text-foreground">{plaintext}</p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => handleSignOpenChange(false)}>
                  我已保存，关闭
                </Button>
                <Button type="button" className="gap-1" onClick={() => void handleCopyPlaintext()}>
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  复制凭证
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={disableTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDisableTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>禁用这枚凭证？</AlertDialogTitle>
            <AlertDialogDescription>
              {disableTarget
                ? `${disableTarget.label}（${disableTarget.prefix}…）禁用后立即失效，持有方下一次调用会被拒绝；禁用不可撤销，只能重新签发。`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {disableMutation.isError && (
            <p className="break-words text-xs text-destructive">
              {getErrorMessage(disableMutation.error, '禁用失败，请稍后重试。')}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={disableMutation.isPending}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                // 阻止 Action 默认关窗：失败时要把后端文案留在弹窗里
                event.preventDefault();
                handleDisableConfirm();
              }}
            >
              {disableMutation.isPending ? '禁用中…' : '确认禁用'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionShell>
  );
};

const statusClass = (status: string): string => {
  if (status === 'ok') return 'border-transparent bg-success/15 text-success';
  if (status === 'failed') return 'border-transparent bg-destructive/15 text-destructive';
  return 'border-border text-muted-foreground';
};

/** 最近调用记录：通道筛选 + 分页 + 24h 通道分布 */
const ApiCallLogsPanel = ({ agent }: AgentPanelProps) => {
  const [channel, setChannel] = useState<ChannelFilter>(ALL_CHANNELS);
  const [page, setPage] = useState(1);

  const bankId: string = agent?.bankId ?? '';

  const logsQuery = useQuery<ApiCallLogList>({
    queryKey: ['api-call-logs', bankId, channel, page],
    enabled: agent !== null,
    queryFn: () =>
      listApiCallLogs({
        bankId,
        channel: channel === ALL_CHANNELS ? undefined : channel,
        page,
        pageSize: LOG_PAGE_SIZE,
      }),
  });

  const data: ApiCallLogList | undefined = logsQuery.data;
  const items: ApiCallLog[] = data?.items ?? [];
  const byChannel: Record<string, number> = data?.byChannel ?? {};
  const total24h: number = API_CHANNELS.reduce(
    (sum: number, item: ApiChannel) => sum + (byChannel[item] ?? 0),
    0,
  );
  const total: number = data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / LOG_PAGE_SIZE));
  const currentPage: number = Math.min(page, totalPages);
  const filterActive: boolean = channel !== ALL_CHANNELS;

  const renderLogRows = (): ReactNode => {
    if (agent === null) {
      return (
        <EmptyRow cols={LOG_CELL_COUNT}>
          没有可用的智能体与记忆库：调用记录按库聚合，注册智能体后再回来查看。
        </EmptyRow>
      );
    }
    if (logsQuery.isPending) return <TableSkeletonRows cols={LOG_CELL_COUNT} rows={5} />;
    if (logsQuery.isError) {
      return (
        <ErrorRow
          cols={LOG_CELL_COUNT}
          message={getErrorMessage(logsQuery.error, '调用记录加载失败。')}
          onRetry={() => {
            void logsQuery.refetch();
          }}
        />
      );
    }
    if (items.length === 0) {
      return (
        <EmptyRow cols={LOG_CELL_COUNT}>
          {filterActive
            ? '当前通道筛选没有命中调用记录，切换「全部通道」可看完整列表。'
            : '还没有调用记录：接入方通过 OpenAPI 或 MCP 调用一次后即时出现在这里。'}
        </EmptyRow>
      );
    }
    return items.map((log: ApiCallLog) => (
      <tr key={log.id} className="border-b border-border/60 last:border-0">
        <td className="whitespace-nowrap py-2.5 pl-4 pr-3 font-mono text-xs text-muted-foreground">
          {formatDateTime(log.createdAt)}
        </td>
        <td className="py-2.5 pr-3">
          <Badge variant="outline" className="border-border text-foreground/90">
            {API_CHANNEL_LABELS[log.channel]}
          </Badge>
        </td>
        <td className="min-w-[160px] py-2.5 pr-3">
          <span className="break-all font-mono text-xs text-foreground">{log.operation}</span>
        </td>
        <td className="py-2.5 pr-3">
          <Badge variant="outline" className={statusClass(log.status)}>
            {log.status}
          </Badge>
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-foreground/90">
          {log.latencyMs} ms
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
          {log.keyPrefix ? `${log.keyPrefix}…` : '—'}
        </td>
        <td className="min-w-[140px] py-2.5 pl-3 pr-4">
          <span className="break-words text-xs text-foreground/90">{log.agentName ?? '—'}</span>
        </td>
      </tr>
    ));
  };

  return (
    <SectionShell
      title="最近调用记录"
      description="按记忆库汇总 OpenAPI / MCP / 控制台调用：每次调用一行，不记正文与密钥。"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {agent !== null && logsQuery.isPending && <Skeleton className="h-5 w-40" />}
          {agent !== null && !logsQuery.isPending && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">近 24 小时</span>
              {API_CHANNELS.map((item: ApiChannel) => (
                <Badge
                  key={item}
                  variant="outline"
                  className="gap-1 border-border text-xs text-foreground/90"
                >
                  {API_CHANNEL_LABELS[item]}
                  <span className="font-mono tabular-nums">{byChannel[item] ?? 0}</span>
                </Badge>
              ))}
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                合计 {total24h}
              </span>
            </div>
          )}
          <Select
            value={channel}
            onValueChange={(value: string) => {
              if (!isChannelFilter(value)) return;
              setChannel(value);
              setPage(1);
            }}
          >
            <SelectTrigger size="sm" className="min-w-[150px]" aria-label="按通道筛选调用记录">
              <SelectValue placeholder="全部通道" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CHANNELS}>全部通道</SelectItem>
              {API_CHANNELS.map((item: ApiChannel) => (
                <SelectItem key={item} value={item}>
                  {API_CHANNEL_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
              {[
                '时间',
                '通道',
                '操作',
                '状态',
                '耗时',
                '凭证前缀',
                '智能体',
              ].map((heading: string) => (
                <th key={heading} scope="col" className="py-2.5 pl-4 pr-3 font-medium last:pr-4">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{renderLogRows()}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <span className="font-mono tabular-nums">
          {agent === null ? '—' : `共 ${total} 条`}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage <= 1 || logsQuery.isFetching}
            onClick={() => setPage(currentPage - 1)}
          >
            上一页
          </Button>
          <span className="font-mono tabular-nums">
            {currentPage}/{totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage >= totalPages || logsQuery.isFetching}
            onClick={() => setPage(currentPage + 1)}
          >
            下一页
          </Button>
        </div>
      </div>
    </SectionShell>
  );
};

interface AccessCredentialSectionsProps {
  agents: AgentRecord[];
}

/**
 * 接入页的两个新区块：接入凭证 + 最近调用记录。
 * 两者共用一个页面级智能体选择（智能体决定记忆库），凭证按该智能体过滤。
 */
const AccessCredentialSections = ({ agents }: AccessCredentialSectionsProps) => {
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');

  const activeAgent: AgentRecord | null = useMemo<AgentRecord | null>(() => {
    if (agents.length === 0) return null;
    const matched = agents.find((item: AgentRecord) => item.id === selectedAgentId);
    return matched ?? agents[0] ?? null;
  }, [agents, selectedAgentId]);

  return (
    <div className="flex flex-col gap-4">
      {agents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">智能体</span>
          <Select
            value={activeAgent?.id ?? ''}
            onValueChange={(value: string) => setSelectedAgentId(value)}
          >
            <SelectTrigger size="sm" className="min-w-[220px]" aria-label="选择智能体">
              <SelectValue placeholder="选择智能体" />
            </SelectTrigger>
            <SelectContent>
              {agents.map((item: AgentRecord) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.agentName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">
            下面两个区块都跟随这个选择：凭证按智能体签发，调用记录按它所在的记忆库汇总。
          </span>
        </div>
      )}

      <ApiKeysPanel key={`keys-${activeAgent?.id ?? 'none'}`} agent={activeAgent} />
      <ApiCallLogsPanel key={`logs-${activeAgent?.id ?? 'none'}`} agent={activeAgent} />
    </div>
  );
};

export default AccessCredentialSections;
