import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Fingerprint, Save, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import type {
  BankEmbeddingConfig,
  EmbeddingConfigSource,
  UpdateBankEmbeddingResult,
  UpdateBankReq,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Switch } from '@client/src/components/ui/switch';
import { updateBank } from '@client/src/api/memory/banks';
import {
  getBankEmbeddingConfig,
  updateBankEmbeddingConfig,
} from '@client/src/api/memory/v193';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

interface ConfigRowProps {
  id: string;
  title: string;
  hint: string;
  /** 右侧控件区 */
  children?: ReactNode;
  /** 右侧纯文本（用于只读展示） */
  value?: string;
}

/** 统一的一行：左侧名称 + 一句说明，右侧控件或只读值。 */
const ConfigRow = ({ id, title, hint, children, value }: ConfigRowProps) => (
  <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
    <div className="flex min-w-0 flex-col gap-0.5">
      <Label htmlFor={id} className="text-sm">
        {title}
      </Label>
      <p className="break-words text-xs text-muted-foreground">{hint}</p>
    </div>
    {value !== undefined ? (
      <span className="shrink-0 text-xs text-muted-foreground">{value}</span>
    ) : (
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    )}
  </div>
);

/** 模型来源：库级覆盖 > 环境变量 > 平台（后端已按优先级算好） */
const EMBEDDING_SOURCE_LABELS: Record<EmbeddingConfigSource, string> = {
  bank: '库级覆盖',
  env: '环境变量',
  platform: '平台',
};

