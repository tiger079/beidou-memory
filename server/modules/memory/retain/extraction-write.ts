import { createHash } from 'node:crypto';

import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import { classifyRelation, familyOf } from '@shared/relation-taxonomy';
import {
  contentRefs,
  entities as entitiesTable,
  experiences,
  relations as relationsTable,
  worldFacts,
} from '@server/database/schema';
import {
  isSpeaker,
  type Speaker,
} from '@shared/api.interface';
import type { ExtractedFact, ExtractedMemory } from '../ai.service';
import { bm25TermsOf } from '../bm25-tokenize';
import { filterEntitiesInText } from '../entity-tag';
import type { NewMemoryRef } from '../link-edges.shared';
import { estimateTokens } from '../usage-metrics.service';
import {
  pickOccurredAt,
  pickOccurredEnd,
  type RetainExecuteParams,
} from './acceptance';
import type { DegradedChunkText } from './degraded-path';
import type { EntityResolution } from './entity-resolution';

/** 关系去重：同 (src, dst, relation) 已存在时仅在时间更新时刷 valid_from */
export async function planRelations(
  db: PostgresJsDatabase,
  bankId: string,
  validRelations: { src: string; dst: string; relation: string }[],
  occurredAt: Date | null,
): Promise<{
  toInsert: { src: string; dst: string; relation: string }[];
  toUpdate: { id: string; validFrom: Date }[];
}> {
  if (validRelations.length === 0) {
    return { toInsert: [], toUpdate: [] };
  }
  const endpointNames: string[] = [
    ...new Set(
      validRelations.flatMap(
        (r: { src: string; dst: string }): string[] => [r.src, r.dst],
      ),
    ),
  ];
  const existingRows = await db
    .select({
      id: relationsTable.id,
      src: relationsTable.src,
      dst: relationsTable.dst,
      relation: relationsTable.relation,
      validFrom: relationsTable.validFrom,
    })
    .from(relationsTable)
    .where(
      and(
        eq(relationsTable.bankId, bankId),
        or(
          inArray(relationsTable.src, endpointNames),
          inArray(relationsTable.dst, endpointNames),
        ),
      ),
    );
  const byKey = new Map<string, { id: string; validFrom: Date | null }>();
  for (const row of existingRows) {
    byKey.set(`${row.src}|${row.dst}|${row.relation}`, {
      id: row.id,
      validFrom: row.validFrom,
    });
  }

  const toInsert: { src: string; dst: string; relation: string }[] = [];
  const toUpdate: { id: string; validFrom: Date }[] = [];
  for (const rel of validRelations) {
    const key = `${rel.src}|${rel.dst}|${rel.relation}`;
    const existing = byKey.get(key);
    if (existing) {
      if (
        occurredAt !== null &&
        (existing.validFrom === null || occurredAt > existing.validFrom)
      ) {
        toUpdate.push({ id: existing.id, validFrom: occurredAt });
      }
      continue;
    }
    byKey.set(key, { id: '', validFrom: occurredAt });
    toInsert.push(rel);
  }
  return { toInsert, toUpdate };
}

export interface ExtractionWriteInput {
  req: RetainExecuteParams;
  extracted: ExtractedMemory;
  validRelations: { src: string; dst: string; relation: string }[];
  resolution: EntityResolution;
  degradedChunkTexts: DegradedChunkText[];
  fallbackOccurredAt: Date | null;
  globalOccurredAt: Date | null;
  /** v1.94.0 与 extracted.experiences 同序的归属（未定位到为 null） */
  experienceSpeakers: (Speaker | null)[];
}

/** 本批次写入的记忆引用（供增量建边钩子消费） */
export interface ExtractionWriteResult {
  insertedFactIds: string[];
  newMemoryRefs: NewMemoryRef[];
  degradedFactRefs: NewMemoryRef[];
  insertedExperienceRefs: NewMemoryRef[];
}

/**
 * 提取结果落库：三网络表 + 实体（新建/别名回填）+ 关系去重，
 * 部分块降级走 content_refs 占位（M5 offload）。副作用矩阵逐列见 dev-handbook §3。
 */
