import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type {
  EvolutionAction,
  EvolutionRegisterReq,
  EvolutionRollbackThresholds,
  EvolutionTrialView,
  PageResult,
  SkillCardHistoryEntry,
  SkillCardOrigin,
  SkillCardStatus,
  SkillCardView,
} from '@shared/api.interface';
import {
  EVOLUTION_ACTIONS,
  EVOLUTION_ACTION_LABELS,
  SKILL_CARD_STATUS_LABELS,
  isEvolutionAction,
} from '@shared/api.interface';
import { registerEvolutionTrial } from '@client/src/api/memory/evolution';
import { listSkillCards } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { invalidateEvolutionQueries } from './evolution-shared';

/** 一次最多加载 100 张卡作为可选项；超出时用消融裁判带过来的预选卡兜底 */
const CARD_OPTION_PAGE_SIZE = 100;

const HISTORY_REASON_LABELS: Record<SkillCardHistoryEntry['reason'], string> = {
  merge: '同名归并前像',
  restore: '版本还原前像',
  repair: '失败修复前像',
};

/** 从消融裁判「发起退役试验」带进来的预选卡 */
export interface EvolutionRegisterPreset {
  cardId: string;
  name: string;
  action: EvolutionAction;
}

interface CardOption {
  id: string;
  name: string;
  eta: number | null;
  status: SkillCardStatus;
  origin: SkillCardOrigin;
  contentHistory: SkillCardHistoryEntry[];
  selectable: boolean;
  synthetic: boolean;
}

const isRedlineOrigin = (origin: SkillCardOrigin): boolean =>
  origin === 'manual';

const optionLabel = (option: CardOption): string => {
  if (option.synthetic) return `${option.name}（来自消融裁判）`;
  const parts: string[] = [];
  if (option.eta !== null) parts.push(`eta ${option.eta.toFixed(2)}`);
  parts.push(SKILL_CARD_STATUS_LABELS[option.status]);
  if (isRedlineOrigin(option.origin)) parts.push('红线保护');
  return `${option.name}（${parts.join('，')}）`;
};

interface NumberParseOptions {
  integer?: boolean;
  max?: number;
}

const parseOptionalNumber = (
  raw: string,
  key: string,
  label: string,
  errors: Record<string, string>,
  options?: NumberParseOptions,
): number | undefined => {
  const text: string = raw.trim();
  if (text === '') return undefined;
  const value: number = Number(text);
  if (!Number.isFinite(value) || value < 0) {
    errors[key] = `${label}需为不小于 0 的数字`;
    return undefined;
  }
  if (options?.integer === true && !Number.isInteger(value)) {
    errors[key] = `${label}需为整数`;
    return undefined;
  }
  if (options?.max !== undefined && value > options.max) {
    errors[key] = `${label}需在 0 到 ${options.max} 之间`;
    return undefined;
  }
  return value;
};

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  error?: string;
  onChange: (value: string) => void;
}

const NumberField = ({
  id,
  label,
  value,
  placeholder,
  error,
  onChange,
}: NumberFieldProps) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      step="any"
      min={0}
      value={value}
      placeholder={placeholder}
      aria-invalid={error !== undefined}
      onChange={(event) => onChange(event.target.value)}
    />
    {error !== undefined && <p className="text-xs text-destructive">{error}</p>}
  </div>
);

interface RegisterTrialDialogProps {
  bankId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset: EvolutionRegisterPreset | null;
}

