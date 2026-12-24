import type { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { desc, eq } from 'drizzle-orm';
import {
  entities as entitiesTable,
  observations,
} from '@server/database/schema';
import {
  coerceStringArray,
  type AiService,
  type IntegrationDecision,
} from '../ai.service';
import type {
  BankDisposition,
  BankDispositionService,
} from '../bank-disposition';
import { bm25TermsOf } from '../bm25-tokenize';
import { filterEntitiesInText, tagEntities } from '../entity-tag';
import type { NewMemoryRef } from '../link-edges.shared';
import type { Speaker } from '@shared/api.interface';

/** 观察证据摘要的截断长度 */
const EVIDENCE_MAX_LENGTH = 80;

export interface ObservationIntegrationDeps {
  db: PostgresJsDatabase;
  logger: Logger;
  aiService: AiService;
  dispositionService: BankDispositionService;
}

/**
 * 观察整合：把本批新事实送 LLM 判定 new/strengthen/weaken/extend/ignore，
 * 写观察时回填 source_ids 与 occurred_at 上卷（取所吸收源事实最大发生时间）。
 */
export async function integrateObservations(
  deps: ObservationIntegrationDeps,
  bankId: string,
  newFacts: { content: string; id: string; occurredAt?: string }[],
  entityNames: string[],
  speaker: Speaker | null = null,
  context: string | null = null,
  tags: string[] = [],
): Promise<NewMemoryRef[]> {
  const { db, aiService, dispositionService } = deps;
  if (newFacts.length === 0) return [];
  const createdObservationRefs: NewMemoryRef[] = [];
  const entityRows = await db
    .select({ name: entitiesTable.name, aliases: entitiesTable.aliases })
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, bankId));
  const existing = await db
    .select()
    .from(observations)
    .where(eq(observations.bankId, bankId))
    .orderBy(desc(observations.createdAt))
    .limit(10);

  const existingLines = existing
    .map(
      (o: typeof observations.$inferSelect) =>
        `[${o.id}] ${o.statement} (confidence=${o.confidence})`,
    )
    .join('\n');
  const newLines = newFacts
    .map(
      (f: { content: string; id: string }, i: number) =>
        `#${i + 1} ${f.content}`,
    )
    .join('\n');
  const inputText = `新证据：\n${newLines}\n\n既有观察：\n${existingLines}`;
  const disposition: BankDisposition =
    await dispositionService.resolve(bankId);
  const decisions = await aiService.integrate(inputText, disposition);

  const summary = newFacts
    .map((f: { content: string; id: string; occurredAt?: string }) => f.content)
    .join('；')
    .slice(0, EVIDENCE_MAX_LENGTH);
  const byId = new Map(
    existing.map((o: typeof observations.$inferSelect) => [o.id, o]),
  );

  const sourceIdsFor = (decision: IntegrationDecision): string[] => {
    const ids: string[] = [];
    for (const idx of decision.factIndexes) {
      const fact = newFacts[idx - 1];
      if (fact) ids.push(fact.id);
    }
    return ids;
  };

  // occurred_at 上卷：观察的发生时间取所吸收源事实的最大发生时间，无则置空
  const factById = new Map(
    newFacts.map(
      (f: { content: string; id: string; occurredAt?: string }) => [f.id, f],
    ),
  );
  const rollupOccurredAt = (decision: IntegrationDecision): Date | null => {
    const times: number[] = [];
    for (const id of sourceIdsFor(decision)) {
      const raw = factById.get(id)?.occurredAt ?? '';
      if (raw === '') continue;
      const time = new Date(raw).getTime();
      if (Number.isFinite(time)) times.push(time);
    }
    return times.length > 0 ? new Date(Math.max(...times)) : null;
  };

  for (const decision of decisions) {
    if (decision.action === 'new') {
      const insertedObs = await db
        .insert(observations)
        .values({
          bankId,
          statement: decision.statement,
          confidence: decision.confidence,
          evidence: [summary],
          proofCount: 1,
          occurredAt: rollupOccurredAt(decision),
          sourceIds: sourceIdsFor(decision),
          speaker,
          context,
          tags,
          bm25Terms: bm25TermsOf(decision.statement),
          entities: filterEntitiesInText(
            decision.statement,
            entityNames,
            entityRows,
          ),
          entitiesBackfilledAt: new Date(),
        })
        .returning({ id: observations.id });
      const newObs = insertedObs[0];
      if (newObs !== undefined) {
        createdObservationRefs.push({
          id: newObs.id,
          network: 'observation' as const,
          occurredAt:
            rollupOccurredAt(decision) === null
              ? null
              : new Date(rollupOccurredAt(decision) as Date).toISOString(),
        });
      }
      continue;
    }
    const target = byId.get(decision.observationId);
    if (!target) continue;
    if (decision.action === 'ignore') continue;

    const absorbedOcc = rollupOccurredAt(decision);
    const mergedOccurredAt =
      absorbedOcc === null
        ? target.occurredAt
        : target.occurredAt !== null &&
            target.occurredAt.getTime() > absorbedOcc.getTime()
          ? target.occurredAt
          : absorbedOcc;

    if (decision.action === 'strengthen') {
      await updateObservation(db, deps.logger, target.id, {
        occurredAt: mergedOccurredAt,
        proofCount: target.proofCount + 1,
        confidence: Math.min(1, target.confidence + 0.05),
        evidence: [...coerceStringArray(target.evidence), summary],
        sourceIds: [
          ...new Set([
            ...coerceStringArray(target.sourceIds),
            ...sourceIdsFor(decision),
          ]),
        ],
      });
    } else if (decision.action === 'weaken') {
      await updateObservation(db, deps.logger, target.id, {
        confidence: Math.max(0, target.confidence - 0.1),
      });
    } else if (decision.action === 'extend') {
      const extendEntities: string[] = await tagEntities(
        db,
        bankId,
        decision.statement,
        [
          ...new Set([...coerceStringArray(target.entities), ...entityNames]),
        ],
      );
      await updateObservation(db, deps.logger, target.id, {
        statement: decision.statement,
        bm25Terms: bm25TermsOf(decision.statement),
        entities: extendEntities,
        occurredAt: mergedOccurredAt,
        proofCount: target.proofCount + 1,
        evidence: [...coerceStringArray(target.evidence), summary],
        sourceIds: [
          ...new Set([
            ...coerceStringArray(target.sourceIds),
            ...sourceIdsFor(decision),
          ]),
        ],
      });
    }
  }
  return createdObservationRefs;
}

async function updateObservation(
  db: PostgresJsDatabase,
  logger: Logger,
  id: string,
  patch: Partial<typeof observations.$inferInsert>,
): Promise<void> {
  const updated = await db
    .update(observations)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(observations.id, id))
    .returning({ id: observations.id });
  if (updated.length === 0) {
    logger.warn(`观察 ${id} 更新未生效`);
  }
}
