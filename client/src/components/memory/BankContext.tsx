import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { BankListItem } from '@shared/api.interface';
import { listBanks } from '@client/src/api/memory/banks';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';
import i18n from '@client/src/i18n';
import {
  DEFAULT_BANK_VIEW,
  bankHref,
  bankIdOfPath,
  viewOfLocation,
} from './bank-views';

export const BANK_STORAGE_KEY = 'beidou.selectedBankId';

interface BankContextValue {
  banks: BankListItem[];
  selectedBank: BankListItem | null;
  selectedBankId: string;
  /** URL 里显式指定的库 id（只在 `/banks/:bankId` 上有值） */
  routeBankId: string;
  selectBank: (bankId: string) => void;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const BankContext = createContext<BankContextValue | null>(null);

const readStoredBankId = (): string => {
  try {
    return window.localStorage.getItem(BANK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
};

/**
 * 当前库的唯一事实源（v1.82.0 起以 URL 为准）。
 *
 * 优先级：`/banks/:bankId` 的路径参数 > localStorage > 列表里第一个非共享库。
 * 切库走 `navigate(..., push)`，后退能回到上一个库；localStorage 只作为
 * 「没带库 id 的入口」（`/`、老书签）的兜底记忆。
 */
export const BankProvider = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [banks, setBanks] = useState<BankListItem[]>([]);
  const [storedBankId, setStoredBankId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const routeBankId: string = useMemo(
    () => bankIdOfPath(location.pathname),
    [location.pathname],
  );

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const list: BankListItem[] = await listBanks();
      setBanks(list);
      setStoredBankId((prev: string) => {
        if (prev && list.some((b: BankListItem) => b.id === prev)) return prev;
        const stored: string = readStoredBankId();
        if (stored && list.some((b: BankListItem) => b.id === stored)) {
          return stored;
        }
        const first: BankListItem | undefined =
          list.find((b: BankListItem) => !b.isShared) ?? list[0];
        return first ? first.id : '';
      });
    } catch (err) {
      logger.error('加载记忆库列表失败', err);
      setError(getErrorMessage(err, i18n.t('bank:loadFailed')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // URL 是最强意图：进了某个库就记住它，之后没带库 id 的入口沿用它
  useEffect(() => {
    if (!routeBankId) return;
    try {
      window.localStorage.setItem(BANK_STORAGE_KEY, routeBankId);
    } catch {
      // 隐私模式下 localStorage 不可写：URL 仍然是事实源，不影响本次会话
    }
  }, [routeBankId]);

  const selectedBankId: string = routeBankId || storedBankId;

  const selectBank = useCallback(
    (bankId: string): void => {
      try {
        window.localStorage.setItem(BANK_STORAGE_KEY, bankId);
      } catch {
        // 同上：写不进去也不阻断切库
      }
      setStoredBankId(bankId);
      const view = viewOfLocation(location.pathname, location.search)
        ?? DEFAULT_BANK_VIEW;
      // push：切库是一次有意义的导航，后退要能回到上一个库
      navigate(bankHref(bankId, view));
    },
    [location.pathname, location.search, navigate],
  );

  const selectedBank: BankListItem | null =
    banks.find((b: BankListItem) => b.id === selectedBankId) ?? null;

  return (
    <BankContext.Provider
      value={{
        banks,
        selectedBank,
        selectedBankId,
        routeBankId,
        selectBank,
        loading,
        error,
        refresh,
      }}
    >
      {children}
    </BankContext.Provider>
  );
};

export const useBanks = (): BankContextValue => {
  const ctx = useContext(BankContext);
  if (!ctx) throw new Error('useBanks 必须在 BankProvider 内使用');
  return ctx;
};
