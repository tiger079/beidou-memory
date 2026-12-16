import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import type { MemoryGraphResponse, MemoryNetworkType } from '@shared/api.interface';
import { RELATION_FAMILY, isRelationType } from '@shared/relation-taxonomy';
import { getMemoryGraph } from '@client/src/api/memory/console';
import {
  CONSTELLATION_ENTITY_COLOR,
  CONSTELLATION_HUB_COLOR,
  CONSTELLATION_HUB_TOP_N,
  CONSTELLATION_MEMORY_COLORS,
  CONSTELLATION_MEMORY_RADII,
  CONSTELLATION_SKILL_COLOR,
  CONSTELLATION_SKILL_MIN_RADIUS,
  constellationEntityRadius,
} from '@client/src/components/memory/constellation-style';
import type { ConstellationLegendKey } from '@client/src/components/memory/constellation-style';
import { getErrorMessage } from '@client/src/utils/api-error';

/** 网络 → 图例/网络名 key（值即 common:network.* 的 key），渲染处 t() 出文案 */
export const CONSTELLATION_NETWORK_KEYS: Record<MemoryNetworkType, ConstellationLegendKey> = {
  world_fact: 'worldFact',
  experience: 'experience',
  observation: 'observation',
  mental_model: 'mentalModel',
};

export interface ConstellationNode {
  id: string;
  name: string;
  label: string;
  kind: 'entity' | 'skill' | 'memory';
  network?: MemoryNetworkType;
  content?: string;
  refCount?: number;
  r: number;
  color: string;
  degree: number;
  hub: boolean;
  x?: number;
  y?: number;
}

export interface ConstellationLink {
  source: string;
  target: string;
  kind: 'entity' | 'memory';
  relation?: string;
  /** 实体关系族（temporal / semantic / entity / causal），仅实体边有 */
  family?: string;
}

export interface ConstellationData {
  nodes: ConstellationNode[];
  links: ConstellationLink[];
  counts: { entities: number; relations: number; memories: number };
  fingerprint: string;
}

export const EMPTY_CONSTELLATION: ConstellationData = {
  nodes: [],
  links: [],
  counts: { entities: 0, relations: 0, memories: 0 },
  fingerprint: '',
};

const hashString = (value: string): string => {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
};

/** 内容指纹只包含 id 与边端点，不包含 react-query 返回的新对象身份。 */
export const fingerprintOfGraph = (graph: MemoryGraphResponse): string => {
  const parts: string[] = [
    ...graph.entities.map((entity) => `entity:${entity.id}:${entity.name}:`
      + `${entity.refCount}:${entity.isSkillCard === true ? 1 : 0}`),
    ...graph.memories.map((memory) => `memory:${memory.network}:${memory.id}:`
      + `${hashString(memory.content)}`),
    ...graph.relations.map(
      (relation) => `relation:${relation.id}:${relation.src}:${relation.dst}:`
        + `${relation.relationType ?? relation.relation}:${relation.linkFamily ?? ''}`,
    ),
    ...graph.memories.flatMap((memory) => memory.entities.map(
      (name) => `mention:${memory.network}:${memory.id}:${name}`,
    )),
  ].sort();
  return `${parts.length}:${hashString(parts.join('\u001f'))}`;
};

export const constellationGraphQueryKey = (
  bankId: string,
  withMemories: boolean,
): readonly ['constellation-graph', string, boolean] => [
  'constellation-graph',
  bankId,
  withMemories,
];

