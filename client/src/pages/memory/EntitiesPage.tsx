import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GitMerge, Share2 } from 'lucide-react';
import { Table, TableColumnsType } from '@client/src/platform/table';
import { useQuery } from '@tanstack/react-query';
import type {
  EntityListItem,
  PageResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import ConstellationGraph from '@client/src/components/memory/ConstellationGraph';
import { listEntities } from '@client/src/api/memory/console';
import { bankHref } from '@client/src/components/memory/bank-views';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';

const PAGE_SIZE = 10;

const EntitiesPage = () => {
  const { t } = useTranslation('entities');
  const { selectedBankId } = useBanks();
  const navigate = useNavigate();

  // 分页与关键词在 URL 上（v1.82.0）：切视图/刷新/分享都保活
  const { page, q, setPage, setFilter } = useBankViewState();
  const [keyword, setKeyword] = useState(q);
  const appliedKeyword: string = q;

  const {
    data: entityPage,
    isLoading: tableLoading,
    error: tableQueryError,
    refetch: refetchEntities,
  } = useQuery<PageResult<EntityListItem>>({
    queryKey: ['memory', 'entities', selectedBankId, page, appliedKeyword],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<PageResult<EntityListItem>> => {
      try {
        return await listEntities({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          keyword: appliedKeyword.length > 0 ? appliedKeyword : undefined,
        });
      } catch (err) {
        logger.error('加载实体列表失败', err);
        throw err;
      }
    },
  });

  const items: EntityListItem[] = entityPage?.items ?? [];
  const total: number = entityPage?.total ?? 0;
  const tableError: string | null = tableQueryError
    ? getErrorMessage(tableQueryError, t('listLoadFailed'))
    : null;

  const columns: TableColumnsType<EntityListItem> = [
    {
      title: t('columns.name'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <span className="font-medium">{name}</span>,
    },
    {
      title: t('columns.aliases'),
      dataIndex: 'aliases',
      key: 'aliases',
      render: (aliases: string[]) => (
        <div className="flex flex-wrap items-center gap-1">
          {aliases.slice(0, 3).map((alias: string) => (
            <Badge
              key={alias}
              variant="secondary"
              className="font-mono text-xs font-semibold"
            >
              {alias}
            </Badge>
          ))}
          {aliases.length > 3 && (
            <span className="font-mono text-xs font-semibold text-muted-foreground">
              +{aliases.length - 3}
            </span>
          )}
          {aliases.length === 0 && <span className="text-sm text-muted-foreground">—</span>}
        </div>
      ),
    },
    {
      title: t('columns.refCount'),
      dataIndex: 'refCount',
      key: 'refCount',
      width: 120,
      align: 'right',
      render: (refCount: number) => <span className="font-mono text-primary">{refCount}</span>,
    },
  ];

  const handleSearch = () => {
    setFilter({ q: keyword.trim(), page: 1 });
  };

  if (!selectedBankId) {
    return (
      <PageShell title={t('title')} description={t('description')} icon={Share2}>
        <NoBankState
          title="还没有记忆库，暂时没有实体星座"
          description="实体与关系按库统计：接入第一个智能体后会自动创建记忆库，实体列表、引用次数与关系星座图随后出现在这里。"
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Share2}
    >
      {/* 搜索区 */}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          handleSearch();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entity-keyword">{t('keyword')}</Label>
          <Input
            id="entity-keyword"
            className="w-64"
            placeholder={t('keywordPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>
        <Button type="submit">{t('search')}</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate(bankHref(selectedBankId, 'entity-merge'))}
          disabled={!selectedBankId}
        >
          <GitMerge aria-hidden />
          {t('mergeGovernance')}
        </Button>
      </form>

      {/* 实体表格 */}
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('listTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {tableError ? (
            <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
              {tableError}
              <Button variant="outline" size="sm" onClick={() => void refetchEntities()}>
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
              loading={tableLoading}
              rowKey="id"
              scroll={{ x: 1000, y: 500 }}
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

      {/* 关系星座图：与记忆星座图同引擎（collide + 度数感知边长 + 标签去重） */}
      {selectedBankId ? (
        <ConstellationGraph bankId={selectedBankId} variant="entities" />
      ) : (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="text-base font-medium">{t('graphTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-[min(480px,65vh)] items-center justify-center px-4 text-center text-sm text-muted-foreground">
              {t('selectBankFirst')}
            </div>
          </CardContent>
        </Card>
      )}
    </PageShell>
  );
};

export default EntitiesPage;