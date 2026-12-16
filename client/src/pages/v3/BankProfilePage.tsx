import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Copy, Download, Fingerprint, Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { UpdateBankReq } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Slider } from '@client/src/components/ui/slider';
import { Textarea } from '@client/src/components/ui/textarea';
import { updateBank } from '@client/src/api/memory/banks';
import { snapTraitValue, traitLevelLabel } from '@client/src/utils/bank-trait';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import ExportMemoryDialog from '@client/src/pages/memory/ExportMemoryDialog';
import ImportMemoryDialog from '@client/src/pages/memory/ImportMemoryDialog';

type TraitKey = 'skepticism' | 'literalism' | 'empathy';

interface TraitDef {
  key: TraitKey;
  label: string;
  hint: string;
}

/** 三特质：作用于 retain 提取与观察整合，存储沿用 0-100，按 20 分一档吸附 */
const TRAITS: TraitDef[] = [
  {
    key: 'skepticism',
    label: '怀疑度',
    hint: '越高，提取出的事实越容易被标注为待验证。',
  },
  {
    key: 'literalism',
    label: '字面度',
    hint: '越高越贴近原话，越低越靠近归纳后的结论。',
  },
  {
    key: 'empathy',
    label: '共情度',
    hint: '只影响反思回答与观察措辞，不参与排序与阈值判定。',
  },
];