export const useMemoryGraph = (bankId: string, withMemories = true) => useQuery({
  queryKey: constellationGraphQueryKey(bankId, withMemories),
  queryFn: () => getMemoryGraph({ bankId, withMemories }),
  enabled: bankId.length > 0,
  staleTime: 5 * 60 * 1_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

interface UseConstellationDataResult {
  data: ConstellationData | null;
  isLoading: boolean;
  errorMessage: string | null;
  refetch: () => void;
}

export function useConstellationData(
  bankId: string,
  withMemories = true,
): UseConstellationDataResult {
  const { t } = useTranslation('graph');
  const query = useMemoryGraph(bankId, withMemories);
  const cachedDataRef = useRef<ConstellationData | null>(null);
  const cachedFingerprintRef = useRef('');
  const fingerprint = useMemo(
    () => (query.data ? fingerprintOfGraph(query.data) : ''),
    [query.data],
  );

  const data = useMemo<ConstellationData | null>(() => {
    const graph = query.data;
    if (!graph) {
      cachedDataRef.current = null;
      cachedFingerprintRef.current = '';
      return null;
    }
    if (cachedDataRef.current && cachedFingerprintRef.current === fingerprint) {
      return cachedDataRef.current;
    }

    const maxRef = graph.entities.reduce(
      (max: number, e) => Math.max(max, e.refCount),
      0,
    );
    const hubIds = new Set(
      [...graph.entities]
        .filter((e) => e.isSkillCard !== true)
        .sort((a, b) => b.refCount - a.refCount)
        .slice(0, CONSTELLATION_HUB_TOP_N)
        .map((e) => e.id),
    );

    const nodes: ConstellationNode[] = graph.entities.map((e) => {
      const isSkill = e.isSkillCard === true;
      const base = constellationEntityRadius(e.refCount, maxRef);
      return {
        id: e.id,
        name: e.name,
        label: e.name,
        kind: isSkill ? 'skill' : 'entity',
        refCount: e.refCount,
        r: isSkill ? Math.max(CONSTELLATION_SKILL_MIN_RADIUS, base) : base,
        color: isSkill
          ? CONSTELLATION_SKILL_COLOR
          : hubIds.has(e.id)
            ? CONSTELLATION_HUB_COLOR
            : CONSTELLATION_ENTITY_COLOR,
        degree: 0,
        hub: hubIds.has(e.id),
      };
    });
    const byName = new Map<string, string>();
    for (const e of graph.entities) byName.set(e.name, e.id);

    for (const m of graph.memories) {
      nodes.push({
        id: `${m.network}:${m.id}`,
        name: m.content.slice(0, 8),
        label: m.content.slice(0, 10),
        kind: 'memory',
        network: m.network,
        content: m.content,
        r: CONSTELLATION_MEMORY_RADII[m.network],
        color: CONSTELLATION_MEMORY_COLORS[m.network],
        degree: 0,
        hub: false,
      });
    }

    const links: ConstellationLink[] = [];
    const seen = new Set<string>();
    for (const r of graph.relations) {
      const s = byName.get(r.src);
      const t = byName.get(r.dst);
      if (!s || !t || s === t) continue;
      const key = `${s}|${t}|${r.relation}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({
        source: s,
        target: t,
        kind: 'entity',
        relation: r.relation,
        family:
          r.linkFamily ??
          (isRelationType(r.relation) ? RELATION_FAMILY[r.relation] : undefined),
      });
    }
    for (const m of graph.memories) {
      const nid = `${m.network}:${m.id}`;
      for (const name of m.entities) {
        const t = byName.get(name);
        if (!t || t === nid) continue;
        const key = `${nid}|${t}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ source: nid, target: t, kind: 'memory' });
      }
    }

    const degree = new Map<string, number>();
    for (const l of links) {
      degree.set(l.source, (degree.get(l.source) ?? 0) + 1);
      degree.set(l.target, (degree.get(l.target) ?? 0) + 1);
    }
    for (const n of nodes) n.degree = degree.get(n.id) ?? 0;

    const result: ConstellationData = {
      nodes,
      links,
      counts: {
        entities: graph.entities.length,
        relations: graph.relations.length,
        memories: graph.memories.length,
      },
      fingerprint,
    };
    cachedDataRef.current = result;
    cachedFingerprintRef.current = fingerprint;
    return result;
  }, [fingerprint, query.data]);

  return {
    data,
    isLoading: query.isLoading,
    errorMessage: query.isError
      ? getErrorMessage(query.error, t('loadFailed'))
      : null,
    refetch: () => {
      void query.refetch();
    },
  };
}
