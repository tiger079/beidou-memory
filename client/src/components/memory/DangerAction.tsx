import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@client/src/components/ui/alert-dialog';
import { Button } from '@client/src/components/ui/button';
import { Checkbox } from '@client/src/components/ui/checkbox';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

/**
 * 危险动作的确认方式：
 * - `typeName`：必须逐字输入 `expected` 才能执行（删库/删智能体/破坏性修复）；
 * - `checkbox`：勾选一句影响确认（全量重建、重置配置）；
 * - `none`：直接确认，只留给影响可逆的降级场景。
 */
export type DangerConfirm =
  | {
      kind: 'typeName';
      /** 需要逐字输入的字符串（库名、智能体名、动作 id） */
      expected: string;
      /** 已翻译的提示句，例如「请输入库名以确认」 */
      prompt: string;
      /** 已翻译的不一致提示，例如「与库名不一致，无法执行」 */
      mismatch: string;
    }
  | { kind: 'checkbox'; label: string }
  | { kind: 'none' };

export interface DangerActionProps {
  /** 弹窗标题（已翻译） */
  title: string;
  /** 影响说明：支持多行、列表、强调，调用方决定内容 */
  impact: ReactNode;
  confirm: DangerConfirm;
  /** 确认按钮上的动作名（已翻译），不能只写「确定」 */
  confirmLabel: string;
  /** 取消按钮文案（已翻译） */
  cancelLabel: string;
  /** 执行中文案（已翻译），缺省沿用 confirmLabel */
  busyLabel?: string;
  /** 失败兜底文案（已翻译），真实原因优先取后端 error.message */
  errorFallback: string;
  /** 执行动作：返回 Promise，成功后由父组件决定是否保留弹窗 */
  onConfirm: () => Promise<void>;
  /** 执行成功后的回调（父组件在这里刷新列表/关闭弹窗） */
  onSuccess?: () => void;
  /** 外部禁用确认（例如父组件还有别的在途请求） */
  confirmDisabled?: boolean;
  /** 受控打开态；不传则由组件内部管理 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 自带触发按钮的文案；不传则不渲染触发按钮（纯受控用法） */
  triggerLabel?: string;
  triggerIcon?: ReactNode;
  triggerVariant?: 'destructive' | 'outline';
  triggerSize?: 'sm' | 'default';
  triggerDisabled?: boolean;
  /** 禁用原因（可见，不静默禁用） */
  triggerDisabledReason?: ReactNode;
  /** 禁用时按钮的 title（表格操作列等窄位置用，避免展开一段说明） */
  triggerTitle?: string;
}

/**
 * 危险动作的统一外壳：确认方式、执行中态、失败留窗可重试都由这里负责，
 * 调用方只描述「危险在哪」和「要执行什么」。组件内不含任何业务 api 调用。
 */
const DangerAction = ({
  title,
  impact,
  confirm,
  confirmLabel,
  cancelLabel,
  busyLabel,
  errorFallback,
  onConfirm,
  onSuccess,
  confirmDisabled = false,
  open,
  onOpenChange,
  triggerLabel,
  triggerIcon,
  triggerVariant = 'destructive',
  triggerSize = 'default',
  triggerDisabled = false,
  triggerDisabledReason,
  triggerTitle,
}: DangerActionProps) => {
  const [internalOpen, setInternalOpen] = useState<boolean>(false);
  const [typed, setTyped] = useState<string>('');
  const [checked, setChecked] = useState<boolean>(false);
  const [pending, setPending] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const inputId: string = useId();
  const checkboxId: string = useId();
  const checkboxLabelId: string = useId();

  const controlled: boolean = open !== undefined;
  const openState: boolean =
    controlled && open !== undefined ? open : internalOpen;

  // 每次打开都回到干净的确认态：上一次的输入与错误不应跟着带进来
  useEffect(() => {
    if (!openState) return;
    setTyped('');
    setChecked(false);
    setErrorText(null);
  }, [openState]);

  const setOpen = (next: boolean): void => {
    if (!controlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const matched: boolean =
    confirm.kind === 'typeName'
      ? typed.trim() === confirm.expected && confirm.expected.length > 0
      : confirm.kind === 'checkbox'
        ? checked
        : true;
  const canConfirm: boolean = matched && !pending && !confirmDisabled;

  const handleConfirm = async (): Promise<void> => {
    if (!canConfirm) return;
    setPending(true);
    setErrorText(null);
    try {
      await onConfirm();
      setOpen(false);
      onSuccess?.();
    } catch (err) {
      // 失败留在弹窗内：关闭对话框等于让人丢掉失败原因
      logger.error('危险操作执行失败', err);
      setErrorText(getErrorMessage(err, errorFallback));
    } finally {
      setPending(false);
    }
  };

  return (
    <AlertDialog open={openState} onOpenChange={setOpen}>
      {triggerLabel === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <AlertDialogTrigger asChild>
            <Button
              variant={triggerVariant}
              size={triggerSize}
              disabled={triggerDisabled}
              title={triggerTitle}
            >
              {triggerIcon}
              {triggerLabel}
            </Button>
          </AlertDialogTrigger>
          {triggerDisabled && triggerDisabledReason !== undefined ? (
            <p className="max-w-md break-words text-xs text-muted-foreground">
              {triggerDisabledReason}
            </p>
          ) : null}
        </div>
      )}

      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-start gap-2 text-base font-medium">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
              aria-hidden
            />
            <span className="break-words">{title}</span>
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2 break-words text-sm leading-relaxed text-muted-foreground">
              {impact}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {confirm.kind === 'typeName' ? (
          <div className="flex flex-col gap-2">
            <Label
              htmlFor={inputId}
              className="text-sm font-normal text-muted-foreground"
            >
              {confirm.prompt}
              <span className="ml-1 break-all font-mono text-xs text-destructive">
                {confirm.expected}
              </span>
            </Label>
            <Input
              id={inputId}
              value={typed}
              placeholder={confirm.expected}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              disabled={pending}
              aria-label={confirm.prompt}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setTyped(event.target.value)
              }
            />
            {typed.length > 0 && !matched ? (
              <p className="font-mono text-xs text-muted-foreground">
                {confirm.mismatch}
              </p>
            ) : null}
          </div>
        ) : null}

        {confirm.kind === 'checkbox' ? (
          <div className="flex items-start gap-2">
            <Checkbox
              id={checkboxId}
              checked={checked}
              disabled={pending}
              aria-labelledby={checkboxLabelId}
              onCheckedChange={(value: boolean | 'indeterminate') =>
                setChecked(value === true)
              }
              className="mt-0.5"
            />
            <Label
              id={checkboxLabelId}
              className="cursor-pointer text-sm font-normal leading-relaxed"
              onClick={() => {
                if (pending) return;
                setChecked((previous: boolean) => !previous);
              }}
            >
              {confirm.label}
            </Label>
          </div>
        ) : null}

        {errorText !== null ? (
          <p
            role="alert"
            className="break-words rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {errorText}
          </p>
        ) : null}

        <AlertDialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            variant="destructive"
            aria-label={confirmLabel}
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
          >
            {pending ? (busyLabel ?? confirmLabel) : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DangerAction;
