import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { useBanks, BANK_STORAGE_KEY } from '@client/src/components/memory/BankContext';
import type { BankView } from '@client/src/components/memory/bank-views';

const readStoredBankId = (): string => {
  try {
    return window.localStorage.getItem(BANK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
};

/**
 * 老路径 → `/banks/:bankId?view=…`（v1.82.0）。
 *
 * `/memories`、`/entities` 这些地址继续可用：进来后按「当前库」拼出新地址并
 * `replace`，历史记录里不会留下这条中间态（后退不会在两个地址间来回弹）。
 * 还没有任何库时落到全局总览，不白屏。
 */
const LegacyBankRedirect = ({ view }: { view: BankView }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { banks, selectedBankId, loading, error } = useBanks();
  const hasBank: boolean =
    Boolean(selectedBankId) || Boolean(readStoredBankId());

  useEffect(() => {
    if (hasBank && selectedBankId) {
      const search: string = new URLSearchParams(
        new URLSearchParams(location.search),
      ).toString();
      const target: string =
        `/banks/${encodeURIComponent(selectedBankId)}?view=${view}` +
        (search ? `&${search}` : '');
      navigate(target, { replace: true });
      return;
    }
    if (!loading && banks.length === 0) {
      navigate('/start', { replace: true });
    }
  }, [banks.length, hasBank, loading, location.search, navigate, selectedBankId, view]);

  if (error) {
    return (
      <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-9 w-48 rounded-xl" />
      <Skeleton className="h-40 w-full rounded-3xl" />
    </div>
  );
};

export default LegacyBankRedirect;
