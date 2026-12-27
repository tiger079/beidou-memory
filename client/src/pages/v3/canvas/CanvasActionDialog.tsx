import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CanvasPatchAction,
  CanvasPatchReq,
  CanvasPatchResult,
} from '@shared/api.interface';
import { CANVAS_ACTION_LABELS } from '@shared/api.interface';
import { patchCanvas } from '@client/src/api/memory/canvas';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Textarea } from '@client/src/components/ui/textarea';
import { getErrorMessage } from '@client/src/utils/api-error';

interface CanvasActionDialogProps {
  bankId: string;
  /** 当前要执行的写入动作；null 表示弹窗关闭 */
  action: CanvasPatchAction | null;
  onClose: () => void;
}

const ACTION_TITLES: Record<CanvasPatchAction, string> = {
  promote: '晋升到常驻画布',
  rewrite: '改写画布片段',
  evict: '退居冷库',
};

const ACTION_DESCRIPTIONS: Record<CanvasPatchAction, string> = {
  promote: '把经过验证的约定写进画布；小节标题留空时追加到画布末尾。',
  rewrite: '原文片段需在画布中唯一命中，命中后整段替换为新文本。',
  evict: '从画布移除过时片段，可留一条指针行指向冷库原文。',
};

const trimOrUndefined = (value: string): string | undefined => {
  const trimmed: string = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const CanvasActionDialog = ({ bankId, action, onClose }: CanvasActionDialogProps) => {
  const queryClient = useQueryClient();
  const [heading, setHeading] = useState<string>('');
  const [oldText, setOldText] = useState<string>('');
  const [newText, setNewText] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [sourceRef, setSourceRef] = useState<string>('');
  const [leavePointer, setLeavePointer] = useState<string>('');

  // 弹窗关闭后清空表单，避免下次打开残留上一次输入
  useEffect(() => {
    if (action !== null) return;
    setHeading('');
    setOldText('');
    setNewText('');
    setReason('');
    setSourceRef('');
    setLeavePointer('');
  }, [action]);

  const mutation = useMutation<CanvasPatchResult, unknown, CanvasPatchReq>({
    mutationFn: (req: CanvasPatchReq) => patchCanvas(req),
    retry: false,
    onSuccess: async (result: CanvasPatchResult): Promise<void> => {
      const unverifiedNote: string =
        result.unverifiedRefs.length > 0
          ? `，含 ${result.unverifiedRefs.length} 条未验证引用（已标记 unverified）`
          : '';
      toast.success(`画布已更新到 r${result.revision}${unverifiedNote}`);
      onClose();
      await queryClient.invalidateQueries({ queryKey: ['v3-canvas', bankId] });
      await queryClient.invalidateQueries({ queryKey: ['v3-canvas-history', bankId] });
    },
    onError: (err: unknown): void => {
      toast.error(getErrorMessage(err, '更新常驻画布失败'));
    },
  });

  const pending: boolean = mutation.isPending;

  const canSubmit: boolean =
    action === 'promote'
      ? newText.trim() !== ''
      : action === 'rewrite'
        ? oldText.trim() !== '' && newText.trim() !== ''
        : action === 'evict'
          ? oldText.trim() !== ''
          : false;

  const missingHint: string =
    action === 'promote'
      ? '请填写新文本。'
      : action === 'rewrite'
        ? '请填写原文片段与新文本。'
        : action === 'evict'
          ? '请填写要退居冷库的原文片段。'
          : '';

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (action === null || !canSubmit || pending) return;
    mutation.mutate({
      bankId,
      action,
      heading: action === 'promote' ? trimOrUndefined(heading) : undefined,
      oldText: action === 'rewrite' || action === 'evict' ? trimOrUndefined(oldText) : undefined,
      newText: action === 'evict' ? undefined : trimOrUndefined(newText),
      reason: trimOrUndefined(reason),
      sourceRef: action === 'evict' ? undefined : trimOrUndefined(sourceRef),
      leavePointer: action === 'evict' ? trimOrUndefined(leavePointer) : undefined,
    });
  };

  return (
    <Dialog
      open={action !== null}
      onOpenChange={(open: boolean): void => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-w-xl">
        {action !== null && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{ACTION_TITLES[action]}</DialogTitle>
              <DialogDescription>{ACTION_DESCRIPTIONS[action]}</DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-3">
              {action === 'promote' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="canvas-action-heading">小节标题（可选）</Label>
                  <Input
                    id="canvas-action-heading"
                    value={heading}
                    onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                      setHeading(event.target.value)
                    }
                    placeholder="留空则追加到画布末尾"
                    disabled={pending}
                  />
                </div>
              )}

              {(action === 'rewrite' || action === 'evict') && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="canvas-action-old-text">原文片段（必填，需唯一命中）</Label>
                  <Textarea
                    id="canvas-action-old-text"
                    rows={3}
                    value={oldText}
                    onChange={(event: ChangeEvent<HTMLTextAreaElement>): void =>
                      setOldText(event.target.value)
                    }
                    placeholder="画布中要被改写或移除的原文片段"
                    disabled={pending}
                  />
                </div>
              )}

              {action !== 'evict' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="canvas-action-new-text">新文本（必填）</Label>
                  <Textarea
                    id="canvas-action-new-text"
                    rows={4}
                    value={newText}
                    onChange={(event: ChangeEvent<HTMLTextAreaElement>): void =>
                      setNewText(event.target.value)
                    }
                    placeholder="要写入画布的约定内容"
                    disabled={pending}
                  />
                </div>
              )}

              {action === 'evict' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="canvas-action-pointer">保留指针行（可选）</Label>
                  <Input
                    id="canvas-action-pointer"
                    value={leavePointer}
                    onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                      setLeavePointer(event.target.value)
                    }
                    placeholder="留空则不保留指针行"
                    disabled={pending}
                  />
                </div>
              )}

              {action !== 'evict' && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="canvas-action-source">引用来源（可选）</Label>
                  <Input
                    id="canvas-action-source"
                    value={sourceRef}
                    onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                      setSourceRef(event.target.value)
                    }
                    placeholder="mem:<uuid> 或 skill:<uuid>"
                    disabled={pending}
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="canvas-action-reason">理由（可选）</Label>
                <Input
                  id="canvas-action-reason"
                  value={reason}
                  onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                    setReason(event.target.value)
                  }
                  placeholder="记录这次修订的原因"
                  disabled={pending}
                />
              </div>
            </div>

            {!canSubmit && <p className="text-xs text-muted-foreground">{missingHint}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                取消
              </Button>
              <Button type="submit" disabled={!canSubmit || pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {`确认${CANVAS_ACTION_LABELS[action]}`}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CanvasActionDialog;
