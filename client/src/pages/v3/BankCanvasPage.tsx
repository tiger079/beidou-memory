import { Layers } from 'lucide-react';
import NoBankState from '@client/src/components/memory/NoBankState';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Skeleton } from '@client/src/components/ui/skeleton';
import CanvasPanel from './canvas/CanvasPanel';
import LedgerPanel from './canvas/LedgerPanel';

/** 读取记忆库列表期间的同构占位：两块分区 ×（标题 + 摘要四格 + 内容块） */
const PanelsSkeleton = () => (
  <div className="flex flex-col gap-5 sm:gap-6">
    {[0, 1].map((panelIndex: number) => (
      <div key={panelIndex} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-64" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((tileIndex: number) => (
            <div
              key={tileIndex}
              className="rounded-2xl border border-border bg-card px-4 py-3"
            >
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-2 h-7 w-24" />
              <Skeleton className="mt-2 h-3 w-20" />
            </div>
          ))}
        </div>
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    ))}
  </div>
);

const BankCanvasPage = () => {
  const { selectedBankId: bankId, loading: banksLoading } = useBanks();

  return (
    <PageShell
      title="常驻画布"
      description="每库一份 SELF 小画布，以及按窗口划分的小账本；Agent 可主动晋升、改写、退居冷库，带硬字符预算、修订留痕与引用校验，可回滚到任意版本。"
      icon={Layers}
    >
      {banksLoading ? (
        <PanelsSkeleton />
      ) : bankId === '' ? (
        <NoBankState
          title="还没有可写入常驻画布的记忆库"
          description="常驻画布与窗口小账本按库隔离；接入智能体后会自动建库，再回到这里查看与编辑。"
        />
      ) : (
        <div className="flex flex-col gap-5 sm:gap-6">
          <CanvasPanel bankId={bankId} />
          <LedgerPanel bankId={bankId} />
        </div>
      )}
    </PageShell>
  );
};

export default BankCanvasPage;
