import type { PostgresJsDatabase } from '@server/database/database.provider';
import { getTableColumns, inArray } from 'drizzle-orm';
import {
  experiences,
  observations,
  worldFacts,
} from '@server/database/schema';
import { coerceStringArray } from '../ai.service';
import type { MemoryRowData } from './recall.shared';
import { isSpeaker, type Speaker } from '@shared/api.interface';

const speakerOf = (value: string | null): Speaker | null =>
  value !== null && isSpeaker(value) ? value : null;

/** 列投影：排除 embedding（vector 文本形态约 15-20KB/行，召回只需元信息） */
const { embedding: _factEmbedding, ...factColumns } =
  getTableColumns(worldFacts);
const { embedding: _expEmbedding, ...expColumns } = getTableColumns(experiences);
const { embedding: _obsEmbedding, ...obsColumns } = getTableColumns(observations);

/** 按 id 批量取回三网络的召回元信息（无 N+1） */
export async function fetchRowMeta(
  db: PostgresJsDatabase,
  ids: string[],
): Promise<MemoryRowData[]> {
  const factRows = await db
    .select(factColumns)
    .from(worldFacts)
    .where(inArray(worldFacts.id, ids));
  const expRows = await db
    .select(expColumns)
    .from(experiences)
    .where(inArray(experiences.id, ids));
  const obsRows = await db
    .select(obsColumns)
    .from(observations)
    .where(inArray(observations.id, ids));
  const rows: MemoryRowData[] = [];
  for (const r of factRows) {
    rows.push({
      id: r.id,
      network: 'world_fact',
      content: r.content,
      sourceRef: r.source,
      diversityKey: r.source,
      occurredAt: r.occurredAt,
      createdAt: r.createdAt,
      confidence: null,
      entities: coerceStringArray(r.entities),
      refId: r.refId,
      datePrecision: r.datePrecision,
      speaker: speakerOf(r.speaker),
      tags: coerceStringArray(r.tags),
      context: r.context ?? null,
    });
  }
  for (const r of expRows) {
    rows.push({
      id: r.id,
      network: 'experience',
      content: r.content,
      sourceRef: r.agent,
      diversityKey: r.taskId ?? null,
      occurredAt: r.occurredAt,
      createdAt: r.createdAt,
      confidence: null,
      entities: coerceStringArray(r.entities),
      refId: r.refId,
      speaker: speakerOf(r.speaker),
      tags: coerceStringArray(r.tags),
      context: r.context ?? null,
    });
  }
  for (const r of obsRows) {
    rows.push({
      id: r.id,
      network: 'observation',
      content: r.statement,
      sourceRef: null,
      diversityKey: null,
      occurredAt: r.occurredAt,
      createdAt: r.createdAt,
      confidence: r.confidence,
      entities: coerceStringArray(r.entities),
      refId: null,
      proofCount: r.proofCount,
      speaker: speakerOf(r.speaker),
      tags: coerceStringArray(r.tags),
      context: r.context ?? null,
    });
  }
  return rows;
}
