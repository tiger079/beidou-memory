import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, NotebookPen } from 'lucide-react';
import { toast } from 'sonner';
import type {
  LedgerPatchMode,
  LedgerPatchReq,
  LedgerPatchResult,
} from '@shared/api.interface';
import { LEDGER_MODE_LABELS, LEDGER_PATCH_MODES, isLedgerPatchMode } from '@shared/api.interface';
import { patchLedger } from '@client/src/api/memory/canvas';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Textarea } from '@client/src/components/ui/textarea';
import { getErrorMessage } from '@client/src/utils/api-error';

interface LedgerWriteFormProps {
  bankId: string;
  windowKey: string;
  /** 当前小账本版本；提交时作为乐观锁 expectedVersion，版本变化由服务端 409 拒绝 */
  revision: number;
}

type TextChange = ChangeEvent<HTMLInputElement | HTMLTextAreaElement>;

const trimOrUndefined = (value: string): string | undefined => {
  const trimmed: string = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const handleChange =
  (setter: (value: string) => void) =>
  (event: TextChange): void => {
    setter(event.target.value);
  };

const Field = ({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={htmlFor}>{label}</Label>
    {children}
    {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
);

const LedgerWriteForm = ({ bankId, windowKey, revision }: LedgerWriteFormProps) => {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<LedgerPatchMode>('append');
  const [section, setSection] = useState<string>('');
  const [oldText, setOldText] = useState<string>('');
  const [newText, setNewText] = useState<string>('');
  const [summary, setSummary] = useState<string>('');
  const [reason, setReason] = useState<string>('');

  // 切换窗口时清空草稿，避免把上一个窗口的输入写进新窗口
  useEffect(() => {
    setSection('');
    setOldText('');
    setNewText('');
    setSummary('');
    setReason('');
  }, [windowKey]);

  const mutation = useMutation<LedgerPatchResult, unknown, LedgerPatchReq>({
    mutationFn: (req: LedgerPatchReq) => patchLedger(req),
    retry: false,
    onSuccess: async (result: LedgerPatchResult): Promise<void> => {
      if (result.changed) {
        toast.success(
          `小账本已更新到 r${result.revision}（${result.usedChars}/${result.maxChars} 字）`,
        );
      } else {
        toast.success('内容未变化');
      }
      setNewText('');
      setSummary('');
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger', bankId, windowKey] });
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger-history', bankId, windowKey] });
      await queryClient.invalidateQueries({ queryKey: ['v3-ledgers', bankId] });
    },
    onError: async (err: unknown): Promise<void> => {
      // 含 409 版本已变化：文案走 toast，并刷新内容让用户基于新版本重试
      toast.error(getErrorMessage(err, '写入小账本失败'));
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger', bankId, windowKey] });
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger-history', bankId, windowKey] });
    },
  });

  const pending: boolean = mutation.isPending;
  const canSubmit: boolean =
    !pending &&
    newText.trim() !== '' &&
    (mode !== 'set' || section.trim() !== '') &&
    windowKey !== '';

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canSubmit) return;
    mutation.mutate({
      bankId,
      windowKey,
      mode,
      section: mode === 'set' ? trimOrUndefined(section) : undefined,
      oldText: mode === 'replace' ? trimOrUndefined(oldText) : undefined,
      newText: newText.trim(),
      summary: trimOrUndefined(summary),
      reason: trimOrUndefined(reason),
      expectedVersion: revision,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-center gap-1.5 text-base font-medium">
        <NotebookPen className="h-4 w-4 text-muted-foreground" aria-hidden />
        写入小账本
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="写入模式" htmlFor="ledger-mode">
          <Select
            value={mode}
            onValueChange={(value: string): void => {
              if (isLedgerPatchMode(value)) setMode(value);
            }}
          >
            <SelectTrigger id="ledger-mode" className="w-full" aria-label="写入模式">
              <SelectValue placeholder="选择写入模式" />
            </SelectTrigger>
            <SelectContent>
              {LEDGER_PATCH_MODES.map((option: LedgerPatchMode) => (
                <SelectItem key={option} value={option}>
                  {LEDGER_MODE_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {mode === 'set' && (
          <Field label="小节标题（必填）" htmlFor="ledger-section">
            <Input
              id="ledger-section"
              value={section}
              onChange={handleChange(setSection)}
              placeholder="例如：当前进度"
              disabled={pending}
            />
          </Field>
        )}
      </div>

      {mode === 'replace' && (
        <Field label="被替换的原文片段" htmlFor="ledger-old-text" hint="留空或 * 表示整体覆盖。">
          <Textarea
            id="ledger-old-text"
            rows={3}
            value={oldText}
            onChange={handleChange(setOldText)}
            placeholder="要替换掉的旧片段"
            disabled={pending}
          />
        </Field>
      )}

      <Field label="写入内容（必填）" htmlFor="ledger-new-text">
        <Textarea
          id="ledger-new-text"
          rows={4}
          value={newText}
          onChange={handleChange(setNewText)}
          placeholder="要写入本窗口的内容"
          disabled={pending}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="摘要（可选）" htmlFor="ledger-summary">
          <Input
            id="ledger-summary"
            value={summary}
            onChange={handleChange(setSummary)}
            placeholder="一句话说明这次写入了什么"
            disabled={pending}
          />
        </Field>
        <Field label="理由（可选）" htmlFor="ledger-reason">
          <Input
            id="ledger-reason"
            value={reason}
            onChange={handleChange(setReason)}
            placeholder="记录这次写入的原因"
            disabled={pending}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          写入会以当前版本 r{revision} 作为乐观锁校验；版本已变化时会提示刷新后重试。
        </p>
        <Button type="submit" size="sm" disabled={!canSubmit}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          写入小账本
        </Button>
      </div>
    </form>
  );
};

export default LedgerWriteForm;
