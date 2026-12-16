/**
 * 记忆间链接层 · 受控谓语与链接族分类（纯函数，不依赖数据库）
 * 双维度：relation_type（11 个受控谓语，边语义）× link_family（4 族，聚合口径），两轴正交
 */

export const RELATION_TYPES = [
  'other',
  'produces_or_owns',
  'used_for',
  'contains',
  'located_in',
  'part_of',
  'authored_by',
  'compatible_with',
  'temporal',
  'causes',
  'related_to',
] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export const LINK_FAMILIES = ['temporal', 'semantic', 'entity', 'causal'] as const;
export type LinkFamily = (typeof LINK_FAMILIES)[number];

/** v1.23.0 七型边类型：caused_by 有向（src=结果记忆 dst=原因记忆）；enables/prevents 仅定义不生产 */
export const LINK_TYPES = [
  'temporal',
  'semantic',
  'entity',
  'causes',
  'caused_by',
  'enables',
  'prevents',
] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  temporal: '时间先后',
  semantic: '语义相似',
  entity: '实体关联',
  causes: '导致',
  caused_by: '由…导致',
  enables: '使能',
  prevents: '阻止',
};

export const isLinkType = (v: string): v is LinkType =>
  (LINK_TYPES as readonly string[]).includes(v);

/** link_type → link_family 派生（写入时单点计算，family 仅作聚合统计列） */
export function familyOfLinkType(linkType: LinkType): LinkFamily {
  if (linkType === 'temporal') return 'temporal';
  if (linkType === 'semantic') return 'semantic';
  if (linkType === 'entity') return 'entity';
  return 'causal';
}

export const RELATION_TYPE_LABELS: Record<RelationType, string> = {
  other: '其他',
  produces_or_owns: '生产/拥有',
  used_for: '用于',
  contains: '包含',
  located_in: '位于',
  part_of: '属于部分',
  authored_by: '作者',
  compatible_with: '兼容',
  temporal: '时间',
  causes: '因果',
  related_to: '相关',
};

export const LINK_FAMILY_LABELS: Record<LinkFamily, string> = {
  temporal: '时间链',
  semantic: '语义近邻',
  entity: '实体关联',
  causal: '因果链',
};

/** 谓语 → 链接族：temporal→temporal、causes→causal，其余实体谓语归 entity；semantic 族仅出现在 memory_links 语义边 */
export const RELATION_FAMILY: Record<RelationType, LinkFamily> = {
  temporal: 'temporal',
  causes: 'causal',
  produces_or_owns: 'entity',
  used_for: 'entity',
  contains: 'entity',
  located_in: 'entity',
  part_of: 'entity',
  authored_by: 'entity',
  compatible_with: 'entity',
  related_to: 'entity',
  other: 'entity',
};

export const isRelationType = (v: string): v is RelationType =>
  (RELATION_TYPES as readonly string[]).includes(v);

export const isLinkFamily = (v: string): v is LinkFamily =>
  (LINK_FAMILIES as readonly string[]).includes(v);

/** 受控谓语分类：按优先级依次匹配，命中即返回，全不中归 other */
const RELATION_RULES: { type: RelationType; pattern: RegExp }[] = [
  { type: 'causes', pattern: /\bcaused[_\s]+by\b|\bcauses?\b|导致|引发|引起|致使|触发|造成/ },
  { type: 'temporal', pattern: /\btemporal\b|发生(在|于)|早于|晚于|之后|之前|先于|继于/ },
  { type: 'authored_by', pattern: /\bauthored?\b|\bwritten\b|作者|撰写|编写|发布者/ },
  { type: 'compatible_with', pattern: /\bcompatib(le|ility)\b|兼容|适配|互通/ },
  { type: 'part_of', pattern: /\bpart\s+of\b|\bbelongs?\s+to\b|组成部分|隶属于|隶属于的一部分/ },
  { type: 'contains', pattern: /\bcontains?\b|\bconsists?\s+of\b|包含|含有|包括|由.{0,20}组成/ },
  { type: 'located_in', pattern: /\blocated\s+in\b|\binstalled\s+(on|at)\b|位于|坐落|部署在/ },
  { type: 'produces_or_owns', pattern: /\bproduces?\b|\bmanufactures?\b|\bowns?\b|\bdevelops?\b|生产|制造|产出|拥有|所属/ },
  { type: 'used_for', pattern: /\bused\s+(for|to|in)\b|\bapplied\s+to\b|用于|用来|用途|适用于/ },
  { type: 'related_to', pattern: /\brelated\s+to\b|\bassociated\s+with\b|\blinked?\s+to\b|相关|关联|涉及|连接/ },
];

export function classifyRelation(text: string): RelationType {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return 'other';
  for (const rule of RELATION_RULES) {
    if (rule.pattern.test(normalized)) return rule.type;
  }
  return 'other';
}

export function familyOf(relationType: RelationType): LinkFamily {
  return RELATION_FAMILY[relationType];
}
