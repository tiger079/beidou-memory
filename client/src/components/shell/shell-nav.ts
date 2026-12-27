import {
  Activity,
  Award,
  BookOpen,
  Boxes,
  Brain,
  BrainCircuit,
  Compass,
  Database,
  FileClock,
  FileText,
  FlaskConical,
  Gauge,
  GitMerge,
  Handshake,
  IdCard,
  Layers,
  ListChecks,
  Scale,
  ScrollText,
  Search,
  Settings,
  Settings2,
  Sparkles,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { viewOfLocation, type BankView } from '@client/src/components/memory/bank-views';
import { hrefForBankView } from '@client/src/components/memory/view-params-memory';

/**
 * 外壳导航的唯一事实源（v3 定稿）。
 *
 * 全局 6 组 11 项、库内 6 组 16 项，顺序即定稿顺序，不要按字母或路由重排。
 * 技能卡属于库内「记忆数据」，文档导入属于库内「运行」，均不在全局出现。
 * 标签走 `shell` 命名空间，新增项必须同时在 `locales/{zh-CN,en}/shell.ts` 补键。
 */
export interface ShellNavItem {
  id: string;
  labelKey: string;
  icon: LucideIcon;
  /** 全局页面：直接路径 */
  to?: string;
  /** 库内视图：地址由当前库 + 视图拼成 */
  view?: BankView;
}

export interface ShellNavGroup {
  id: string;
  titleKey: string;
  items: ShellNavItem[];
}

export const GLOBAL_GROUPS: ShellNavGroup[] = [
  {
    id: 'overview',
    titleKey: 'groups.overview',
    items: [{ id: 'overview', labelKey: 'items.overview', icon: Compass, to: '/' }],
  },
  {
    id: 'assets',
    titleKey: 'groups.assets',
    items: [
      { id: 'agents', labelKey: 'items.agents', icon: Boxes, to: '/agents' },
      { id: 'entities', labelKey: 'items.entities', icon: Database, to: '/entities' },
    ],
  },
  {
    id: 'runtime',
    titleKey: 'groups.runtime',
    items: [
      { id: 'tasks', labelKey: 'items.tasks', icon: ListChecks, to: '/operations' },
      { id: 'audit', labelKey: 'items.audit', icon: ScrollText, to: '/audit' },
      { id: 'ops', labelKey: 'items.opsVolume', icon: Gauge, to: '/ops' },
    ],
  },
  {
    id: 'governance',
    titleKey: 'groups.governance',
    items: [
      { id: 'governance', labelKey: 'items.governance', icon: Handshake, to: '/governance' },
    ],
  },
  {
    id: 'connect',
    titleKey: 'groups.connect',
    items: [
      { id: 'access', labelKey: 'items.access', icon: Activity, to: '/access' },
      { id: 'deploy', labelKey: 'items.deploy', icon: Settings2, to: '/deploy' },
    ],
  },
  {
    id: 'system',
    titleKey: 'groups.system',
    items: [
      { id: 'settings', labelKey: 'items.settings', icon: Settings, to: '/settings' },
      { id: 'version-notes', labelKey: 'items.versionNotes', icon: FileClock, to: '/version-notes' },
    ],
  },
];

export const BANK_GROUPS: ShellNavGroup[] = [
  {
    id: 'bank-home',
    titleKey: 'groups.bankOverview',
    items: [{ id: 'home', labelKey: 'items.bankOverview', icon: Compass, view: 'home' }],
  },
  {
    id: 'bank-data',
    titleKey: 'groups.bankData',
    items: [
      { id: 'memories', labelKey: 'items.memories', icon: Brain, view: 'memories' },
      { id: 'mental-models', labelKey: 'items.mentalModels', icon: BrainCircuit, view: 'mental-models' },
      { id: 'entities', labelKey: 'items.entitiesRelations', icon: Database, view: 'entities' },
      { id: 'skills', labelKey: 'items.skills', icon: Award, view: 'skills' },
      { id: 'canvas', labelKey: 'items.canvas', icon: BookOpen, view: 'canvas' },
    ],
  },
  {
    id: 'bank-retrieval',
    titleKey: 'groups.bankRetrieval',
    items: [
      { id: 'recall', labelKey: 'items.recall', icon: Search, view: 'recall' },
      { id: 'reflect', labelKey: 'items.reflect', icon: Sparkles, view: 'reflect' },
    ],
  },
  {
    id: 'bank-governance',
    titleKey: 'groups.bankGovernance',
    items: [
      { id: 'consolidation', labelKey: 'items.consolidation', icon: Layers, view: 'consolidation' },
      { id: 'contradictions', labelKey: 'items.contradictions', icon: Scale, view: 'contradictions' },
      { id: 'entity-merge', labelKey: 'items.entityMerge', icon: GitMerge, view: 'entity-merge' },
      { id: 'evolution', labelKey: 'items.evolution', icon: FlaskConical, view: 'evolution' },
    ],
  },
  {
    id: 'bank-runtime',
    titleKey: 'groups.bankRuntime',
    items: [
      { id: 'operations', labelKey: 'items.bankTasks', icon: ListChecks, view: 'operations' },
      { id: 'documents', labelKey: 'items.documents', icon: FileText, view: 'documents' },
      { id: 'audit', labelKey: 'items.bankAudit', icon: ScrollText, view: 'audit' },
    ],
  },
  {
    id: 'bank-config',
    titleKey: 'groups.bankConfig',
    items: [
      { id: 'config', labelKey: 'items.config', icon: Settings2, view: 'config' },
      { id: 'profile', labelKey: 'items.profile', icon: IdCard, view: 'profile' },
      { id: 'danger', labelKey: 'items.danger', icon: Trash2, view: 'danger' },
    ],
  },
];

export const ALL_GLOBAL_ITEMS: ShellNavItem[] = GLOBAL_GROUPS.flatMap((group) => group.items);

export const ALL_BANK_ITEMS: ShellNavItem[] = BANK_GROUPS.flatMap((group) => group.items);

/** 导航项地址：库内项需要当前库，没有库时落到老路径（由 `LegacyBankRedirect` 兜底）。 */
export function hrefOfItem(item: ShellNavItem, bankId: string | null): string {
  if (item.view) return hrefForBankView(bankId ?? '', item.view);
  return item.to ?? '/';
}

export interface ShellNavState {
  scope: 'global' | 'bank';
  activeId: string;
}

/** 当前地址落在哪套外壳、哪一项高亮。库内视图优先（含 `/banks/:id` 与老快捷入口）。 */
export function shellNavState(pathname: string, search: string): ShellNavState {
  const view: BankView | null = viewOfLocation(pathname, search);
  if (view) return { scope: 'bank', activeId: view };

  const normalized: string = pathname.replace(/\/+$/, '') || '/';
  const hit: ShellNavItem | undefined = ALL_GLOBAL_ITEMS.find((item) => {
    if (!item.to) return false;
    if (item.to === '/') return normalized === '/';
    return normalized === item.to || normalized.startsWith(`${item.to}/`);
  });
  return { scope: 'global', activeId: hit?.id ?? 'overview' };
}
