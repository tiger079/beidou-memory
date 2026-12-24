import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Ban, LogOut, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';

export type BankUnavailableKind = 'not-found' | 'forbidden' | 'deleted' | 'error';

const ICONS: Record<BankUnavailableKind, typeof Ban> = {
  'not-found': Ban,
  forbidden: ShieldAlert,
  deleted: Trash2,
  error: LogOut,
};

interface BankUnavailablePanelProps {
  kind: BankUnavailableKind;
  bankId: string;
  onRetry?: () => void;
}

/**
 * 库打不开时的说明面板（v1.82.0 A3）。
 *
 * 三种成因文案必须分开：**不存在**是链接拼错或旧书签，**无权限**是这个账号
 * 不该访问，**已被删除**是刚才还在、现在没了（级联删库）。混成一句「加载失败」
 * 会让人一直点重试。
 */
const BankUnavailablePanel = ({
  kind,
  bankId,
  onRetry,
}: BankUnavailablePanelProps) => {
  const { t } = useTranslation('bank');
  const Icon = ICONS[kind];
  return (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-base font-medium">{t(`unavailable.title.${kind}`)}</span>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(`unavailable.desc.${kind}`)}
        </p>
        <p className="break-all font-mono text-xs font-semibold text-muted-foreground">
          {t('unavailable.bankId')}: {bankId}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button asChild variant="outline">
            <Link to="/">{t('unavailable.backToList')}</Link>
          </Button>
          {onRetry && (
            <Button variant="ghost" onClick={onRetry}>
              {t('common:retry')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default BankUnavailablePanel;
