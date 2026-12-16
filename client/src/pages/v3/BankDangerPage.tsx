import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, Fingerprint, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import type {
  AgentRecord,
  BankSnapshotRecord,
  ClearBankResult,
  RestoreBankSnapshotResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import DangerAction from '@client/src/components/memory/DangerAction';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { deleteAgent, listAgents } from '@client/src/api/memory/agents';
import {
  clearBank,
  deleteBank,
  listBankSnapshots,
  restoreBankSnapshot,
  snapshotBank,
} from '@client/src/api/memory/v193';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

/** 把后端返回的各表行数折叠成一句可读汇总（键是全表名，原样展示） */
const summarizeCounts = (counts: Record<string, number>): string => {
  const parts: string[] = Object.entries(counts)
    .filter((entry: [string, number]) => entry[1] > 0)
    .map((entry: [string, number]) => `${entry[0]} ${entry[1]} 行`);
  return parts.length > 0 ? parts.join('，') : '各表均无数据';
};

const totalCount = (counts: Record<string, number>): number =>
  Object.values(counts).reduce((sum: number, value: number) => sum + value, 0);

interface DeleteBankVars {
  bankId: string;
  confirmName: string;
}

const BankDangerPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedBank, selectedBankId, loading, error, refresh } = useBanks();

  const agentsQuery = useQuery<AgentRecord[]>({
    queryKey: ['memory', 'agents'],
    queryFn: listAgents,
    enabled: selectedBankId.length > 0,
    retry: false,
  });

  const boundAgent: AgentRecord | undefined = (agentsQuery.data ?? []).find(
    (record: AgentRecord) => record.bankId === selectedBankId,
  );

  const snapshotsQuery = useQuery<BankSnapshotRecord[]>({
    queryKey: ['v3-bank-snapshots', selectedBankId],
    queryFn: () => listBankSnapshots(selectedBankId),
    enabled: selectedBankId.length > 0,
    retry: false,
  });

  const deleteAgentMutation = useMutation({
    mutationFn: (agentId: string) => deleteAgent(agentId),
    retry: false,
  });

  const clearMutation = useMutation<ClearBankResult, unknown, string>({
    mutationFn: (bankId: string) => clearBank(bankId),
    retry: false,
  });

  const snapshotMutation = useMutation<BankSnapshotRecord, unknown, string>({
    mutationFn: (bankId: string) => snapshotBank(bankId),
    retry: false,
    onSuccess: async (record: BankSnapshotRecord): Promise<void> => {
      toast.success('已创建快照', {
        description: `快照 ${record.id}：${summarizeCounts(record.counts)}。`,
      });
      await queryClient.invalidateQueries({
        queryKey: ['v3-bank-snapshots', record.bankId],
      });
    },
    onError: (err: unknown): void => {
      logger.error('创建快照失败', err);
      toast.error(getErrorMessage(err, '创建快照失败，请稍后重试'));
    },
  });

  const restoreMutation = useMutation<RestoreBankSnapshotResult, unknown, string>({
    mutationFn: (snapshotId: string) => restoreBankSnapshot(snapshotId),
    retry: false,
  });

  const deleteBankMutation = useMutation<
    { snapshotId: string; deleted: Record<string, number> },
    unknown,
    DeleteBankVars
  >({
    mutationFn: (vars: DeleteBankVars) => deleteBank(vars.bankId, vars.confirmName),
    retry: false,
  });

  const handleDeleteAgent = async (): Promise<void> => {
    if (!boundAgent) throw new Error('当前库没有绑定智能体');
    await deleteAgentMutation.mutateAsync(boundAgent.id);
    await refresh();
    await queryClient.invalidateQueries({ queryKey: ['memory', 'agents'] });
    navigate('/agents');
  };

  const handleClear = async (): Promise<void> => {
    if (!selectedBank) throw new Error('当前没有选中的记忆库');
    const result: ClearBankResult = await clearMutation.mutateAsync(selectedBank.id);
    toast.success(`已清空「${selectedBank.name}」的记忆`, {
      description: `共删除 ${totalCount(result.deleted)} 行：${summarizeCounts(
        result.deleted,
      )}。清空前快照 ${result.snapshotId} 已保留，可在快照列表恢复为新库。`,
    });
    await refresh();
    await queryClient.invalidateQueries({
      queryKey: ['v3-bank-snapshots', selectedBank.id],
    });
  };

  const handleDeleteBank = async (): Promise<void> => {
    if (!selectedBank) throw new Error('当前没有选中的记忆库');
    const result = await deleteBankMutation.mutateAsync({
      bankId: selectedBank.id,
      confirmName: selectedBank.name,
    });
    toast.success(`已删除记忆库「${selectedBank.name}」`, {
      description: `共删除 ${totalCount(result.deleted)} 行：${summarizeCounts(
        result.deleted,
      )}。删除前快照 ${result.snapshotId} 已保留，可在快照列表恢复为新库。`,
    });
    await queryClient.invalidateQueries({ queryKey: ['memory', 'banks'] });
    await refresh();
    navigate('/start');
  };

  const handleRestore = async (snapshot: BankSnapshotRecord): Promise<void> => {
    const result: RestoreBankSnapshotResult = await restoreMutation.mutateAsync(
      snapshot.id,
    );
    toast.success(`已恢复为新记忆库「${result.bankName}」`, {
      description: `从快照导入 ${result.imported} 条记忆；原库与快照都保持不动，新库已出现在上方库切换器里。`,
    });
    await refresh();
    await queryClient.invalidateQueries({
      queryKey: ['v3-bank-snapshots', snapshot.bankId],
    });
    await queryClient.invalidateQueries({ queryKey: ['memory', 'banks'] });
  };

  const agentLookupFailed: boolean = agentsQuery.isError;
  const deleteAgentDisabled: boolean =
    boundAgent === undefined || agentLookupFailed || agentsQuery.isLoading;
  const deleteAgentDisabledReason: string = agentLookupFailed
    ? '智能体列表加载失败，无法确认该库绑定了哪个智能体，暂不能删除。'
    : agentsQuery.isLoading
      ? '正在读取该库绑定的智能体…'
      : '该库没有绑定智能体，级联删库这条路径不可用；也说明它已经没有写入方。';

  const bankMissing: boolean = selectedBank === null;
  const actionDisabled: boolean = loading || bankMissing;
  const actionDisabledReason: string = bankMissing
    ? '没有选中的记忆库，先在上方切换到要操作的库。'
    : '正在读取库信息，稍后再试。';

  const snapshots: BankSnapshotRecord[] = snapshotsQuery.data ?? [];
  const snapshotListError: string | null = snapshotsQuery.isError
    ? getErrorMessage(snapshotsQuery.error, '加载快照列表失败')
    : null;

  return (
    <PageShell
      title="危险区"
      description="这里的操作会删除记忆数据：清空只删记忆并先落快照，删库连库一起删；快照恢复是「按快照导入为新库」，不是原地还原。"
      icon={AlertTriangle}
    >
      {loading && selectedBank === null ? (
        <Card className="rounded-2xl">
          <CardContent className="flex flex-col gap-4 p-5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-2/3" />
          </CardContent>
        </Card>
      ) : error !== null && selectedBank === null ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          {error}
        </div>
      ) : selectedBank === null ? (
        <Card className="rounded-2xl">
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-medium">还没有可操作的记忆库</h2>
              <p className="text-sm text-muted-foreground">
                危险动作都作用于当前选中的库。先注册智能体建库，再回到这里管理。
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/agents">
                <Fingerprint aria-hidden />
                先去注册智能体
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="rounded-xl border border-border bg-card/40 px-4 py-3 text-xs text-muted-foreground">
            所有动作只作用于当前库{' '}
            <span className="font-mono text-foreground">{selectedBank.name}</span>
            （
            <span className="font-mono">{selectedBank.id}</span>
            ）。没有该库写权限时后端会拒绝，原因会原样显示在确认弹窗里。
          </p>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="text-base font-medium">删除绑定智能体</h2>
                  <p className="break-words text-xs text-muted-foreground">
                    删除智能体会同时删除它绑定的记忆库{' '}
                    <span className="font-mono text-foreground">
                      {selectedBank.name}
                    </span>{' '}
                    的全部记忆，这条路径不落快照；要留后路请用下面的「删除记忆库」。
                  </p>
                </div>
                {agentsQuery.isLoading ? (
                  <Skeleton className="h-8 w-32 rounded-md" />
                ) : (
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <DangerAction
                      title={`删除智能体：${boundAgent?.agentName ?? selectedBank.name}`}
                      impact={
                        <>
                          <p>
                            将删除智能体「{boundAgent?.agentName ?? '（未绑定）'}
                            」，并级联删除记忆库「{selectedBank.name}」（
                            <span className="font-mono">{selectedBank.id}</span>
                            ）中的全部事实、经验、观察、心智模型、链接与审计记录。
                          </p>
                          <p className="font-medium text-destructive">
                            删除后数据无法恢复，也无法只删智能体而保留记忆库。
                          </p>
                        </>
                      }
                      confirm={{
                        kind: 'typeName',
                        expected: boundAgent?.agentName ?? '',
                        prompt: '请输入智能体名称以确认',
                        mismatch: '与智能体名称不一致，无法执行。',
                      }}
                      confirmLabel="删除智能体及其记忆库"
                      cancelLabel="取消"
                      busyLabel="删除中…"
                      errorFallback="删除失败，请稍后重试。"
                      triggerLabel="删除绑定智能体"
                      triggerIcon={<Trash2 aria-hidden />}
                      triggerVariant="destructive"
                      triggerSize="sm"
                      triggerDisabled={deleteAgentDisabled}
                      triggerDisabledReason={deleteAgentDisabledReason}
                      onConfirm={handleDeleteAgent}
                    />
                    {boundAgent !== undefined ? (
                      <p className="max-w-md break-words text-xs text-muted-foreground">
                        已绑定智能体：{boundAgent.agentName}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-2 p-5">
              <h2 className="text-base font-medium">清空记忆</h2>
              <p className="break-words text-xs text-muted-foreground">
                只删记忆数据，保留库行与智能体绑定。清空前会自动落一份快照，接口返回每张表的实删行数。
              </p>
              <div className="flex flex-col gap-1.5">
                <DangerAction
                  title={`清空「${selectedBank.name}」的记忆`}
                  impact={
                    <>
                      <p>
                        将删除该库的记忆网络（事实、经验、观察、心智模型）、实体、关系、技能卡、
                        链接与写入审计，库行与智能体绑定保留。
                      </p>
                      <p>
                        执行前会自动落一份快照，返回结果里带快照 id 与每张表的实删行数；
                        需要时可在下方快照列表把它恢复为新库。
                      </p>
                    </>
                  }
                  confirm={{
                    kind: 'checkbox',
                    label: '我确认清空该库的全部记忆数据（会先自动落快照）',
                  }}
                  confirmLabel="清空记忆"
                  cancelLabel="取消"
                  busyLabel="清空中…"
                  errorFallback="清空失败，请稍后重试。"
                  triggerLabel="清空记忆"
                  triggerIcon={<Trash2 aria-hidden />}
                  triggerVariant="destructive"
                  triggerSize="sm"
                  triggerDisabled={actionDisabled}
                  triggerDisabledReason={actionDisabledReason}
                  onConfirm={handleClear}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-2 p-5">
              <h2 className="text-base font-medium">删除记忆库</h2>
              <p className="break-words text-xs text-muted-foreground">
                连库一起删，需要逐字输入库名确认。同样先落快照，快照会保留、可用于恢复为新库。
              </p>
              <div className="flex flex-col gap-1.5">
                <DangerAction
                  title={`删除记忆库：${selectedBank.name}`}
                  impact={
                    <>
                      <p>
                        将删除记忆库「{selectedBank.name}」（
                        <span className="font-mono">{selectedBank.id}</span>
                        ）及其全部记忆数据；绑定的智能体会失去这个库。
                      </p>
                      <p>
                        删除前自动落快照，快照本身不随库删除，之后可在快照列表恢复为一个新库。
                      </p>
                      <p className="font-medium text-destructive">
                        删除后该库不再出现在库切换器里，且无法原地还原。
                      </p>
                    </>
                  }
                  confirm={{
                    kind: 'typeName',
                    expected: selectedBank.name,
                    prompt: '请输入库名以确认',
                    mismatch: '与库名不一致，无法执行。',
                  }}
                  confirmLabel="删除记忆库"
                  cancelLabel="取消"
                  busyLabel="删除中…"
                  errorFallback="删除失败，请稍后重试。"
                  triggerLabel="删除记忆库"
                  triggerIcon={<Trash2 aria-hidden />}
                  triggerVariant="destructive"
                  triggerSize="sm"
                  triggerDisabled={actionDisabled}
                  triggerDisabledReason={actionDisabledReason}
                  onConfirm={handleDeleteBank}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="text-base font-medium">快照</h2>
                  <p className="break-words text-xs text-muted-foreground">
                    清空与删库都会自动落快照，也可以手动创建。恢复是「按快照导入为新库」，当前库不受影响。
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => snapshotMutation.mutate(selectedBank.id)}
                  disabled={snapshotMutation.isPending}
                >
                  <Camera aria-hidden />
                  {snapshotMutation.isPending ? '创建中…' : '创建快照'}
                </Button>
              </div>

              {snapshotsQuery.isPending ? (
                <div className="flex flex-col gap-2">
                  {Array.from({ length: 3 }).map((_, index: number) => (
                    <div
                      key={index}
                      className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3"
                    >
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-4 flex-1" />
                      <Skeleton className="h-8 w-28" />
                    </div>
                  ))}
                </div>
              ) : snapshotListError !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
                  <span className="min-w-0 break-words text-destructive">
                    {snapshotListError}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void snapshotsQuery.refetch()}
                  >
                    重试
                  </Button>
                </div>
              ) : snapshots.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
                  这个库还没有快照。清空或删除库都会自动落一份，也可以现在手动创建。
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-border">
                  {snapshots.map((snapshot: BankSnapshotRecord) => (
                    <div
                      key={snapshot.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            {formatDateTime(snapshot.createdAt)}
                          </span>
                          <Badge variant="secondary" className="font-mono">
                            {snapshot.reason}
                          </Badge>
                          {snapshot.restoredBankId !== null ? (
                            <Badge variant="outline">已恢复为新库</Badge>
                          ) : null}
                        </div>
                        <p className="break-words text-xs text-muted-foreground">
                          {summarizeCounts(snapshot.counts)}
                        </p>
                        <p className="break-all font-mono text-xs text-muted-foreground">
                          {snapshot.id}
                        </p>
                      </div>
                      <DangerAction
                        title="按快照恢复为新的记忆库"
                        impact={
                          <>
                            <p>
                              会把快照{' '}
                              <span className="font-mono">{snapshot.id}</span>{' '}
                              的内容导入为一个<strong>新的记忆库</strong>
                              ，名称沿用原库名。
                            </p>
                            <p>
                              这不是原地还原：当前库「{selectedBank.name}
                              」的数据不会被覆盖或删除，快照本身也保持不动、可以重复导入。
                            </p>
                          </>
                        }
                        confirm={{ kind: 'none' }}
                        confirmLabel="恢复为新库"
                        cancelLabel="取消"
                        busyLabel="导入中…"
                        errorFallback="恢复快照失败，请稍后重试。"
                        triggerLabel="恢复为新库"
                        triggerIcon={<Undo2 aria-hidden />}
                        triggerVariant="outline"
                        triggerSize="sm"
                        confirmDisabled={
                          restoreMutation.isPending &&
                          restoreMutation.variables !== snapshot.id
                        }
                        onConfirm={() => handleRestore(snapshot)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PageShell>
  );
};

export default BankDangerPage;
