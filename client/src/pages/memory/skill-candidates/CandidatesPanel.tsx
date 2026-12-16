import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Table, TableColumnsType } from '@client/src/platform/table';
import type {
  SkillCandidateStatus,
  SkillCandidateView,
  SkillClassifierAction,
} from '@shared/api.interface';
import { SKILL_CANDIDATE_STATUSES } from '@shared/api.interface';
import { useBanks } from '@client/src/components/memory/BankContext';
import { getErrorMessage } from '@client/src/utils/api-error';
import { toLocalTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import CandidateDetailDialog from './CandidateDetailDialog';
import {
  CANDIDATE_STATUS_BADGE_VARIANT,
  CLASSIFIER_ACTION_BADGE_CLASS,
  CLASSIFIER_ACTION_LABEL_KEYS,
  useSkillCandidateList,
  type CandidateStatusFilter,
} from './use-candidates';

const PAGE_SIZE = 10;

const STATUS_OPTIONS: { value: CandidateStatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'allStatuses' },
  ...SKILL_CANDIDATE_STATUSES.map((s: SkillCandidateStatus) => ({
    value: s,
    labelKey: `candidates.status.${s}`,
  })),
];

/** 与表格同构的加载骨架：5 行 */
const CandidateListSkeleton = () => (
  <div className="flex flex-col gap-3">
    {Array.from({ length: 5 }).map((_: unknown, i: number) => (
      <div key={i} className="flex items-center gap-4 rounded-xl border p-4">
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-5 w-16 rounded-md" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-5 w-16 rounded-md" />
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-14 rounded-md" />
      </div>
    ))}
  </div>
);

const CandidatesPanel = () => {
  const { t } = useTranslation('skillCards');
  const { selectedBankId } = useBanks();
  const [status, setStatus] = useState<CandidateStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<SkillCandidateView | null>(null);

  useEffect(() => {
    setPage(1);
    setStatus('all');
  }, [selectedBankId]);

  const listQuery = useSkillCandidateList({
    bankId: selectedBankId,
    status,
    page,
    pageSize: PAGE_SIZE,
  });

  const items: SkillCandidateView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const loading: boolean = listQuery.isFetching;
  const showSkeleton: boolean = listQuery.isLoading && !listQuery.isError;
  const error: string | null = listQuery.isError
    ? getErrorMessage(listQuery.error, t('candidates.loadFailed'))
    : null;

  const columns: TableColumnsType<SkillCandidateView> = [
    {
      title: t('candidates.columns.name'),
      dataIndex: 'name',
      key: 'name',
      fixed: 'left',
      width: 240,
      render: (name: string, record: SkillCandidateView) => (
        <div className="flex flex-col gap-1">
          <span className="font-medium break-words">{name}</span>
          <span className="font-mono text-xs text-muted-foreground">
            {record.fingerprint.slice(0, 12)}
          </span>
        </div>
      ),
    },
    {
      title: t('candidates.columns.classifierAction'),
      key: 'classifierAction',
      width: 120,
      render: (_: unknown, record: SkillCandidateView) => {
        const action: SkillClassifierAction = record.classifier.action;
        return (
          <Badge variant="outline" className={CLASSIFIER_ACTION_BADGE_CLASS[action]}>
            {t(CLASSIFIER_ACTION_LABEL_KEYS[action])}
          </Badge>
        );
      },
    },
    {
      title: t('candidates.columns.support'),
      key: 'support',
      width: 90,
      render: (_: unknown, record: SkillCandidateView) => (
        <span className="font-mono text-xs">{record.classifier.support}</span>
      ),
    },
    {
      title: t('candidates.columns.gain'),
      key: 'gain',
      width: 90,
      render: (_: unknown, record: SkillCandidateView) => (
        <span className="font-mono text-xs">{record.classifier.gain.toFixed(2)}</span>
      ),
    },
    {
      title: t('candidates.columns.status'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (s: SkillCandidateStatus) => (
        <Badge variant={CANDIDATE_STATUS_BADGE_VARIANT[s]}>
          {t(`candidates.status.${s}`)}
        </Badge>
      ),
    },
    {
      title: t('candidates.columns.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      render: (iso: string) => (
        <span className="text-xs text-muted-foreground">{toLocalTime(iso)}</span>
      ),
    },
    {
      title: t('candidates.columns.action'),
      key: 'action',
      fixed: 'right',
      width: 110,
      render: (_: unknown, record: SkillCandidateView) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDetail(record)}
          aria-label={t('candidates.detailAria', { name: record.name })}
        >
          {t('common:detail')}
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="candidate-status">{t('common:status')}</Label>
          <Select
            value={status}
            onValueChange={(v: string) => {
              setPage(1);
              setStatus(v as CandidateStatusFilter);
            }}
          >
            <SelectTrigger id="candidate-status" className="w-40">
              <SelectValue placeholder={t('allStatuses')} />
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

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">
            {t('candidates.title')}{' '}
            <span className="font-mono text-xs text-muted-foreground">
              {t('candidates.count', { count: total })}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => void listQuery.refetch()}>
                {t('common:retry')}
              </Button>
            </div>
          ) : showSkeleton ? (
            <CandidateListSkeleton />
          ) : (
            <Table
              columns={columns}
              dataSource={items}
              loading={loading}
              rowKey="id"
              scroll={{ x: 960, y: 500 }}
              pagination={{
                current: page,
                pageSize: PAGE_SIZE,
                total,
                onChange: (p: number) => setPage(p),
              }}
              locale={{
                emptyText: selectedBankId
                  ? t('candidates.empty')
                  : t('selectBankFirst'),
              }}
            />
          )}
        </CardContent>
      </Card>

      <CandidateDetailDialog candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
};

export default CandidatesPanel;
