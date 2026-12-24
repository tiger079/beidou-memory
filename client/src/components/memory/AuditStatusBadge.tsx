import { useTranslation } from 'react-i18next';
import { Badge } from '@client/src/components/ui/badge';

/** 写入审计状态徽章（AuditPage 与总览页共用同一套状态视觉） */
const AuditStatusBadge = ({ status }: { status: string }) => {
  const { t } = useTranslation('common');
  if (status === 'ok') {
    return (
      <Badge variant="outline" className="border-transparent bg-success/15 text-success">
        {t('auditStatus.ok')}
      </Badge>
    );
  }
  if (status === 'processing') {
    return (
      <Badge variant="outline" className="gap-1.5 border-transparent bg-info/15 text-info">
        <span className="bd-live" aria-hidden />
        {t('auditStatus.processing')}
      </Badge>
    );
  }
  if (status === 'extracting') {
    return (
      <Badge variant="outline" className="gap-1.5 border-transparent bg-info/15 text-info">
        <span className="bd-live" aria-hidden />
        {t('auditStatus.extracting')}
      </Badge>
    );
  }
  if (status === 'degraded') {
    return (
      <Badge variant="outline" className="border-transparent bg-warning/15 text-warning">
        {t('auditStatus.degraded')}
      </Badge>
    );
  }
  return <Badge variant="destructive">{t('auditStatus.failed')}</Badge>;
};

export default AuditStatusBadge;