const RegisterTrialDialog = ({
  bankId,
  open,
  onOpenChange,
  preset,
}: RegisterTrialDialogProps) => {
  const queryClient = useQueryClient();
  const [targetId, setTargetId] = useState<string>('');
  const [action, setAction] = useState<EvolutionAction>('archive');
  const [version, setVersion] = useState<string>('');
  const [minTrials, setMinTrials] = useState<string>('2');
  const [maxEta, setMaxEta] = useState<string>('0.25');
  const [minTokenReductionPct, setMinTokenReductionPct] = useState<string>('');
  const [maxEtaDrop, setMaxEtaDrop] = useState<string>('0.2');
  const [minNewTrials, setMinNewTrials] = useState<string>('2');
  const [minPassRate, setMinPassRate] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string>('');

  const cardsQuery = useQuery<PageResult<SkillCardView>>({
    queryKey: ['v3-evolution-card-options', bankId],
    enabled: open && bankId !== '',
    retry: false,
    queryFn: () =>
      listSkillCards({ bankId, page: 1, pageSize: CARD_OPTION_PAGE_SIZE }),
  });

  const options: CardOption[] = useMemo<CardOption[]>(() => {
    const items: SkillCardView[] = cardsQuery.data?.items ?? [];
    const mapped: CardOption[] = items.map((card: SkillCardView) => {
      const origin: SkillCardOrigin = card.origin ?? 'auto';
      return {
        id: card.id,
        name: card.name,
        eta: card.eta,
        status: card.status,
        origin,
        contentHistory: card.contentHistory ?? [],
        selectable: !isRedlineOrigin(origin) && card.status !== 'archived',
        synthetic: false,
      };
    });
    if (
      preset !== null &&
      !mapped.some((option: CardOption) => option.id === preset.cardId)
    ) {
      mapped.unshift({
        id: preset.cardId,
        name: preset.name,
        eta: null,
        status: 'candidate',
        origin: 'auto',
        contentHistory: [],
        selectable: preset.action === 'archive',
        synthetic: true,
      });
    }
    return mapped;
  }, [cardsQuery.data, preset]);

  const selectedCard: CardOption | null = useMemo<CardOption | null>(
    () => options.find((option: CardOption) => option.id === targetId) ?? null,
    [options, targetId],
  );
  const historyEntries: SkillCardHistoryEntry[] =
    selectedCard?.contentHistory ?? [];

  const resetForm = useCallback((): void => {
    setTargetId(preset?.cardId ?? '');
    setAction(preset?.action ?? 'archive');
    setVersion('');
    setMinTrials('2');
    setMaxEta('0.25');
    setMinTokenReductionPct('');
    setMaxEtaDrop('0.2');
    setMinNewTrials('2');
    setMinPassRate('');
    setFieldErrors({});
    setSubmitError('');
  }, [preset]);

  useEffect(() => {
    if (open) resetForm();
  }, [open, resetForm]);

  const clearFieldError = (key: string): void => {
    setFieldErrors((prev: Record<string, string>) => {
      if (prev[key] === undefined) return prev;
      const next: Record<string, string> = { ...prev };
      delete next[key];
      return next;
    });
  };

  const registerMutation = useMutation<
    EvolutionTrialView,
    unknown,
    EvolutionRegisterReq
  >({
    mutationFn: (req: EvolutionRegisterReq) => registerEvolutionTrial(req),
    retry: false,
    onSuccess: async (): Promise<void> => {
      toast.success('进化试验已预注册，等待评估');
      resetForm();
      onOpenChange(false);
      await invalidateEvolutionQueries(queryClient, bankId);
    },
    onError: (err: unknown): void => {
      const message: string = getErrorMessage(err, '预注册进化试验失败');
      setSubmitError(message);
      toast.error(message);
    },
  });

  const pending: boolean = registerMutation.isPending;

  const handleTargetChange = (value: string): void => {
    setTargetId(value);
    setVersion('');
    clearFieldError('target');
    clearFieldError('version');
  };

  const handleActionChange = (value: string): void => {
    if (!isEvolutionAction(value)) return;
    setAction(value);
    setVersion('');
    clearFieldError('version');
    clearFieldError('minTrials');
    clearFieldError('maxEta');
    clearFieldError('minTokenReductionPct');
  };

  const handleSubmit = (): void => {
    if (pending) return;
    const errors: Record<string, string> = {};
    if (targetId === '') {
      errors.target = '请选择目标技能卡';
    } else if (selectedCard !== null && !selectedCard.selectable) {
      errors.target = '红线保护（人工上报）与已归档的技能卡不可选';
    }

    let versionNumber: number | undefined;
    if (action === 'restore_version') {
      if (version === '') {
        errors.version = '请选择要还原的历史版本';
      } else {
        const parsed: number = Number(version);
        if (!Number.isInteger(parsed) || parsed < 1) {
          errors.version = '历史版本号无效';
        } else if (
          selectedCard !== null &&
          !selectedCard.contentHistory.some(
            (entry: SkillCardHistoryEntry) => entry.version === parsed,
          )
        ) {
          errors.version = '该历史版本不在卡片的版本历史中';
        } else {
          versionNumber = parsed;
        }
      }
    }

    const prediction: Record<string, unknown> = {};
    if (action === 'archive') {
      const minTrialsValue: number | undefined = parseOptionalNumber(
        minTrials,
        'minTrials',
        '最少试验次数',
        errors,
        { integer: true },
      );
      if (minTrialsValue !== undefined) prediction.minTrials = minTrialsValue;
      const maxEtaValue: number | undefined = parseOptionalNumber(
        maxEta,
        'maxEta',
        '最高 η 阈值',
        errors,
        { max: 1 },
      );
      if (maxEtaValue !== undefined) prediction.maxEta = maxEtaValue;
    } else {
      const reductionValue: number | undefined = parseOptionalNumber(
        minTokenReductionPct,
        'minTokenReductionPct',
        '最小 token 缩减比例（%）',
        errors,
        { max: 100 },
      );
      if (reductionValue !== undefined) {
        prediction.minTokenReductionPct = reductionValue;
      }
    }

    const rollbackThresholds: EvolutionRollbackThresholds = {};
    const maxEtaDropValue: number | undefined = parseOptionalNumber(
      maxEtaDrop,
      'maxEtaDrop',
      'η 最大跌幅',
      errors,
      { max: 1 },
    );
    if (maxEtaDropValue !== undefined) {
      rollbackThresholds.maxEtaDrop = maxEtaDropValue;
    }
    const minNewTrialsValue: number | undefined = parseOptionalNumber(
      minNewTrials,
      'minNewTrials',
      '最少新试验数',
      errors,
      { integer: true },
    );
    if (minNewTrialsValue !== undefined) {
      rollbackThresholds.minNewTrials = minNewTrialsValue;
    }
    const minPassRateValue: number | undefined = parseOptionalNumber(
      minPassRate,
      'minPassRate',
      '最低通过率',
      errors,
      { max: 1 },
    );
    if (minPassRateValue !== undefined) {
      rollbackThresholds.minPassRate = minPassRateValue;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitError('');
    const req: EvolutionRegisterReq = { bankId, targetId, action };
    if (versionNumber !== undefined) req.version = versionNumber;
    if (Object.keys(prediction).length > 0) req.prediction = prediction;
    if (Object.keys(rollbackThresholds).length > 0) {
      req.rollbackThresholds = rollbackThresholds;
    }
    registerMutation.mutate(req);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next: boolean) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>新建预注册试验</DialogTitle>
          <DialogDescription>
            预注册会把基线/候选快照、可证伪预测与回滚阈值写入账本，不改动技能卡；评估时才按确定性回放与消融裁决应用候选。
          </DialogDescription>
        </DialogHeader>

        {submitError.length > 0 && (
          <p className="break-words rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {submitError}
          </p>
        )}

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-evo-target">目标技能卡</Label>
            {cardsQuery.isPending ? (
              <Skeleton className="h-9 w-full" />
            ) : cardsQuery.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                <span className="min-w-0 break-words text-destructive">
                  {getErrorMessage(cardsQuery.error, '加载技能卡列表失败')}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void cardsQuery.refetch()}
                >
                  重试
                </Button>
              </div>
            ) : (
              <Select
                value={targetId}
                onValueChange={handleTargetChange}
                disabled={options.length === 0}
              >
                <SelectTrigger
                  id="v3-evo-target"
                  className="w-full"
                  aria-label="选择目标技能卡"
                >
                  <SelectValue placeholder="选择要预注册进化的技能卡" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((option: CardOption) => (
                    <SelectItem
                      key={option.id}
                      value={option.id}
                      disabled={!option.selectable}
                    >
                      {optionLabel(option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <p className="text-xs text-muted-foreground">
              只允许非 manual（人工上报属红线保护）且未归档的技能卡；不可选的选项已置灰。
            </p>
            {fieldErrors.target !== undefined && (
              <p className="text-xs text-destructive">{fieldErrors.target}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-evo-action">进化动作</Label>
            <Select value={action} onValueChange={handleActionChange}>
              <SelectTrigger
                id="v3-evo-action"
                className="w-full"
                aria-label="选择进化动作"
              >
                <SelectValue placeholder="选择进化动作" />
              </SelectTrigger>
              <SelectContent>
                {EVOLUTION_ACTIONS.map((value: EvolutionAction) => (
                  <SelectItem key={value} value={value}>
                    {EVOLUTION_ACTION_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {action === 'restore_version' && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v3-evo-version">目标历史版本</Label>
              {historyEntries.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
                  {selectedCard === null
                    ? '请先选择目标技能卡。'
                    : '该卡没有历史版本（只在同名归并覆盖、失败修复或版本还原时留存前像），无法发起还原试验。'}
                </p>
              ) : (
                <Select
                  value={version}
                  onValueChange={(value: string) => {
                    setVersion(value);
                    clearFieldError('version');
                  }}
                >
                  <SelectTrigger
                    id="v3-evo-version"
                    className="w-full"
                    aria-label="选择要还原的历史版本"
                  >
                    <SelectValue placeholder="选择 contentHistory 中的一个版本" />
                  </SelectTrigger>
                  <SelectContent>
                    {historyEntries.map((entry: SkillCardHistoryEntry) => (
                      <SelectItem
                        key={`${entry.version}-${entry.capturedAt}`}
                        value={String(entry.version)}
                      >
                        v{entry.version}：{formatDateTime(entry.capturedAt)}（
                        {HISTORY_REASON_LABELS[entry.reason] ?? entry.reason}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {fieldErrors.version !== undefined && (
                <p className="text-xs text-destructive">
                  {fieldErrors.version}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3">
            <div>
              <h3 className="text-sm font-medium text-foreground">
                可证伪预测（可选）
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                评估时按这些预测核对；留空则交给后端缺省值，数字留空表示不写入该项。
              </p>
            </div>
            {action === 'archive' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  id="v3-evo-min-trials"
                  label="最少试验次数 (minTrials)"
                  value={minTrials}
                  placeholder="2"
                  error={fieldErrors.minTrials}
                  onChange={(value: string) => {
                    setMinTrials(value);
                    clearFieldError('minTrials');
                  }}
                />
                <NumberField
                  id="v3-evo-max-eta"
                  label="最高 η 阈值 (maxEta)"
                  value={maxEta}
                  placeholder="0.25"
                  error={fieldErrors.maxEta}
                  onChange={(value: string) => {
                    setMaxEta(value);
                    clearFieldError('maxEta');
                  }}
                />
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  id="v3-evo-min-token-reduction"
                  label="最小 token 缩减比例 (%)"
                  value={minTokenReductionPct}
                  placeholder="可留空"
                  error={fieldErrors.minTokenReductionPct}
                  onChange={(value: string) => {
                    setMinTokenReductionPct(value);
                    clearFieldError('minTokenReductionPct');
                  }}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3">
            <div>
              <h3 className="text-sm font-medium text-foreground">
                回滚阈值（可选）
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                接受后的试验若在至少 N 次新试验后 η 跌幅超过上限或通过率低于下限，会自动回滚到基线。
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <NumberField
                id="v3-evo-max-eta-drop"
                label="η 最大跌幅 (maxEtaDrop)"
                value={maxEtaDrop}
                placeholder="0.2"
                error={fieldErrors.maxEtaDrop}
                onChange={(value: string) => {
                  setMaxEtaDrop(value);
                  clearFieldError('maxEtaDrop');
                }}
              />
              <NumberField
                id="v3-evo-min-new-trials"
                label="最少新试验数 (minNewTrials)"
                value={minNewTrials}
                placeholder="2"
                error={fieldErrors.minNewTrials}
                onChange={(value: string) => {
                  setMinNewTrials(value);
                  clearFieldError('minNewTrials');
                }}
              />
              <NumberField
                id="v3-evo-min-pass-rate"
                label="最低通过率 (minPassRate)"
                value={minPassRate}
                placeholder="0-1，可留空"
                error={fieldErrors.minPassRate}
                onChange={(value: string) => {
                  setMinPassRate(value);
                  clearFieldError('minPassRate');
                }}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            取消
          </Button>
          <Button onClick={handleSubmit} disabled={pending || bankId === ''}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            提交预注册
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default RegisterTrialDialog;
