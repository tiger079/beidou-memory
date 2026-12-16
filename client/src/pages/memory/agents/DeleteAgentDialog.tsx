import { useTranslation } from 'react-i18next';
import type { AgentRecord, BankListItem } from '@shared/api.interface';
import DangerAction from '@client/src/components/memory/DangerAction';
import { useBanks } from '@client/src/components/memory/BankContext';

interface DeleteAgentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: AgentRecord | null;
  /** 删除智能体：成功 resolve、失败 reject（弹窗内展示原因并允许重试） */
  onConfirm: () => Promise<void>;
}

/**
 * 删除智能体 = 删除该智能体的记忆库（后端 `AgentsService.cascadeDeleteBank`）。
 * 影响说明里必须写清库名与不可恢复，并交代「本版本没有只删智能体保留库的选项」。
 */
const DeleteAgentDialog = ({
  open,
  onOpenChange,
  agent,
  onConfirm,
}: DeleteAgentDialogProps) => {
  const { t } = useTranslation('agents');
  const { banks } = useBanks();

  const bank: BankListItem | undefined = banks.find(
    (item: BankListItem) => item.id === agent?.bankId,
  );
  // 库列表里查不到（已删/权限）就用库 id 兜底，不能让说明空着
  const bankLabel: string = bank?.name ?? agent?.bankId ?? '';

  return (
    <DangerAction
      open={open}
      onOpenChange={onOpenChange}
      title={t('deleteDialog.title', { name: agent?.agentName ?? '' })}
      impact={
        <>
          <p>{t('deleteDialog.description')}</p>
          <p>
            {t('deleteDialog.cascade', {
              bank: bankLabel,
              bankId: agent?.bankId ?? '',
            })}
          </p>
          <p className="font-medium text-destructive">
            {t('deleteDialog.irreversible')}
          </p>
          <p>{t('deleteDialog.noKeepOption')}</p>
        </>
      }
      confirm={{
        kind: 'typeName',
        expected: agent?.agentName ?? '',
        prompt: t('deleteDialog.typePrompt'),
        mismatch: t('deleteDialog.mismatch'),
      }}
      confirmLabel={t('deleteDialog.confirm')}
      cancelLabel={t('common:cancel')}
      busyLabel={t('deleteDialog.deleting')}
      errorFallback={t('deleteFailed')}
      confirmDisabled={agent === null}
      onConfirm={onConfirm}
    />
  );
};

export default DeleteAgentDialog;
