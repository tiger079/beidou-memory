import { useTranslation } from 'react-i18next';
import type { SetupFixActionInfo } from '@client/src/api/deploy-health/types';
import DangerAction from '@client/src/components/memory/DangerAction';

interface SetupFixConfirmDialogProps {
  action: SetupFixActionInfo | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 破坏性修复动作的二次确认：**必须手打动作 id 才能提交**。
 *
 * 只点「确认」的弹窗对 `rebuild-ann-columns` 这种不可回滚动作不够——
 * 手打 id 能让人真的读一遍动作名。提交的 `confirm` 与手打值同源，
 * 服务端要求 `confirm === action`，两边口径一致。
 *
 * 提交本身仍由页面 mutation 接管（含 409 `fix_in_progress` 接管轮询的分支），
 * 成功后页面把 action 置空，弹窗随之关闭。
 */
const SetupFixConfirmDialog: React.FC<SetupFixConfirmDialogProps> = ({
  action,
  busy,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation('system');

  return (
    <DangerAction
      open={action !== null}
      onOpenChange={(open: boolean) => {
        if (!open) onCancel();
      }}
      title={t('setupFix.title', { action: action?.label ?? '' })}
      impact={
        <>
          <p>{action?.description ?? ''}</p>
          <p className="font-medium text-destructive">{t('setupFix.warning')}</p>
        </>
      }
      confirm={{
        kind: 'typeName',
        expected: action?.id ?? '',
        prompt: t('setupFix.prompt'),
        mismatch: t('setupFix.mismatch'),
      }}
      confirmLabel={t('setupFix.confirm')}
      cancelLabel={t('common:cancel')}
      busyLabel={t('setupFix.busy')}
      errorFallback={t('setupFix.failed')}
      confirmDisabled={busy}
      onConfirm={() => {
        onConfirm();
        return Promise.resolve();
      }}
    />
  );
};

export default SetupFixConfirmDialog;
