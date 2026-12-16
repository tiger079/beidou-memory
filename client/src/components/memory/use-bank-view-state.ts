import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { bankHref, bankIdOfPath, viewOfLocation, type BankView } from './bank-views';
import { rememberViewParams } from './view-params-memory';

/**
 * 库内视图的 URL 状态（v1.82.0）。
 *
 * 写 URL 走 `navigate(显式地址, { replace: true })`，不用 `useSearchParams` 的
 * setter：后者在本仓实测点了搜索但地址栏没有变化（浏览器里交互验证失败两次），
 * 而 `navigate` 的路径跳转在站内一直是好的。筛选这种高频更新一律 replace，
 * 切库/换视图才 push。
 *
 * 一次交互只能调一次 `setFilter`：多次调用各自基于「当前地址」算目标地址，
 * 后一次会把前一次的结果覆盖掉（`setQ` 后紧跟 `setPage` 就是这么丢 q 的）。
 */
export interface BankViewFilter {
  subTab: string;
  page: number;
  q: string;
  /** v1.94.0 说话人筛选（空串 = 全部） */
  speaker: string;
}

export interface BankViewState extends BankViewFilter {
  /** 合并式更新：未传的字段保持当前值 */
  setFilter: (updates: Partial<BankViewFilter>) => void;
  setSubTab: (subTab: string) => void;
  setPage: (page: number) => void;
  resetDetail: () => void;
}

const parsePage = (search: string): number => {
  const raw: number = Number(new URLSearchParams(search).get('page') ?? '1');
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1;
};

export const useBankViewState = (): BankViewState => {
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, search } = location;

  const view: BankView | null = viewOfLocation(pathname, search);
  const bankId: string = bankIdOfPath(pathname);
  const params: URLSearchParams = new URLSearchParams(search);
  const filter: BankViewFilter = {
    subTab: params.get('subTab') ?? '',
    page: parsePage(search),
    q: params.get('q') ?? '',
    speaker: params.get('speaker') ?? '',
  };

  // 记住本视图的筛选，侧栏返回时由 hrefForBankView 带回来
  useEffect(() => {
    if (view) rememberViewParams(view, search);
  }, [view, search]);

  const setFilter = useCallback(
    (updates: Partial<BankViewFilter>): void => {
      if (!view || !bankId) return;
      const next: BankViewFilter = {
        subTab: updates.subTab !== undefined ? updates.subTab : filter.subTab,
        page: updates.page !== undefined ? updates.page : filter.page,
        q: updates.q !== undefined ? updates.q : filter.q,
        speaker:
          updates.speaker !== undefined ? updates.speaker : filter.speaker,
      };
      navigate(bankHref(bankId, view, next), { replace: true });
    },
    [bankId, filter.page, filter.q, filter.speaker, filter.subTab, navigate, view],
  );

  return {
    ...filter,
    setFilter,
    setSubTab: useCallback(
      (subTab: string) => setFilter({ subTab, page: 1 }),
      [setFilter],
    ),
    setPage: useCallback((page: number) => setFilter({ page }), [setFilter]),
    resetDetail: useCallback(
      () => setFilter({ page: 1, q: '' }),
      [setFilter],
    ),
  };
};
