/**
 * 库视图 ↔ 路径的单一事实源（v3 定稿）。
 *
 * 库内一级视图统一走 `/banks/:bankId?view=<视图>`，视图 id 采用 v3 定稿的 16 项
 * （home / memories / mental-models / entities / skills / recall / reflect /
 * consolidation / contradictions / entity-merge / operations / documents / audit /
 * config / profile / danger）。老地址保留为「快捷入口」，命中后由
 * `LegacyBankRedirect` 以 replace 跳到新地址，旧书签不会 404。
 */
export type BankView =
  | 'home'
  | 'memories'
  | 'mental-models'
  | 'entities'
  | 'skills'
  | 'recall'
  | 'reflect'
  | 'consolidation'
  | 'contradictions'
  | 'entity-merge'
  | 'operations'
  | 'documents'
  | 'audit'
  | 'config'
  | 'profile'
  | 'danger';

export const BANK_VIEWS: BankView[] = [
  'home',
  'memories',
  'mental-models',
  'entities',
  'skills',
  'recall',
  'reflect',
  'consolidation',
  'contradictions',
  'entity-merge',
  'operations',
  'documents',
  'audit',
  'config',
  'profile',
  'danger',
];

/**
 * 视图 → 老快捷入口路径。
 * `/agents`、`/entities`、`/audit`、`/ops` 已是全局页，不再作为库内快捷入口。
 */
export const BANK_VIEW_PATHS: Record<BankView, string> = {
  home: '/bank-overview',
  memories: '/memories',
  'mental-models': '/mental-models',
  entities: '/bank-entities',
  skills: '/skill-cards',
  recall: '/recall-debug',
  reflect: '/reflect',
  consolidation: '/consolidation',
  contradictions: '/contradictions',
  'entity-merge': '/entity-merge',
  operations: '/bank-tasks',
  documents: '/documents',
  audit: '/bank-audit',
  config: '/bank-config',
  profile: '/profile',
  danger: '/bank-danger',
};

export const DEFAULT_BANK_VIEW: BankView = 'home';

/** 历史视图 id / 路径 → v3 视图 id（旧书签的 `?view=` 也要认） */
const VIEW_ALIASES: Record<string, BankView> = {
  'bank-overview': 'home',
  'skill-cards': 'skills',
  ops: 'operations',
  agents: 'home',
};

const BANK_VIEW_IDS: readonly string[] = BANK_VIEWS;

const PATH_TO_VIEW: Record<string, BankView> = Object.entries(
  BANK_VIEW_PATHS,
).reduce<Record<string, BankView>>((acc, entry) => {
  const [view, path] = entry as [BankView, string];
  acc[path] = view;
  return acc;
}, {});

export const isBankView = (value: string | null | undefined): value is BankView =>
  typeof value === 'string' && BANK_VIEW_IDS.includes(value);

/** 认别名后的视图 id；不认识返回 null（调用方决定落点） */
export function normalizeBankView(value: string | null | undefined): BankView | null {
  if (!value) return null;
  if (isBankView(value)) return value;
  return VIEW_ALIASES[value] ?? null;
}

const BANK_ROUTE_RE = /^\/banks\/([^/]+)\/?$/;

/** `/banks/:bankId` 上的库 id；其它路由返回空串。 */
export function bankIdOfPath(pathname: string): string {
  const matched: RegExpExecArray | null = BANK_ROUTE_RE.exec(pathname);
  if (!matched) return '';
  return decodeURIComponent(matched[1]);
}

/** 当前 URL 表示哪一屏库内视图；全局页返回 null。 */
export function viewOfLocation(
  pathname: string,
  search: string,
): BankView | null {
  if (BANK_ROUTE_RE.test(pathname)) {
    const raw: string | null = new URLSearchParams(search).get('view');
    return normalizeBankView(raw) ?? DEFAULT_BANK_VIEW;
  }
  const normalized: string = pathname.replace(/\/+$/, '') || '/';
  return PATH_TO_VIEW[normalized] ?? null;
}

export interface BankHrefParams {
  subTab?: string | null;
  page?: number | null;
  q?: string | null;
  speaker?: string | null;
}

/** 库内视图地址；空值参数不写进 URL（保持链接干净、可比较）。 */
export function bankHref(
  bankId: string,
  view: BankView,
  params: BankHrefParams = {},
): string {
  if (!bankId) return '/start';
  const search: URLSearchParams = new URLSearchParams();
  search.set('view', view);
  if (params.subTab) search.set('subTab', params.subTab);
  if (typeof params.page === 'number' && params.page > 1) {
    search.set('page', String(params.page));
  }
  if (params.q) search.set('q', params.q);
  if (params.speaker) search.set('speaker', params.speaker);
  return `/banks/${encodeURIComponent(bankId)}?${search.toString()}`;
}