const BankConfigPage = () => {
  const { selectedBank, selectedBankId, loading, error, refresh } = useBanks();
  const queryClient = useQueryClient();

  const [recallPruneEnabled, setRecallPruneEnabled] = useState<boolean>(true);
  const [recallDedupEnabled, setRecallDedupEnabled] = useState<boolean>(true);
  const [preferObservations, setPreferObservations] = useState<boolean>(false);
  const [recallGraphEnabled, setRecallGraphEnabled] = useState<boolean>(false);
  const [recallGateEnabled, setRecallGateEnabled] = useState<boolean>(true);
  const [recallSkillGateEnabled, setRecallSkillGateEnabled] =
    useState<boolean>(false);
  const [linkIncrementalOnRetain, setLinkIncrementalOnRetain] =
    useState<boolean>(false);
  /** 阈值输入原始值：空字符串表示用默认 0.35（保存为 null） */
  const [minScoreInput, setMinScoreInput] = useState<string>('');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedBank) return;
    setRecallPruneEnabled(selectedBank.recallPruneEnabled);
    setRecallDedupEnabled(selectedBank.recallDedupEnabled);
    setPreferObservations(selectedBank.preferObservations);
    setRecallGraphEnabled(selectedBank.recallGraphEnabled);
    setRecallGateEnabled(selectedBank.recallGateEnabled);
    setRecallSkillGateEnabled(selectedBank.recallSkillGateEnabled);
    setLinkIncrementalOnRetain(selectedBank.linkIncrementalOnRetain);
    setMinScoreInput(
      selectedBank.recallMinScore === null
        ? ''
        : String(selectedBank.recallMinScore),
    );
    setSaveError(null);
  }, [selectedBank]);

  const saveMutation = useMutation({
    mutationFn: async (req: UpdateBankReq): Promise<void> => {
      if (!selectedBankId) throw new Error('当前没有选中的记忆库');
      await updateBank(selectedBankId, req);
    },
    retry: false,
    onSuccess: async (): Promise<void> => {
      setSaveError(null);
      await refresh();
    },
    onError: (err: unknown): void => {
      logger.error('保存库配置失败', err);
      setSaveError(getErrorMessage(err, '保存失败，请稍后重试'));
    },
  });

  const minScoreBase: string =
    selectedBank?.recallMinScore === null || selectedBank === null
      ? ''
      : String(selectedBank.recallMinScore);
  const dirty: boolean =
    selectedBank !== null &&
    (recallPruneEnabled !== selectedBank.recallPruneEnabled ||
      recallDedupEnabled !== selectedBank.recallDedupEnabled ||
      preferObservations !== selectedBank.preferObservations ||
      recallGraphEnabled !== selectedBank.recallGraphEnabled ||
      recallGateEnabled !== selectedBank.recallGateEnabled ||
      recallSkillGateEnabled !== selectedBank.recallSkillGateEnabled ||
      linkIncrementalOnRetain !== selectedBank.linkIncrementalOnRetain ||
      minScoreInput.trim() !== minScoreBase.trim());

  const handleSave = (): void => {
    if (!selectedBank) return;
    const raw: string = minScoreInput.trim();
    let recallMinScore: number | null = null;
    if (raw !== '') {
      const parsed: number = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        setSaveError('阈值需为 0 到 1 之间的数字，留空表示使用默认 0.35。');
        return;
      }
      recallMinScore = parsed;
    }
    setSaveError(null);
    saveMutation.mutate({
      recallPruneEnabled,
      recallDedupEnabled,
      preferObservations,
      recallGateEnabled,
      recallMinScore,
      recallSkillGateEnabled,
      recallGraphEnabled,
      linkIncrementalOnRetain,
    });
  };

  const semanticThresholdLabel: string =
    typeof selectedBank?.linkSemanticThreshold === 'number'
      ? String(selectedBank.linkSemanticThreshold)
      : '';

  /* ---------- 嵌入 ---------- */

  const embeddingQuery = useQuery<BankEmbeddingConfig>({
    queryKey: ['v3-bank-embedding-config', selectedBankId],
    queryFn: () => getBankEmbeddingConfig(selectedBankId),
    enabled: selectedBankId.length > 0,
    retry: false,
  });

  const embeddingConfig: BankEmbeddingConfig | null = embeddingQuery.data ?? null;
  const [modelInput, setModelInput] = useState<string>('');
  const [embeddingError, setEmbeddingError] = useState<string | null>(null);
  const [embeddingResult, setEmbeddingResult] = useState<UpdateBankEmbeddingResult | null>(
    null,
  );

  useEffect(() => {
    if (!embeddingConfig) return;
    setModelInput(embeddingConfig.model ?? '');
    setEmbeddingError(null);
  }, [embeddingConfig]);

  const embeddingMutation = useMutation<
    UpdateBankEmbeddingResult,
    unknown,
    string | null
  >({
    mutationFn: (model: string | null) =>
      updateBankEmbeddingConfig(selectedBankId, model),
    retry: false,
    onSuccess: async (result: UpdateBankEmbeddingResult): Promise<void> => {
      setEmbeddingError(null);
      setEmbeddingResult(result);
      toast.success(result.note, {
        description: result.reindexRequired
          ? '库内已有向量仍是上一个模型的口径，需要到运维页重生成后才能用于召回。'
          : undefined,
      });
      await queryClient.invalidateQueries({
        queryKey: ['v3-bank-embedding-config', selectedBankId],
      });
    },
    onError: (err: unknown): void => {
      logger.error('保存嵌入配置失败', err);
      const message: string = getErrorMessage(err, '保存嵌入配置失败，请稍后重试');
      setEmbeddingError(message);
      toast.error(message);
    },
  });

  const trimmedModel: string = modelInput.trim();
  const modelDirty: boolean = trimmedModel !== (embeddingConfig?.model ?? '');
  const canSaveEmbedding: boolean =
    embeddingConfig?.modelEditable === true &&
    modelDirty &&
    !embeddingMutation.isPending;

  const handleSaveEmbedding = (): void => {
    if (!embeddingConfig || !embeddingConfig.modelEditable) return;
    setEmbeddingError(null);
    embeddingMutation.mutate(trimmedModel === '' ? null : trimmedModel);
  };

  return (
    <PageShell
      title="配置"
      description="开关保存后立即对该库的召回/写入生效。"
      icon={SlidersHorizontal}
    >
      {loading && selectedBank === null ? (
        <Card className="rounded-2xl">
          <CardContent className="flex flex-col gap-4 p-5">
            <Skeleton className="h-8 w-full" />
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
              <h2 className="text-base font-medium">还没有可配置的记忆库</h2>
              <p className="text-sm text-muted-foreground">
                记忆库随智能体注册创建。先注册智能体，再回到这里调整召回与写入开关。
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
          <Card className="rounded-2xl">
            <CardContent className="flex flex-col p-5">
              <div className="mb-2">
                <h2 className="text-base font-medium">召回与重排</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  决定候选在融合后是否剪除、去重与偏好观察。
                </p>
              </div>
              <div className="flex flex-col divide-y divide-border">
              <ConfigRow
                id="recallPruneEnabled"
                title="重排后剪除候选"
                hint="重排后剪除模型没有返回的候选，只留模型认可的部分。"
              >
                <Switch
                  id="recallPruneEnabled"
                  checked={recallPruneEnabled}
                  onCheckedChange={setRecallPruneEnabled}
                  aria-label="重排后剪除候选"
                />
              </ConfigRow>
              <ConfigRow
                id="recallDedupEnabled"
                title="近似重复去重"
                hint="最终候选再做一次近似重复判定，同一意思只留排名更高的一条。"
              >
                <Switch
                  id="recallDedupEnabled"
                  checked={recallDedupEnabled}
                  onCheckedChange={setRecallDedupEnabled}
                  aria-label="近似重复去重"
                />
              </ConfigRow>
              <ConfigRow
                id="preferObservations"
                title="偏好观察"
                hint="过滤已被观察吸收的原始事实，优先把结论性观察交给智能体。"
              >
                <Switch
                  id="preferObservations"
                  checked={preferObservations}
                  onCheckedChange={setPreferObservations}
                  aria-label="偏好观察"
                />
              </ConfigRow>
              <ConfigRow
                id="recallGraphEnabled"
                title="图扩散通道"
                hint="以融合结果前段为种子，沿记忆间链接一跳扩散（需先构建链接层）。"
              >
                <Switch
                  id="recallGraphEnabled"
                  checked={recallGraphEnabled}
                  onCheckedChange={setRecallGraphEnabled}
                  aria-label="图扩散通道"
                />
              </ConfigRow>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col p-5">
              <div className="mb-2">
                <h2 className="text-base font-medium">相关度门槛</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  最高分低于门槛时跳过重排，只标记低相关。
                </p>
              </div>
              <div className="flex flex-col divide-y divide-border">
              <ConfigRow
                id="recallGateEnabled"
                title="启用相关度门槛"
                hint="开启后，重排分数低于门槛的候选会被显式标记返回，而不是静默丢弃。"
              >
                <Switch
                  id="recallGateEnabled"
                  checked={recallGateEnabled}
                  onCheckedChange={setRecallGateEnabled}
                  aria-label="相关度门槛"
                />
              </ConfigRow>
              <ConfigRow
                id="recallMinScore"
                title="门槛阈值"
                hint="取值 0–1，留空表示使用默认 0.35；仅在门槛开启时可编辑。"
              >
                <Input
                  id="recallMinScore"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={minScoreInput}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                    setMinScoreInput(event.target.value)
                  }
                  placeholder="0.35"
                  disabled={!recallGateEnabled}
                  aria-label="门槛阈值"
                  className="w-24 font-mono"
                />
              </ConfigRow>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col p-5">
              <div className="mb-2">
                <h2 className="text-base font-medium">技能卡与链接</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  技能卡召回门控与写入后的增量建边。
                </p>
              </div>
              <div className="flex flex-col divide-y divide-border">
              <ConfigRow
                id="recallSkillGateEnabled"
                title="技能卡门控"
                hint="只返回候选或已启用、且成功率 η 达检索门槛的技能卡，已归档卡不再返回。"
              >
                <Switch
                  id="recallSkillGateEnabled"
                  checked={recallSkillGateEnabled}
                  onCheckedChange={setRecallSkillGateEnabled}
                  aria-label="技能卡门控"
                />
              </ConfigRow>
              <ConfigRow
                id="linkIncrementalOnRetain"
                title="写入时增量建边"
                hint="retain 落库后同步补建时间链与语义边；失败不影响本次记忆写入。"
              >
                <Switch
                  id="linkIncrementalOnRetain"
                  checked={linkIncrementalOnRetain}
                  onCheckedChange={setLinkIncrementalOnRetain}
                  aria-label="写入时增量建边"
                />
              </ConfigRow>
              <ConfigRow
                id="linkSemanticThreshold"
                title="语义建边阈值"
                hint="由链接构建实测后写入该库，本页不可编辑；未跑过构建时为空。"
              >
                <Input
                  id="linkSemanticThreshold"
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={semanticThresholdLabel}
                  placeholder="未实测"
                  disabled
                  readOnly
                  aria-label="语义建边阈值（只读）"
                  className="w-24 font-mono"
                />
              </ConfigRow>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="flex flex-col p-5">
              <div className="mb-2">
                <h2 className="text-base font-medium">嵌入</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  模型与维度决定向量口径；能否在线改模型由部署形态决定，维度恒由部署侧固定。
                </p>
              </div>

              {embeddingQuery.isPending ? (
                <div className="flex flex-col gap-3">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-2/3" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : embeddingQuery.isError ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
                  <span className="min-w-0 break-words text-destructive">
                    {getErrorMessage(embeddingQuery.error, '加载嵌入配置失败')}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void embeddingQuery.refetch()}
                  >
                    重试
                  </Button>
                </div>
              ) : embeddingConfig === null ? (
                <p className="rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
                  接口没有返回该库的嵌入配置。
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-border">
                  <ConfigRow
                    id="embeddingEffectiveModel"
                    title="当前生效模型"
                    hint="实际参与向量生成的模型名。"
                  >
                    <span className="max-w-[360px] break-all text-right font-mono text-xs text-foreground">
                      {embeddingConfig.effectiveModel}
                    </span>
                  </ConfigRow>
                  <ConfigRow
                    id="embeddingSource"
                    title="模型来源"
                    hint="库级覆盖优先于环境变量，最后回落到平台内置。"
                  >
                    <span className="text-xs text-muted-foreground">
                      {EMBEDDING_SOURCE_LABELS[embeddingConfig.source]}
                    </span>
                  </ConfigRow>
                  <ConfigRow
                    id="embeddingDims"
                    title="向量维度"
                    hint="写在数据库列类型上，决定了向量表能存什么。"
                  >
                    <span className="font-mono text-xs text-foreground">
                      {embeddingConfig.dims === null
                        ? '—'
                        : String(embeddingConfig.dims)}
                    </span>
                  </ConfigRow>
                </div>
              )}

              {embeddingConfig === null ? null : (
                <div className="mt-3 flex flex-col gap-3 rounded-xl border border-border bg-background/30 p-3">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor="embeddingModelInput" className="text-sm">
                        库级模型名
                      </Label>
                      <p className="break-words text-xs text-muted-foreground">
                        {embeddingConfig.modelEditable
                          ? '留空保存表示回退到环境变量/平台的模型。改模型后旧向量不会自动重算。'
                          : '当前部署形态下模型固定在平台与数据库函数里，不能在线修改。'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Input
                        id="embeddingModelInput"
                        value={modelInput}
                        placeholder={
                          embeddingConfig.model ?? embeddingConfig.effectiveModel
                        }
                        disabled={
                          !embeddingConfig.modelEditable || embeddingMutation.isPending
                        }
                        onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                          setModelInput(event.target.value)
                        }
                        aria-label="库级嵌入模型名"
                        className="w-56 font-mono"
                      />
                      <Button
                        size="sm"
                        onClick={handleSaveEmbedding}
                        disabled={!canSaveEmbedding}
                      >
                        <Save aria-hidden />
                        {embeddingMutation.isPending ? '保存中…' : '保存模型'}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      维度与模型限制（后端原文）
                    </span>
                    <p className="break-words whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                      {embeddingConfig.dimsReason}
                    </p>
                  </div>

                  {embeddingError !== null ? (
                    <p
                      role="alert"
                      className="break-words rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {embeddingError}
                    </p>
                  ) : null}

                  {embeddingResult !== null ? (
                    <div
                      role="status"
                      className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
                    >
                      <p className="break-words">{embeddingResult.note}</p>
                      {embeddingResult.reindexRequired ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button asChild variant="outline" size="sm">
                            <Link to="/ops">
                              去运维页重生成向量
                              <ArrowUpRight aria-hidden />
                            </Link>
                          </Button>
                          <span className="text-xs">
                            重生成完成前，新旧向量口径混存，语义召回结果不可比。
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p
              className="min-w-0 break-words text-xs text-muted-foreground"
              role={saveError !== null ? 'alert' : undefined}
            >
              {saveError !== null
                ? saveError
                : saveMutation.isPending
                  ? '保存中…'
                  : dirty
                    ? `改动未保存，当前库 ${selectedBank.name}`
                    : saveMutation.isSuccess
                      ? '已保存，当前库的召回与写入已按新配置生效'
                      : `当前库 ${selectedBank.name}`}
            </p>
            <Button
              onClick={handleSave}
              disabled={saveMutation.isPending || !dirty}
            >
              <Save aria-hidden />
              {saveMutation.isPending ? '保存中…' : '保存'}
            </Button>
          </div>
        </div>
      )}
    </PageShell>
  );
};

export default BankConfigPage;
