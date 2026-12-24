/**
 * 实体合并候选簇分级与风险标记（纯函数，无 IO）。
 *
 * 分级只描述「人工核验的必要性」，不改变任何合并判定：
 * 能不能合并仍由 entity-similarity 的 diffIsDecorative 六守卫决定，
 * 本文件只决定这一簇该排在哪一档、要提示哪些争点。
 */
import {
  ENTITY_MERGE_RISKS,
  type EntityMergeRisk,
  type EntityMergeTier,
} from '@shared/api.interface';
import { normalizeName, stripDecorative } from './entity-similarity';

/** 影响行数达到此值即标 high_impact（合并会改写大量记忆，值得单独确认） */
export const HIGH_IMPACT_ROWS = 100;

const VENDOR_WORDS: readonly string[] = [
  'h3c',
  'secpath',
  '华为',
  'huawei',
  'cisco',
  '思科',
  '深信服',
  '艾泰',
  '爱快',
];

const GENERIC_CORES: readonly string[] = [
  '核心',
  '主墙',
  '备墙',
  '主备',
  '设备',
  '表',
  '系统',
  '工具',
  '文件',
  '目录',
  '脚本',
  '用户',
  '节点',
  '任务',
  '队列',
  '单元',
  'json',
  '配置',
  'ubuntu',
  'kali',
];

const CATEGORY_WORDS: readonly string[] = [
  '防火墙',
  '交换机',
  '路由器',
  '探针',
  '服务器',
  '采集器',
];

const IP_RE = /\d{1,3}(?:\.\d{1,3}){3}/;
/** 路径/命令前缀符号：.git 与 git、+record-get 与 record-get 语义可能不同 */
const PATH_SYMBOL_RE = /^[.\\/+\-@*]|[/\\]$/;
const WILDCARD_RE = /[*?…]|\.\.\./;

function hasVendor(name: string): boolean {
  const lower = name.toLowerCase();
  return VENDOR_WORDS.some((w: string) => lower.includes(w));
}

function categoriesOf(name: string): Set<string> {
  const out = new Set<string>();
  for (const w of CATEGORY_WORDS) if (name.includes(w)) out.add(w);
  return out;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/** 单对名称的风险标记（不含影响行数，那是簇级信号） */
export function pairRisksOf(a: string, b: string): EntityMergeRisk[] {
  const out = new Set<EntityMergeRisk>();
  const va = hasVendor(a);
  const vb = hasVendor(b);
  if (va !== vb) out.add('vendor_one_side');

  const core = stripDecorative(a);
  if (core.length > 0 && GENERIC_CORES.includes(core)) out.add('generic_core');

  if (PATH_SYMBOL_RE.test(a.trim()) !== PATH_SYMBOL_RE.test(b.trim())) {
    out.add('path_symbol');
  }
  if (WILDCARD_RE.test(a) || WILDCARD_RE.test(b)) out.add('wildcard');

  const ca = categoriesOf(a);
  const cb = categoriesOf(b);
  if ((ca.size > 0 || cb.size > 0) && !setsEqual(ca, cb)) {
    out.add('category_diff');
  }

  const ia = IP_RE.test(a);
  const ib = IP_RE.test(b);
  if (ia !== ib) out.add('ip_one_side');

  const shorter = Math.min(a.length, b.length);
  const longer = Math.max(a.length, b.length);
  if (shorter > 0 && longer >= shorter * 2 && longer - shorter >= 4) {
    out.add('length_gap');
  }
  return ENTITY_MERGE_RISKS.filter((r: EntityMergeRisk) => out.has(r));
}

/**
 * 簇分级：
 * - caution：任一风险标记命中（需人工看证据判断是不是同一个实体）
 * - writing：normalize 后全部相等（纯大小写/空格/标点变体）
 * - decorative：其余（剥 IP/厂商/类别词后核心相等）
 */
export function tierOf(
  canonical: string,
  variants: string[],
  affectedRows: number,
): { tier: EntityMergeTier; risks: EntityMergeRisk[] } {
  const risks = new Set<EntityMergeRisk>();
  for (const v of variants) {
    for (const r of pairRisksOf(canonical, v)) risks.add(r);
  }
  if (affectedRows >= HIGH_IMPACT_ROWS) risks.add('high_impact');
  const ordered = ENTITY_MERGE_RISKS.filter((r: EntityMergeRisk) =>
    risks.has(r),
  );
  if (ordered.length > 0) return { tier: 'caution', risks: ordered };

  const norm = normalizeName(canonical);
  const allWriting = variants.every(
    (v: string) => normalizeName(v) === norm,
  );
  return { tier: allWriting ? 'writing' : 'decorative', risks: [] };
}

/** 簇稳定键：成员集排序后拼接，与展示顺序无关（裁决留痕幂等键） */
export function clusterKeyOf(canonical: string, variants: string[]): string {
  const members = [canonical, ...variants].map((n: string) => n.trim()).sort();
  return members.join('\u0001');
}