interface TraitRowProps {
  trait: TraitDef;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

/** 一行特质：左侧名称与说明，右侧吸附五档的滑杆 */
const TraitRow = ({ trait, value, disabled, onChange }: TraitRowProps) => (
  <div className="flex flex-col gap-2 border-b py-3 last:border-b-0">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={`trait-${trait.key}`} className="text-sm">
          {trait.label}
        </Label>
        <p className="text-xs text-muted-foreground">{trait.hint}</p>
      </div>
      <span className="shrink-0 font-mono text-sm text-foreground">
        {traitLevelLabel(value)}
        <span className="ml-2 text-xs text-muted-foreground">{value}</span>
      </span>
    </div>
    <Slider
      id={`trait-${trait.key}`}
      aria-label={trait.label}
      min={10}
      max={90}
      step={20}
      value={[value]}
      disabled={disabled}
      onValueChange={(next: number[]): void => {
        if (next.length > 0) onChange(next[0]);
      }}
      className="max-w-md"
    />
  </div>
);

const BankProfilePage = () => {
  const { banks, selectedBank, selectedBankId, loading, error, refresh, selectBank } = useBanks();
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [importOpen, setImportOpen] = useState<boolean>(false);

  const [name, setName] = useState<string>('');
  const [background, setBackground] = useState<string>('');
  const [skepticism, setSkepticism] = useState<number>(50);
  const [literalism, setLiteralism] = useState<number>(50);
  const [empathy, setEmpathy] = useState<number>(50);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedBank) return;
    setName(selectedBank.name);
    setBackground(selectedBank.background);
    setSkepticism(snapTraitValue(selectedBank.skepticism));
    setLiteralism(snapTraitValue(selectedBank.literalism));
    setEmpathy(snapTraitValue(selectedBank.empathy));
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
      toast.success('库档案已保存');
      await refresh();
    },
    onError: (err: unknown): void => {
      logger.error('保存库档案失败', err);
      setSaveError(getErrorMessage(err, '保存失败，请稍后重试'));
    },
  });

  const traitValues: Record<TraitKey, number> = { skepticism, literalism, empathy };
  const traitSetters: Record<TraitKey, (value: number) => void> = {
    skepticism: setSkepticism,
    literalism: setLiteralism,
    empathy: setEmpathy,
  };

  const handleSave = (): void => {
    if (!selectedBank) return;
    if (!name.trim()) {
      setSaveError('库名不能为空。');
      return;
    }
    setSaveError(null);
    saveMutation.mutate({
      name: name.trim(),
      background,
      skepticism,
      literalism,
      empathy,
    });
  };

  const handleCopyId = (): void => {
    if (!selectedBank) return;
    void navigator.clipboard
      ?.writeText(selectedBank.id)
      .then(() => toast.success('库 ID 已复制'))
      .catch(() => toast.error('复制失败，请手动选中'));
  };

  const body = (() => {
    if (loading && selectedBank === null) {
      return (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-24 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-40 rounded-3xl" />
        </div>
      );
    }

    if (error !== null && selectedBank === null) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={() => void refresh()}>
            重试
          </Button>
        </div>
      );
    }

    if (banks.length === 0 || selectedBank === null) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">
            还没有记忆库。记忆库随智能体注册创建，先去注册一个智能体。
          </p>
          <Button asChild variant="outline">
            <Link to="/agents" className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4" aria-hidden />
              去注册智能体
            </Link>
          </Button>
        </div>
      );
    }

    return (
      <>
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <h2 className="text-sm font-medium">库标识</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border px-4 py-3">
                <dt className="text-xs text-muted-foreground">库 ID</dt>
                <dd className="mt-1 flex items-center gap-1.5">
                  <code
                    className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                    title={selectedBank.id}
                  >
                    {selectedBank.id}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label="复制库 ID"
                    onClick={handleCopyId}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </dd>
              </div>
              <div className="rounded-2xl border px-4 py-3">
                <dt className="text-xs text-muted-foreground">创建时间</dt>
                <dd className="mt-1 font-mono text-xs text-foreground">
                  {formatDateTime(selectedBank.createdAt)}
                </dd>
              </div>
              <div className="rounded-2xl border px-4 py-3">
                <dt className="text-xs text-muted-foreground">可见范围</dt>
                <dd className="mt-1">
                  <Badge variant={selectedBank.isShared ? 'outline' : 'secondary'}>
                    {selectedBank.isShared ? '库共享' : '库私有'}
                  </Badge>
                </dd>
              </div>
              <div className="rounded-2xl border px-4 py-3">
                <dt className="text-xs text-muted-foreground">绑定智能体</dt>
                <dd className="mt-1 font-mono text-xs text-foreground">
                  {selectedBank.agentCount}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">库档案</h2>
              <span className="text-xs text-muted-foreground">
                保存后立即对该库的写入与回答生效
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bank-name" className="text-sm">
                库名
              </Label>
              <Input
                id="bank-name"
                value={name}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  setName(event.target.value)
                }
                placeholder="例如：防火墙日志分析专家"
                className="max-w-md"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bank-background" className="text-sm">
                背景
              </Label>
              <Textarea
                id="bank-background"
                value={background}
                onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setBackground(event.target.value)
                }
                placeholder="这个库服务的场景、使用者与已知约定"
                rows={4}
              />
            </div>

            <div>
              <h3 className="text-sm font-medium">库特质</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                五档吸附：每 20 分一档，50 为中性（不注入任何倾向）。
              </p>
              <div className="mt-2">
                {TRAITS.map((trait: TraitDef) => (
                  <TraitRow
                    key={trait.key}
                    trait={trait}
                    value={traitValues[trait.key]}
                    disabled={saveMutation.isPending}
                    onChange={traitSetters[trait.key]}
                  />
                ))}
              </div>
            </div>

            {saveError !== null && (
              <p role="alert" className="text-xs text-destructive">
                {saveError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={handleSave} disabled={saveMutation.isPending}>
                <Save aria-hidden />
                {saveMutation.isPending ? '保存中…' : '保存'}
              </Button>
              <Button variant="ghost" onClick={() => void refresh()} disabled={saveMutation.isPending}>
                放弃修改，重新读取
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-3 p-6">
            <h2 className="text-sm font-medium">整库导出 / 导入</h2>
            <p className="text-sm text-muted-foreground">
              导出可勾选分类（档案 / 记忆网络 / 关系图 / 技能卡）并输出 JSON 或 Markdown；导入接受 JSON
              导出文件（≤ 20MB、≤ 10 万条），永远新建一个库、不覆盖当前库。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setExportOpen(true)}>
                <Download className="h-4 w-4" aria-hidden />
                导出记忆
              </Button>
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" aria-hidden />
                导入记忆
              </Button>
            </div>
          </CardContent>
        </Card>
      </>
    );
  })();

  return (
    <PageShell
      title="库档案"
      description={
        selectedBank ? `${selectedBank.name} 的身份、体量与三特质` : '身份、体量与三特质'
      }
      icon={Fingerprint}
    >
      {body}
      <ExportMemoryDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        bank={selectedBank}
      />
      <ImportMemoryDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={(bankId: string): void => {
          void refresh().then(() => selectBank(bankId));
        }}
      />
    </PageShell>
  );
};

export default BankProfilePage;
