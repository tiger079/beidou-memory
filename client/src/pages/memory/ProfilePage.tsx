import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download, Fingerprint, Globe2, Plus, RefreshCw, RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { AgentRecord, BankListItem, UpdateBankReq } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import DangerAction from '@client/src/components/memory/DangerAction';
import ExportMemoryDialog from './ExportMemoryDialog';
import ImportMemoryDialog from './ImportMemoryDialog';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Slider } from '@client/src/components/ui/slider';
import { Switch } from '@client/src/components/ui/switch';
import { Textarea } from '@client/src/components/ui/textarea';
import { createBank, updateBank } from '@client/src/api/memory/banks';
import { deleteAgent, listAgents } from '@client/src/api/memory/agents';
import { getDailyMemoryStats } from '@client/src/api/memory/stats';
import Sparkline, { type SparklineSeries } from '@client/src/components/Sparkline';
import { logger } from '@client/src/platform/logger';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import { snapTraitValue } from '@client/src/utils/bank-trait';

interface TraitConfig {
  key: 'skepticism' | 'literalism' | 'empathy';
}

const TRAITS: TraitConfig[] = [
  { key: 'skepticism' },
  { key: 'literalism' },
  { key: 'empathy' },
];

/**
 * 重置库配置的目标值（与新建库默认一致）。
 * `linkSemanticThreshold` 由链接构建实测产生，不在重置范围内。
 */
const DEFAULT_BANK_CONFIG: UpdateBankReq = {
  skepticism: 50,
  literalism: 50,
  empathy: 50,
  recallPruneEnabled: true,
  recallDedupEnabled: true,
  preferObservations: false,
  recallGateEnabled: true,
  recallMinScore: null,
  recallSkillGateEnabled: false,
  recallGraphEnabled: false,
  linkIncrementalOnRetain: false,
};

type TraitLevelKey = 'veryLow' | 'low' | 'neutral' | 'high' | 'veryHigh';

/** 档位边界与 utils/bank-trait 的 traitLevelLabel 一致：每 20 分一档，50 落中性 */
const traitLevelOf = (value: number): TraitLevelKey => {
  if (value <= 20) return 'veryLow';
  if (value <= 40) return 'low';
  if (value <= 60) return 'neutral';
  if (value <= 80) return 'high';
  return 'veryHigh';
};

interface RecallSwitchConfig {
  key:
    | 'recallPruneEnabled'
    | 'recallDedupEnabled'
    | 'preferObservations'
    | 'recallGraphEnabled'
    | 'linkIncrementalOnRetain';
}

const RECALL_SWITCHES: RecallSwitchConfig[] = [
  { key: 'recallPruneEnabled' },
  { key: 'recallDedupEnabled' },
  { key: 'preferObservations' },
  { key: 'recallGraphEnabled' },
  { key: 'linkIncrementalOnRetain' },
];