export async function writeExtractedMemories(
  db: PostgresJsDatabase,
  input: ExtractionWriteInput,
): Promise<ExtractionWriteResult> {
  const {
    req,
    extracted,
    validRelations,
    resolution,
    degradedChunkTexts,
    fallbackOccurredAt,
    globalOccurredAt,
    experienceSpeakers,
  } = input;
  const contextValue: string | null = req.context ?? null;
  const tagValues: string[] = Array.isArray(req.tags) ? req.tags : [];
  const speakerOf = (raw: string): Speaker | null =>
    isSpeaker(raw) ? raw : null;

  const bankEntityRows = await db
    .select({
      id: entitiesTable.id,
      name: entitiesTable.name,
      aliases: entitiesTable.aliases,
    })
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, req.bankId));
  const aliasById = new Map<string, unknown>(
    resolution.aliasUpdates.map(
      (u): [string, unknown] => [u.id, u.aliases],
    ),
  );
  const entityRowsForFilter: { name: string; aliases: unknown }[] = [
    ...bankEntityRows.map(
      (r: { id: string; name: string; aliases: unknown }) => ({
        name: r.name,
        aliases: aliasById.get(r.id) ?? r.aliases,
      }),
    ),
    ...resolution.newEntities.map((name: string) => ({
      name,
      aliases: [] as string[],
    })),
  ];
  const relationPlan = await planRelations(
    db,
    req.bankId,
    validRelations.map(
      (r: { src: string; dst: string; relation: string }) => ({
        src: resolution.nameMap.get(r.src) ?? r.src,
        dst: resolution.nameMap.get(r.dst) ?? r.dst,
        relation: r.relation,
      }),
    ),
    globalOccurredAt,
  );

  const factValues: (typeof worldFacts.$inferInsert)[] = extracted.facts.map(
    (fact: ExtractedFact) => {
      const own: string[] = resolution.resolvedNames.filter(
        (name: string): boolean =>
          fact.entities.some((e: string): boolean => {
            const mapped = resolution.nameMap.get(e) ?? e;
            return mapped.toLowerCase() === name.toLowerCase();
          }),
      );
      const tagged: string[] =
        own.length > 0
          ? own
          : filterEntitiesInText(
              fact.content,
              resolution.resolvedNames,
              entityRowsForFilter,
            );
      const startAt: Date | null =
        fallbackOccurredAt !== null
          ? fallbackOccurredAt
          : pickOccurredAt(fact.occurredAt, globalOccurredAt);
      return {
        bankId: req.bankId,
        content: fact.content,
        source: req.source,
        occurredAt: startAt,
        occurredEnd: pickOccurredEnd(fact.occurredEnd, startAt),
        entities: tagged,
        bm25Terms: bm25TermsOf(fact.content),
        entitiesBackfilledAt: new Date(),
        datePrecision: fact.datePrecision || null,
        causedBy: fact.causedBy,
        speaker: speakerOf(fact.speaker),
        context: contextValue,
        tags: tagValues,
      };
    },
  );

  let insertedFactIds: string[] = [];
  let newMemoryRefs: NewMemoryRef[] = [];
  const degradedFactRefs: NewMemoryRef[] = [];
  let insertedExperienceRefs: NewMemoryRef[] = [];
  const hasSpeakerInput: boolean =
    (req.speaker !== undefined && req.speaker !== null) ||
    (req.messages?.length ?? 0) > 0;
  await db.transaction(async (tx) => {
    // v1.94.0 来源原文留痕：只在带说话人/轮次的写入上存一份带标记原文，
    // 老调用零额外存储；同库同内容幂等，不重复占空间。
    if (hasSpeakerInput) {
      const contentHash: string = createHash('sha256')
        .update(req.content)
        .digest('hex');
      const existing = await tx
        .select({ id: contentRefs.id })
        .from(contentRefs)
        .where(
          and(
            eq(contentRefs.bankId, req.bankId),
            eq(contentRefs.refType, 'speaker_fulltext'),
            eq(contentRefs.contentHash, contentHash),
          ),
        )
        .limit(1);
      if (existing.length === 0) {
        await tx.insert(contentRefs).values({
          bankId: req.bankId,
          refType: 'speaker_fulltext',
          source: req.source,
          contentHash,
          fulltext: req.content,
          charCount: req.content.length,
          tokenEstimate: estimateTokens(req.content),
          speaker: req.speaker ?? null,
          context: contextValue,
          tags: tagValues,
        });
      }
    }
    if (factValues.length > 0) {
      const inserted = await tx
        .insert(worldFacts)
        .values(factValues)
        .returning({ id: worldFacts.id });
      insertedFactIds = inserted.map((r: { id: string }) => r.id);
      newMemoryRefs = factValues.map(
        (fact: typeof worldFacts.$inferSelect, i: number) => ({
          id: insertedFactIds[i] ?? '',
          network: 'world_fact' as const,
          occurredAt:
            fact.occurredAt === null || fact.occurredAt === undefined
              ? null
              : new Date(fact.occurredAt).toISOString(),
          causedBy: Array.isArray(fact.causedBy)
            ? (fact.causedBy as string[])
            : [],
        }),
      );
    }
    if (degradedChunkTexts.length > 0) {
      // 部分块降级与整体降级同构：原文转存 content_refs（M5 offload），
      // 网络行只存占位摘要 + refId，避免长文本污染四网络与检索
      for (const degraded of degradedChunkTexts) {
        const chunkHash: string = createHash('sha256')
          .update(degraded.text)
          .digest('hex');
        const refRows = await tx
          .insert(contentRefs)
          .values({
            bankId: req.bankId,
            refType: 'degraded_chunk',
            source: req.source,
            contentHash: chunkHash,
            fulltext: degraded.text,
            charCount: degraded.text.length,
            tokenEstimate: estimateTokens(degraded.text),
            speaker: req.speaker ?? null,
            context: contextValue,
            tags: tagValues,
          })
          .returning({ id: contentRefs.id });
        const refId = refRows[0].id;
        const placeholder = `[ref:${refId}] 分块降级原文（第 ${degraded.index} 块，${degraded.text.length} 字符），全文存于 content_refs，可用 GET /openapi/memory/agents/<agentId>/content-ref?refId=${refId} 取回`;
        const insertedChunk = await tx
          .insert(worldFacts)
          .values({
            bankId: req.bankId,
            content: placeholder,
            source: req.source,
            occurredAt: globalOccurredAt,
            entities: [] as string[],
            entitiesBackfilledAt: new Date(),
            bm25Terms: bm25TermsOf(placeholder),
            refId,
            speaker: req.speaker ?? null,
            context: contextValue,
            tags: tagValues,
          })
          .returning({ id: worldFacts.id });
        degradedFactRefs.push({
          id: insertedChunk[0].id,
          network: 'world_fact',
          refId,
          occurredAt:
            globalOccurredAt === null ? null : globalOccurredAt.toISOString(),
          skipSemantic: true,
        });
      }
    }
    if (extracted.experiences.length > 0) {
      const insertedExps = await tx
        .insert(experiences)
        .values(
          extracted.experiences.map((content: string, index: number) => ({
            bankId: req.bankId,
            content,
            agent: req.source,
            taskId: req.taskId ?? null,
            occurredAt: globalOccurredAt,
            entities: filterEntitiesInText(
              content,
              resolution.resolvedNames,
              entityRowsForFilter,
            ),
            bm25Terms: bm25TermsOf(content),
            entitiesBackfilledAt: new Date(),
            speaker: experienceSpeakers[index] ?? req.speaker ?? null,
            context: contextValue,
            tags: tagValues,
          })),
        )
        .returning({ id: experiences.id });
      insertedExperienceRefs = insertedExps.map((r: { id: string }) => ({
        id: r.id,
        network: 'experience' as const,
        occurredAt:
          globalOccurredAt === null ? null : globalOccurredAt.toISOString(),
      }));
    }
    if (resolution.newEntities.length > 0) {
      const batchAliasByName = new Map<string, string[]>(
        resolution.batchAliases.map(
          (b: { name: string; aliases: string[] }) => [b.name, b.aliases],
        ),
      );
      await tx
        .insert(entitiesTable)
        .values(
          resolution.newEntities.map((name: string) => ({
            bankId: req.bankId,
            name,
            aliases: batchAliasByName.get(name) ?? ([] as string[]),
          })),
        )
        .onConflictDoNothing({
          target: [entitiesTable.bankId, entitiesTable.name],
        });
    }
    for (const update of resolution.aliasUpdates) {
      await tx
        .update(entitiesTable)
        .set({ aliases: update.aliases })
        .where(eq(entitiesTable.id, update.id));
    }
    if (relationPlan.toInsert.length > 0) {
      await tx.insert(relationsTable).values(
        relationPlan.toInsert.map(
          (r: { src: string; dst: string; relation: string }) => ({
            bankId: req.bankId,
            src: r.src,
            dst: r.dst,
            relation: r.relation,
            relationType: classifyRelation(r.relation),
            linkFamily: familyOf(classifyRelation(r.relation)),
            validFrom: globalOccurredAt,
          }),
        ),
      );
    }
    for (const update of relationPlan.toUpdate) {
      await tx
        .update(relationsTable)
        .set({ validFrom: update.validFrom })
        .where(
          and(
            eq(relationsTable.id, update.id),
            or(
              isNull(relationsTable.validFrom),
              lt(relationsTable.validFrom, update.validFrom),
            ),
          ),
        );
    }
  });

  return {
    insertedFactIds,
    newMemoryRefs,
    degradedFactRefs,
    insertedExperienceRefs,
  };
}
