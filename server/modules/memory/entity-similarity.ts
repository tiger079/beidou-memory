/**
 * 实体名相似度与归并判定（移植官方 entity_resolver 打分层的 name-only 保守版）。
 * 官方综合分 0.5×名称比 + 0.3×共现 + 0.2×时间 ≥ 0.6；本项目无共现统计，
 * 以「装饰核心相等」硬约束收紧误合并面（docs/dev-handbook.md v1.20.0）：
 * 双方剥装饰 IP → normalize → 剥厂商/类别词后（保留数字）核心完全相等才归并。
 * F1020≠F1030、OBS≠OBS-29、Ubuntu≠Ubuntu 24.04、UPS表≠UPS设备 全部否决。
 */

export const VENDOR_WORDS: readonly string[] = [
  'h3c',
  'secpath',
  '华为',
  'huawei',
  'cisco',
  '思科',
];

export const DEVICE_CATEGORY_WORDS: readonly string[] = [
  '防火墙',
  '交换机',
  '路由器',
];

const PUNCT_RE = /[\s\-_()（）[\]【】.,，:：/\\@×*#+·「」『』<>《》~]/g;
const DIGIT_RE = /\d+(?:\.\d+)*/g;
const IP_RE = /\d{1,3}(?:\.\d{1,3}){3}/g;
const LATIN_WORD_RE = /^[a-z0-9]+$/;

export function normalizeName(name: string): string {
  return name.toLowerCase().replace(PUNCT_RE, '');
}

export function trigramSet(name: string): Set<string> {
  const s = ` ${name.toLowerCase().trim()} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i += 1) out.add(s.slice(i, i + 3));
  return out;
}

export function trigramJaccard(a: string, b: string): number {
  return trigramJaccardSets(trigramSet(a), trigramSet(b));
}

export function trigramJaccardSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** difflib SequenceMatcher.ratio 近似：2×LCS/T */
export function nameRatio(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  const total = s1.length + s2.length;
  if (total === 0) return 1;
  const dp: number[][] = Array.from({ length: s1.length + 1 }, () =>
    new Array<number>(s2.length + 1).fill(0),
  );
  for (let i = 1; i <= s1.length; i += 1) {
    for (let j = 1; j <= s2.length; j += 1) {
      dp[i][j] =
        s1[i - 1] === s2[j - 1]
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return (2 * dp[s1.length][s2.length]) / total;
}

const STRIPPABLE_WORDS = [...VENDOR_WORDS, ...DEVICE_CATEGORY_WORDS].sort(
  (x: string, y: string) => y.length - x.length,
);

/**
 * 装饰词剥离：中文词任意位置；拉丁词允许前缀/后缀（h3cf1020 → f1020）
 * 与 token 边界中段（两侧非字母数字），禁止词中剥离（防 F1020 被剥出 f3）。
 */
function stripWordTokenSafe(input: string, word: string): string {
  if (!LATIN_WORD_RE.test(word)) return input.split(word).join('');
  let out = input;
  let changed = true;
  while (changed) {
    changed = false;
    if (out.startsWith(word) && out.length > word.length) {
      out = out.slice(word.length);
      changed = true;
      continue;
    }
    if (out.endsWith(word) && out.length > word.length) {
      out = out.slice(0, out.length - word.length);
      changed = true;
      continue;
    }
    let idx = out.indexOf(word);
    while (idx >= 0) {
      const before = idx > 0 ? out[idx - 1] : '';
      const after =
        idx + word.length < out.length ? out[idx + word.length] : '';
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
        out = out.slice(0, idx) + out.slice(idx + word.length);
        changed = true;
        break;
      }
      idx = out.indexOf(word, idx + 1);
    }
  }
  return out;
}

function stripWords(input: string): string {
  let out = input;
  let changed = true;
  while (out.length > 0 && changed) {
    changed = false;
    for (const word of STRIPPABLE_WORDS) {
      const next = stripWordTokenSafe(out, word);
      if (next !== out) {
        out = next;
        changed = true;
      }
    }
  }
  return out;
}

/** 装饰核心：剥 IP → normalize → 剥厂商/类别词，保留数字（入参为原始名） */
export function stripDecorative(name: string): string {
  return stripWords(normalizeName(name.replace(IP_RE, '')));
}

const VENDOR_GROUPS: readonly (readonly string[])[] = [
  ['h3c', 'secpath'],
  ['华为', 'huawei'],
  ['cisco', '思科'],
];

const GENERIC_CORES: readonly string[] = [
  // 泛核心词：剥装饰后只剩这类词时不足以证明是同一实体（如「核心交换机」
  // 与「Cisco核心10.253.30.6」核心都是「核心」，但可能压根不是同一台设备）。
  // 单侧带厂商词时厂商组守卫不设防（两侧都带才校验），故必须在此兜底。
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

function vendorGroupsOf(name: string): Set<number> {
  const lower = name.toLowerCase();
  const out = new Set<number>();
  VENDOR_GROUPS.forEach((words: readonly string[], gi: number) => {
    if (words.some((w: string) => lower.includes(w))) out.add(gi);
  });
  return out;
}

function categoriesOf(name: string): Set<string> {
  const out = new Set<string>();
  for (const w of DEVICE_CATEGORY_WORDS) if (name.includes(w)) out.add(w);
  return out;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

const DIGIT_HYPHEN_RE = /\d-|-\d/;
const VERSION_RE = /\d+\.\d+(?:\.\d+)*/g;

function versionKey(name: string): string {
  const matches = name.replace(IP_RE, '').match(VERSION_RE) ?? [];
  return [...matches].sort().join('|');
}

function hasVendorWord(name: string): boolean {
  const lower = name.toLowerCase();
  return VENDOR_WORDS.some((w: string) => lower.includes(w));
}

/**
 * 归并判定（name-only 保守版）：
 * ① normalize 相等（大小写/标点/空格变体）直接放行；
 * ② 装饰核心（剔 IP + 剥厂商/类别词，保留数字）相等非空且非泛词。
 * 守卫：数字-连字符结构冲突（P13≠P1-3）、厂商组冲突（H3C≠华为）、
 * 类别词冲突（防火墙≠路由器）、双侧 IP 不等；纯文本名（无数字无 IP）
 * 要求短名自带厂商词（封禁体系≠防火墙封禁体系，华为主墙=华为防火墙主墙）。
 */
export function diffIsDecorative(canonical: string, variant: string): boolean {
  const na = normalizeName(canonical);
  const nb = normalizeName(variant);
  if (na.length === 0 || nb.length === 0) return false;
  if (DIGIT_HYPHEN_RE.test(canonical) !== DIGIT_HYPHEN_RE.test(variant)) {
    return false;
  }
  if (na === nb) {
    const da = (canonical.match(/\d+/g) ?? []).join(',');
    const db = (variant.match(/\d+/g) ?? []).join(',');
    return da === db;
  }
  if (versionKey(canonical) !== versionKey(variant)) return false;
  const vgA = vendorGroupsOf(canonical);
  const vgB = vendorGroupsOf(variant);
  if (vgA.size > 0 && vgB.size > 0) {
    if (vgA.size !== vgB.size) return false;
    for (const g of vgA) if (!vgB.has(g)) return false;
  }
  const catA = categoriesOf(canonical);
  const catB = categoriesOf(variant);
  if (catA.size > 0 && catB.size > 0 && !setsEqual(catA, catB)) return false;
  const ipsA = new Set(canonical.match(IP_RE) ?? []);
  const ipsB = new Set(variant.match(IP_RE) ?? []);
  if (ipsA.size > 0 && ipsB.size > 0 && !setsEqual(ipsA, ipsB)) return false;
  const coreA = stripDecorative(canonical);
  const coreB = stripDecorative(variant);
  if (coreA.length === 0 || coreA !== coreB) return false;
  if (GENERIC_CORES.includes(coreA)) return false;
  const shorterName =
    canonical.length <= variant.length ? canonical : variant;
  const hasDigitOrIp =
    /\d/.test(shorterName) || ipsA.size > 0 || ipsB.size > 0;
  if (!hasDigitOrIp) {
    if (!hasVendorWord(shorterName)) return false;
  }
  return true;
}

/** 数字门（核心数字集合比较，与核心相等判定等价，保留供断言/调试） */
export function tokensCompatible(a: string, b: string): boolean {
  const da = new Set(stripDecorative(a).match(DIGIT_RE) ?? []);
  const db = new Set(stripDecorative(b).match(DIGIT_RE) ?? []);
  if (da.size !== db.size) return false;
  for (const d of da) if (!db.has(d)) return false;
  return true;
}

export const TRIGRAM_CANDIDATE_THRESHOLD = 0.3;

/** 既有实体归并判定：装饰核心相等即放行（强约束，无需再叠 ratio 硬门） */
export function canMergeIntoExisting(
  canonical: string,
  variant: string,
): boolean {
  return diffIsDecorative(canonical, variant);
}

/** 批内新名称聚类判定：与既有归并同一判定 */
export function canClusterNewNames(a: string, b: string): boolean {
  return diffIsDecorative(a, b);
}