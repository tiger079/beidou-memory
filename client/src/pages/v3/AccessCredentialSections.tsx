import { useMemo, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Plus, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  API_CHANNELS,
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
}) => {
  const { t } = useTranslation('access');
  return (
    <tr className="border-0">
      <td colSpan={cols} className="px-4 py-6 text-center">
        <span className="break-words text-xs text-destructive">{message}</span>
        <Button variant="outline" size="sm" className="ml-3" onClick={onRetry}>
          {t('actions.retry')}
        </Button>
      </td>
    </tr>
  );
};

interface AgentPanelProps {
  agent: AgentRecord | null;
}

/** 接入凭证：按智能体列 Key，签发只回一次明文，禁用幂等 */
const ApiKeysPanel = ({ agent }: AgentPanelProps) => {
  const { t } = useTranslation('access');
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
      toast.success(t('toast.keyDisabled'));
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
      setLabelError(t('signDialog.labelRequired'));
      return;
    }
    if (trimmed.length > LABEL_MAX) {
      setLabelError(t('signDialog.labelTooLong', { max: LABEL_MAX }));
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
      toast.success(t('toast.plaintextCopied'));
    } catch (err: unknown) {
      logger.error('复制凭证明文失败', err);
      toast.error(t('toast.plaintextCopyFailed'));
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
          {t('keys.emptyNoAgent')}
        </EmptyRow>
      );
    }
    if (keysQuery.isPending) return <TableSkeletonRows cols={KEY_CELL_COUNT} rows={3} />;
    if (keysQuery.isError) {
      return (
        <ErrorRow
          cols={KEY_CELL_COUNT}
          message={getErrorMessage(keysQuery.error, t('error.keysLoadFailed'))}
          onRetry={() => {
            void keysQuery.refetch();
          }}
        />
      );
    }
    if (rows.length === 0) {
      return (
        <EmptyRow cols={KEY_CELL_COUNT}>
          {t('keys.empty', { name: agent.agentName })}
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
              {record.status === 'disabled' ? t('keyStatus.disabled') : t('keyStatus.active')}
            </Badge>
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-foreground/90">
            {record.calls24h}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
            {record.lastUsedAt ? formatDateTime(record.lastUsedAt) : t('keys.neverUsed')}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
            {formatDateTime(record.createdAt)}
          </td>
          <td className="py-2.5 pl-3 pr-4 text-right">
            <Button
              variant="outline"
              size="sm"
              disabled={disabledAlready || disableMutation.isPending}
              title={disabledAlready ? t('keys.disabledTitle') : t('keys.disableHint')}
              onClick={() => {
                disableMutation.reset();
                setDisableTarget(record);
              }}
            >
              {t('actions.disable')}
            </Button>
          </td>
        </tr>
      );
    });
  };

  return (
    <SectionShell
      title={t('keys.title')}
      description={t('keys.description', {
        current: agent ? t('keys.descriptionCurrent', { name: agent.agentName }) : '',
      })}
      actions={
        <Button
          size="sm"
          className="gap-1"
          disabled={agent === null || envManaged}
          onClick={() => setSignOpen(true)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('keys.sign')}
        </Button>
      }
    >
      {envManaged && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="break-words">
            {t('keys.envManaged')}
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
              {[
                t('keys.cols.name'),
                t('keys.cols.prefix'),
                t('keys.cols.status'),
                t('keys.cols.calls24h'),
                t('keys.cols.lastUsed'),
                t('keys.cols.createdAt'),
                t('keys.cols.actions'),
              ].map(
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
            <DialogTitle>{t('signDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('signDialog.description', {
                agent: agent ? t('signDialog.agent', { name: agent.agentName }) : '',
              })}
            </DialogDescription>
          </DialogHeader>

          {plaintext === null ? (
            <form onSubmit={handleSignSubmit} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="api-key-label">{t('signDialog.label')}</Label>
                <Input
                  id="api-key-label"
                  value={label}
                  maxLength={LABEL_MAX}
                  autoFocus
                  placeholder={t('signDialog.labelPlaceholder')}
                  aria-invalid={labelError !== null}
                  onChange={(event) => {
                    setLabel(event.target.value);
                    if (labelError !== null) setLabelError(null);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {t('signDialog.labelHint')}
                </p>
                {labelError !== null && (
                  <p className="text-xs text-destructive">{labelError}</p>
                )}
              </div>
              {signMutation.isError && (
                <p className="break-words text-xs text-destructive">
                  {getErrorMessage(signMutation.error, t('signDialog.signFailed'))}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleSignOpenChange(false)}
                >
                  {t('actions.cancel')}
                </Button>
                <Button type="submit" disabled={signMutation.isPending}>
                  {signMutation.isPending ? t('signDialog.signing') : t('signDialog.submit')}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="break-words">
                  {t('signDialog.plaintextWarning')}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <div className="text-xs font-medium text-muted-foreground">{t('signDialog.plaintextLabel')}</div>
                <p className="mt-1 break-all font-mono text-xs text-foreground">{plaintext}</p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => handleSignOpenChange(false)}>
                  {t('signDialog.savedClose')}
                </Button>
                <Button type="button" className="gap-1" onClick={() => void handleCopyPlaintext()}>
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  {t('signDialog.copyKey')}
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
            <AlertDialogTitle>{t('disableDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {disableTarget
                ? t('disableDialog.description', {
                    label: disableTarget.label,
                    prefix: disableTarget.prefix,
                  })
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {disableMutation.isError && (
            <p className="break-words text-xs text-destructive">
              {getErrorMessage(disableMutation.error, t('disableDialog.failed'))}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('actions.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={disableMutation.isPending}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                // 阻止 Action 默认关窗：失败时要把后端文案留在弹窗里
                event.preventDefault();
                handleDisableConfirm();
              }}
            >
              {disableMutation.isPending ? t('disableDialog.disabling') : t('disableDialog.confirm')}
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
  const { t } = useTranslation('access');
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

  const channelLabelOf = (item: ApiChannel): string => {
    if (item === 'mcp') return t('channelLabel.mcp');
    if (item === 'console') return t('channelLabel.console');
    if (item === 'other') return t('channelLabel.other');
    return t('channelLabel.openapi');
  };

  const renderLogRows = (): ReactNode => {
    if (agent === null) {
      return (
        <EmptyRow cols={LOG_CELL_COUNT}>
          {t('logs.emptyNoAgent')}
        </EmptyRow>
      );
    }
    if (logsQuery.isPending) return <TableSkeletonRows cols={LOG_CELL_COUNT} rows={5} />;
    if (logsQuery.isError) {
      return (
        <ErrorRow
          cols={LOG_CELL_COUNT}
          message={getErrorMessage(logsQuery.error, t('error.logsLoadFailed'))}
          onRetry={() => {
            void logsQuery.refetch();
          }}
        />
      );
    }
    if (items.length === 0) {
      return (
        <EmptyRow cols={LOG_CELL_COUNT}>
          {filterActive ? t('logs.emptyFiltered') : t('logs.empty')}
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
            {channelLabelOf(log.channel)}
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
      title={t('logs.title')}
      description={t('logs.description')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {agent !== null && logsQuery.isPending && <Skeleton className="h-5 w-40" />}
          {agent !== null && !logsQuery.isPending && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">{t('logs.last24h')}</span>
              {API_CHANNELS.map((item: ApiChannel) => (
                <Badge
                  key={item}
                  variant="outline"
                  className="gap-1 border-border text-xs text-foreground/90"
                >
                  {channelLabelOf(item)}
                  <span className="font-mono tabular-nums">{byChannel[item] ?? 0}</span>
                </Badge>
              ))}
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {t('logs.total', { total: total24h })}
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
            <SelectTrigger size="sm" className="min-w-[150px]" aria-label={t('logs.filterAria')}>
              <SelectValue placeholder={t('logs.allChannels')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CHANNELS}>{t('logs.allChannels')}</SelectItem>
              {API_CHANNELS.map((item: ApiChannel) => (
                <SelectItem key={item} value={item}>
                  {channelLabelOf(item)}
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
                t('logs.cols.time'),
                t('logs.cols.channel'),
                t('logs.cols.operation'),
                t('logs.cols.status'),
                t('logs.cols.latency'),
                t('logs.cols.keyPrefix'),
                t('logs.cols.agent'),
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
          {agent === null ? '—' : t('logs.totalCount', { total })}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage <= 1 || logsQuery.isFetching}
            onClick={() => setPage(currentPage - 1)}
          >
            {t('logs.prev')}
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
            {t('logs.next')}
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
  const { t } = useTranslation('access');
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
          <span className="text-xs font-medium text-muted-foreground">{t('selector.label')}</span>
          <Select
            value={activeAgent?.id ?? ''}
            onValueChange={(value: string) => setSelectedAgentId(value)}
          >
            <SelectTrigger size="sm" className="min-w-[220px]" aria-label={t('selector.select')}>
              <SelectValue placeholder={t('selector.select')} />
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
            {t('selector.hint')}
          </span>
        </div>
      )}

      <ApiKeysPanel key={`keys-${activeAgent?.id ?? 'none'}`} agent={activeAgent} />
      <ApiCallLogsPanel key={`logs-${activeAgent?.id ?? 'none'}`} agent={activeAgent} />
    </div>
  );
};

export default AccessCredentialSections;