const ProfilePage = () => {
  const { t } = useTranslation('profile');
  const { banks, selectedBank, selectBank, loading, error, refresh } = useBanks();

  const statsBankId: string = selectedBank?.id ?? '';
  // 该库绑定的智能体：后端没有删库接口，删库只能靠级联删除它
  const agentsQuery = useQuery<AgentRecord[]>({
    queryKey: ['memory', 'agents'],
    queryFn: listAgents,
    enabled: statsBankId.length > 0,
    retry: false,
  });
  const boundAgent: AgentRecord | undefined = (agentsQuery.data ?? []).find(
    (record: AgentRecord) => record.bankId === statsBankId,
  );
  const { data: dailyStats } = useQuery({
    queryKey: ['memory-daily-stats', statsBankId],
    queryFn: () => getDailyMemoryStats(statsBankId, 14),
    enabled: statsBankId.length > 0,
    staleTime: 60_000,
  });
  const sparkSeries: SparklineSeries[] = dailyStats
    ? [
        { values: dailyStats.days.map((day) => day.worldFacts), tone: 'accent' },
        { values: dailyStats.days.map((day) => day.experiences), tone: 'muted' },
        { values: dailyStats.days.map((day) => day.observations), tone: 'muted' },
      ]
    : [];
  const sparkLabels: string[] = dailyStats
    ? dailyStats.days.map((day) => day.date.slice(5))
    : [];

  const [name, setName] = useState('');
  const [background, setBackground] = useState('');
  const [skepticism, setSkepticism] = useState(50);
  const [literalism, setLiteralism] = useState(50);
  const [empathy, setEmpathy] = useState(50);
  const [recallPruneEnabled, setRecallPruneEnabled] = useState(true);
  const [recallDedupEnabled, setRecallDedupEnabled] = useState(true);
  const [preferObservations, setPreferObservations] = useState(false);
  const [recallGateEnabled, setRecallGateEnabled] = useState(false);
  const [recallSkillGateEnabled, setRecallSkillGateEnabled] = useState(false);
  const [recallGraphEnabled, setRecallGraphEnabled] = useState(false);
  const [linkIncrementalOnRetain, setLinkIncrementalOnRetain] = useState(false);
  /** 阈值输入原始值：空字符串表示用默认 0.35（保存为 null） */
  const [recallMinScoreInput, setRecallMinScoreInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBackground, setNewBackground] = useState('');

  useEffect(() => {
    if (!selectedBank) return;
    setName(selectedBank.name);
    setBackground(selectedBank.background);
    setSkepticism(snapTraitValue(selectedBank.skepticism));
    setLiteralism(snapTraitValue(selectedBank.literalism));
    setEmpathy(snapTraitValue(selectedBank.empathy));
    setRecallPruneEnabled(selectedBank.recallPruneEnabled);
    setRecallDedupEnabled(selectedBank.recallDedupEnabled);
    setPreferObservations(selectedBank.preferObservations);
    setRecallGateEnabled(selectedBank.recallGateEnabled);
    setRecallSkillGateEnabled(selectedBank.recallSkillGateEnabled);
    setRecallGraphEnabled(selectedBank.recallGraphEnabled);
    setLinkIncrementalOnRetain(selectedBank.linkIncrementalOnRetain);
    setRecallMinScoreInput(
      selectedBank.recallMinScore === null ? '' : String(selectedBank.recallMinScore),
    );
  }, [selectedBank]);

  const traitValues: Record<TraitConfig['key'], number> = {
    skepticism,
    literalism,
    empathy,
  };
  const traitSetters: Record<TraitConfig['key'], (v: number) => void> = {
    skepticism: setSkepticism,
    literalism: setLiteralism,
    empathy: setEmpathy,
  };
  const switchValues: Record<RecallSwitchConfig['key'], boolean> = {
    recallPruneEnabled,
    recallDedupEnabled,
    preferObservations,
    recallGraphEnabled,
    linkIncrementalOnRetain,
  };
  const switchSetters: Record<RecallSwitchConfig['key'], (v: boolean) => void> = {
    recallPruneEnabled: setRecallPruneEnabled,
    recallDedupEnabled: setRecallDedupEnabled,
    preferObservations: setPreferObservations,
    recallGraphEnabled: setRecallGraphEnabled,
    linkIncrementalOnRetain: setLinkIncrementalOnRetain,
  };

  const handleSave = async (): Promise<void> => {
    if (!selectedBank) return;
    if (!name.trim()) {
      toast.error(t('toast.nameRequired'));
      return;
    }
    let recallMinScore: number | null = null;
    const minScoreRaw = recallMinScoreInput.trim();
    if (minScoreRaw !== '') {
      const parsed = Number(minScoreRaw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        toast.error(t('toast.minScoreInvalid'));
        return;
      }
      recallMinScore = parsed;
    }
    setSaving(true);
    try {
      const req: UpdateBankReq = {
        name: name.trim(),
        background,
        skepticism,
        literalism,
        empathy,
        recallPruneEnabled,
        recallDedupEnabled,
        preferObservations,
        recallGateEnabled,
        recallMinScore,
        recallSkillGateEnabled,
        recallGraphEnabled,
        linkIncrementalOnRetain,
      };
      await updateBank(selectedBank.id, req);
      toast.success(t('toast.saved'));
      await refresh();
    } catch (err) {
      logger.error('保存库档案失败', err);
      toast.error(getErrorMessage(err, t('toast.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (): Promise<void> => {
    if (!newName.trim()) {
      toast.error(t('toast.nameRequired'));
      return;
    }
    setCreating(true);
    try {
      const bank = await createBank({ name: newName.trim(), background: newBackground });
      toast.success(t('toast.created'));
      setNewName('');
      setNewBackground('');
      await refresh();
      selectBank(bank.id);
    } catch (err) {
      logger.error('创建记忆库失败', err);
      toast.error(getErrorMessage(err, t('toast.createFailed')));
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteBank = async (): Promise<void> => {
    if (!selectedBank || boundAgent === undefined) return;
    const deletedBankId: string = selectedBank.id;
    const deletedBankName: string = selectedBank.name;
    await deleteAgent(boundAgent.id);
    toast.success(t('danger.deleteBank.success', { name: deletedBankName }));
    const next: BankListItem | undefined = banks.find(
      (item: BankListItem) => item.id !== deletedBankId,
    );
    await refresh();
    if (next !== undefined) selectBank(next.id);
  };

  const handleResetConfig = async (): Promise<void> => {
    if (!selectedBank) return;
    // 名称与背景保留，只把可调项恢复默认；成功后 refresh() 会让 useEffect
    // 把表单同步到新值（与保存档案走同一套同步路径）
    await updateBank(selectedBank.id, {
      name: selectedBank.name,
      background: selectedBank.background,
      ...DEFAULT_BANK_CONFIG,
    });
    toast.success(t('danger.reset.success'));
    await refresh();
  };

  const deleteBankDisabledReason: string = agentsQuery.isError
    ? t('danger.deleteBank.lookupFailed')
    : t('danger.deleteBank.disabledReason');

  const refreshButton = (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        onClick={() => setImportOpen(true)}
        aria-label={t('importAria')}
      >
        <Upload aria-hidden />
        {t('importMemory')}
      </Button>
      {selectedBank && (
        <Button
          variant="outline"
          onClick={() => setExportOpen(true)}
          aria-label={t('exportAria')}
        >
          <Download aria-hidden />
          {t('exportMemory')}
        </Button>
      )}
      <Button
        variant="outline"
        size="icon"
        aria-label={t('refreshAria')}
        onClick={() => void refresh()}
      >
        <RefreshCw aria-hidden />
      </Button>
    </div>
  );

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Fingerprint}
      actions={refreshButton}
    >
      {loading && banks.length === 0 ? (
        <Card className="rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-9 w-24" />
          </CardContent>
        </Card>
      ) : error ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {error}
        </div>
      ) : selectedBank ? (
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-6 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {selectedBank.isShared && (
                  <Badge variant="secondary" className="gap-1.5">
                    <Globe2 className="h-3 w-3" aria-hidden />
                    {t('sharedBank')}
                  </Badge>
                )}
                <span className="text-xs font-medium text-muted-foreground">
                  BANK ID {selectedBank.id}
                </span>
              </div>
              {sparkSeries.length > 0 && (
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {t('trendCaption')}
                  </span>
                  <Sparkline series={sparkSeries} labels={sparkLabels} />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="bank-name">{t('nameLabel')}</Label>
                <Input
                  id="bank-name"
                  value={name}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
                  placeholder={t('namePlaceholder')}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="bank-background">{t('backgroundLabel')}</Label>
                <Textarea
                  id="bank-background"
                  value={background}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    setBackground(e.target.value)
                  }
                  placeholder={t('backgroundPlaceholder')}
                  rows={3}
                />
              </div>
            </div>

            <div className="flex flex-col gap-6">
              {TRAITS.map((trait: TraitConfig) => (
                <div key={trait.key} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor={`trait-${trait.key}`}>{t(`traits.${trait.key}.label`)}</Label>
                    <span className="font-mono text-sm text-primary">
                      {t(`traitLevels.${traitLevelOf(traitValues[trait.key])}`)}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {traitValues[trait.key]}
                      </span>
                    </span>
                  </div>
                  <Slider
                    id={`trait-${trait.key}`}
                    value={[traitValues[trait.key]]}
                    min={10}
                    max={90}
                    step={20}
                    onValueChange={(vals: number[]) => traitSetters[trait.key](vals[0] ?? 50)}
                    aria-label={t(`traits.${trait.key}.label`)}
                  />
                  <p className="text-xs text-muted-foreground">{t(`traits.${trait.key}.hint`)}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-4">
              {RECALL_SWITCHES.map((sw: RecallSwitchConfig) => (
                <div
                  key={sw.key}
                  className="flex items-center justify-between gap-4"
                >
                  <div className="flex flex-col gap-0.5">
                    <Label htmlFor={`switch-${sw.key}`}>{t(`recallSwitches.${sw.key}.label`)}</Label>
                    <p className="text-xs text-muted-foreground">
                      {t(`recallSwitches.${sw.key}.hint`)}
                    </p>
                  </div>
                  <Switch
                    id={`switch-${sw.key}`}
                    checked={switchValues[sw.key]}
                    onCheckedChange={(checked: boolean) =>
                      switchSetters[sw.key](checked)
                    }
                    aria-label={t(`recallSwitches.${sw.key}.label`)}
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="switch-recallGateEnabled">{t('gate.label')}</Label>
                <p className="text-xs text-muted-foreground">{t('gate.hint')}</p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="recall-min-score"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={recallMinScoreInput}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setRecallMinScoreInput(e.target.value)
                  }
                  placeholder="0.35"
                  disabled={!recallGateEnabled}
                  aria-label={t('gate.thresholdAria')}
                  className="w-24 font-mono"
                />
                <Switch
                  id="switch-recallGateEnabled"
                  checked={recallGateEnabled}
                  onCheckedChange={(checked: boolean) => setRecallGateEnabled(checked)}
                  aria-label={t('gate.label')}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="switch-recallSkillGateEnabled">{t('skillGate.label')}</Label>
                <p className="text-xs text-muted-foreground">{t('skillGate.hint')}</p>
              </div>
              <Switch
                id="switch-recallSkillGateEnabled"
                checked={recallSkillGateEnabled}
                onCheckedChange={(checked: boolean) =>
                  setRecallSkillGateEnabled(checked)
                }
                aria-label={t('skillGate.label')}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="font-mono text-xs text-muted-foreground">
                {t('createdAt', { time: formatDateTime(selectedBank.createdAt) })}
                <span className="mx-2">/</span>
                {t('agentCount', { count: selectedBank.agentCount })}
              </div>
              <Button onClick={() => void handleSave()} disabled={saving}>
                <Save aria-hidden />
                {saving ? t('saving') : t('save')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <p className="text-sm text-muted-foreground">{t('emptyHint')}</p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-bank-name">{t('nameLabel')}</Label>
              <Input
                id="new-bank-name"
                value={newName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewName(e.target.value)}
                placeholder={t('namePlaceholder')}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-bank-background">{t('backgroundLabel')}</Label>
              <Textarea
                id="new-bank-background"
                value={newBackground}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setNewBackground(e.target.value)
                }
                placeholder={t('backgroundPlaceholder')}
                rows={3}
              />
            </div>
            <div>
              <Button onClick={() => void handleCreate()} disabled={creating}>
                <Plus aria-hidden />
                {creating ? t('creating') : t('create')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {selectedBank ? (
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-6 p-6">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-medium">{t('danger.title')}</h2>
              <p className="text-xs text-muted-foreground">
                {t('danger.description')}
              </p>
            </div>

            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-sm font-medium">
                {t('danger.deleteBank.title')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('danger.deleteBank.hint')}
              </p>
              <DangerAction
                title={t('danger.deleteBank.title')}
                impact={
                  <>
                    <p>
                      {t('danger.deleteBank.impact', {
                        agent: boundAgent?.agentName ?? selectedBank.name,
                        bank: selectedBank.name,
                      })}
                    </p>
                    <p className="font-medium text-destructive">
                      {t('danger.deleteBank.irreversible')}
                    </p>
                  </>
                }
                confirm={{
                  kind: 'typeName',
                  expected: selectedBank.name,
                  prompt: t('danger.deleteBank.prompt'),
                  mismatch: t('danger.deleteBank.mismatch'),
                }}
                confirmLabel={t('danger.deleteBank.action')}
                cancelLabel={t('common:cancel')}
                busyLabel={t('danger.deleteBank.busy')}
                errorFallback={t('danger.deleteBank.failed')}
                triggerLabel={t('danger.deleteBank.action')}
                triggerIcon={<Trash2 aria-hidden />}
                triggerVariant="destructive"
                triggerSize="sm"
                triggerDisabled={boundAgent === undefined}
                triggerDisabledReason={
                  boundAgent === undefined && !agentsQuery.isLoading
                    ? deleteBankDisabledReason
                    : undefined
                }
                onConfirm={handleDeleteBank}
              />
            </div>

            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-sm font-medium">
                {t('danger.reset.title')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('danger.reset.hint')}
              </p>
              <DangerAction
                title={t('danger.reset.title')}
                impact={
                  <>
                    <p>{t('danger.reset.impact', { bank: selectedBank.name })}</p>
                    <p>{t('danger.reset.thresholdNote')}</p>
                  </>
                }
                confirm={{ kind: 'checkbox', label: t('danger.reset.checkbox') }}
                confirmLabel={t('danger.reset.action')}
                cancelLabel={t('common:cancel')}
                busyLabel={t('danger.reset.busy')}
                errorFallback={t('danger.reset.failed')}
                triggerLabel={t('danger.reset.action')}
                triggerIcon={<RotateCcw aria-hidden />}
                triggerVariant="outline"
                triggerSize="sm"
                onConfirm={handleResetConfig}
              />
            </div>

            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-sm font-medium">
                {t('danger.clear.title')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('danger.clear.hint')}
              </p>
              <div className="flex flex-col gap-1.5">
                <Button
                  variant="destructive"
                  size="sm"
                  disabled
                  className="w-fit"
                >
                  <Trash2 aria-hidden />
                  {t('danger.clear.action')}
                </Button>
                <p className="max-w-md break-words text-xs text-muted-foreground">
                  {t('danger.clear.disabledReason')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
      <ImportMemoryDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={(bankId: string) => {
          void refresh().then(() => selectBank(bankId));
        }}
      />
      <ExportMemoryDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        bank={selectedBank ?? null}
      />
    </PageShell>
  );
};

export default ProfilePage;
