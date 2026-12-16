import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ScrollText } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Table, TableColumnsType } from '@client/src/platform/table';
import type { PageResult, RetainAudit } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import SourceTimeline from '@client/src/components/memory/SourceTimeline';
import AuditStatusBadge from '@client/src/components/memory/AuditStatusBadge';
import DegradedRetryPanel from '@client/src/components/memory/DegradedRetryPanel';
import { useBanks } from '@client/src/components/memory/BankContext';
import { listAudit } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTimeFull } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';

const PAGE_SIZE = 10;

type AuditStatusFilter =
  | 'all'
  | 'ok'
  | 'degraded'
  | 'failed'
  | 'processing'
  | 'extracting';

const STATUS_OPTIONS: { value: AuditStatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'filter.all' },
  { value: 'ok', labelKey: 'common:auditStatus.ok' },
  { value: 'processing', labelKey: 'common:auditStatus.processing' },
  { value: 'extracting', labelKey: 'common:auditStatus.extracting' },
  { value: 'degraded', labelKey: 'common:auditStatus.degraded' },
  { value: 'failed', labelKey: 'common:auditStatus.failed' },
];

const buildColumns = (t: TFunction): TableColumnsType<RetainAudit> => [
  {
    title: t('common:time'),
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 180,
    render: (createdAt: string) => (
      <span className="font-mono text-xs">{formatDateTimeFull(createdAt)}</span>
    ),
  },
  {
    title: t('common:source'),
    dataIndex: 'source',
    key: 'source',
    width: 160,
    render: (source: string) => (
      <span className="font-mono text-xs">{source}</span>
    ),
  },
  {
    title: t('columns.digest'),
    dataIndex: 'rawDigest',
    key: 'rawDigest',
    ellipsis: true,
    render: (rawDigest: string) => (
      <span title={rawDigest} className="block truncate">{rawDigest}</span>
    ),
  },
  {
    title: t('columns.hash'),
    dataIndex: 'hash',
    key: 'hash',
    width: 130,
    render: (hash: string) => <span className="font-mono text-xs">{hash.slice(0, 8)}</span>,
  },
  {
    title: t('common:status'),
    dataIndex: 'status',
    key: 'status',
    width: 110,
    render: (status: string) => <AuditStatusBadge status={status} />,
  },
];

const AuditPage = () => {
  const { t } = useTranslation('audit');
  const { selectedBankId } = useBanks();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AuditStatusFilter>('all');

  // 库切换：重置第 1 页
  useEffect(() => {
    setPage(1);
  }, [selectedBankId]);

  const auditQuery = useQuery<PageResult<RetainAudit>>({
    queryKey: ['memory', 'audit', selectedBankId, page, status],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<PageResult<RetainAudit>> => {
      try {
        return await listAudit({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          status: status === 'all' ? undefined : status,
        });
      } catch (err) {
        logger.error('加载写入审计失败', err);
        throw err;
      }
    },
  });

  const items: RetainAudit[] = auditQuery.data?.items ?? [];
  const total: number = auditQuery.data?.total ?? 0;
  const loading = auditQuery.isFetching;
  const error: string | null = auditQuery.isError
    ? getErrorMessage(auditQuery.error, t('loadFailed'))
    : null;

  const reload = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['memory', 'audit', selectedBankId] });
  };

  const handleStatusChange = (nextStatus: string) => {
    setStatus(nextStatus as AuditStatusFilter);
    setPage(1);
  };

  const columns: TableColumnsType<RetainAudit> = useMemo(() => buildColumns(t), [t]);

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={ScrollText}
    >
      <Tabs defaultValue="list" className="flex flex-col gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="list">{t('tabs.list')}</TabsTrigger>
          <TabsTrigger value="timeline">{t('tabs.timeline')}</TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="flex flex-col gap-4">
          {/* 状态过滤 */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="audit-status">{t('filter.status')}</Label>
              <Select value={status} onValueChange={handleStatusChange}>
                <SelectTrigger id="audit-status" className="w-40">
                  <SelectValue placeholder={t('filter.all')} />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {selectedBankId && (
            <DegradedRetryPanel
              bankId={selectedBankId}
              onRetried={() => reload()}
            />
          )}

          {/* 审计表格 */}
          <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('listCard')}</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
              {error}
              <Button variant="outline" size="sm" onClick={() => reload()}>
                {t('common:retry')}
              </Button>
            </div>
          ) : !selectedBankId ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {t('selectBankFirst')}
            </div>
          ) : (
            <Table
              columns={columns}
              dataSource={items}
              loading={loading}
              rowKey="id"
              scroll={{ x: 900, y: 500 }}
              locale={{ emptyText: t('empty') }}
              pagination={{
                current: page,
                pageSize: PAGE_SIZE,
                total,
                showSizeChanger: false,
                onChange: (nextPage: number) => setPage(nextPage),
              }}
            />
          )}
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="timeline">
          <SourceTimeline bankId={selectedBankId} />
        </TabsContent>
      </Tabs>
    </PageShell>
  );
};

export default AuditPage;
