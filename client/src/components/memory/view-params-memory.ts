import type { BankView } from './bank-views';
import { bankHref } from './bank-views';

const STORAGE_KEY = 'beidou.viewParams';

type ViewSearchMap = Partial<Record<BankView, string>>;

const readMap = (): ViewSearchMap => {
  try {
    const raw: string | null = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as ViewSearchMap)
      : {};
  } catch {
    return {};
  }
};

const writeMap = (map: ViewSearchMap): void => {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 隐私模式下 sessionStorage 不可写：只影响「返回时恢复筛选」，不影响当前页
  }
};

/**
 * 每个视图上次用过的筛选（v1.82.0 A1）。
 *
 * 「记忆数据 → 实体 → 返回」要保留筛选与分页，但筛选存在 URL 里：从侧栏点回来
 * 只会带 `view`，URL 上的 `subTab/page/q` 就丢了。这里按视图记住上次的查询参数，
 * 侧栏跳转时再带上，等于把 URL 承载与保活两件事同时满足。
 *
 * 用 sessionStorage 而不是 localStorage：刷新保留（同一标签页），关掉标签页就忘。
 */
export function rememberViewParams(view: BankView, search: string): void {
  const map: ViewSearchMap = readMap();
  const params: URLSearchParams = new URLSearchParams(search);
  params.delete('view');
  const normalized: string = params.toString();
  if ((map[view] ?? '') === normalized) return;
  if (normalized) map[view] = normalized;
  else delete map[view];
  writeMap(map);
}

/** 侧栏/内链用的地址：当前库 + 视图 + 该视图上次的筛选（切库不沿用其它库的筛选）。 */
export function hrefForBankView(bankId: string, view: BankView): string {
  if (!bankId) return '/start';
  const base: string = bankHref(bankId, view);
  const saved: string | undefined = readMap()[view];
  return saved ? `${base}&${saved}` : base;
}
