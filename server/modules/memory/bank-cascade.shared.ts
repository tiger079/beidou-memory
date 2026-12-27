/**
 * 记忆库级联删除原语（v1.33.0）：schema 中含 bank_id 的 27 张表删除清单与顺序
 * 在此单点维护（子表 → 智能体 → 库，按 FK 依赖序）。控制台删智能体与单测
 * 清理共用本原语，避免清单副本漂移（历史上已两次漏表：skill 系 6 张、link_build_runs）。
 * v1.96.0 新增 5 张：memory_canvas / memory_canvas_revisions / window_ledgers /
 * window_ledger_revisions / evolution_trials。
 */
import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  agents,
  banks,
  beliefEvents,
  consolidationRuns,
  contentRefs,
  contradictionPairs,
  documents,
  entities,
  entityMergeDecisions,
  experiences,
  evolutionTrials,
  invalidatedMemoryUnits,
  linkBuildRuns,
  memoryCanvas,
  memoryCanvasRevisions,
  mentalModels,
  memoryLinks,
  observations,
  relations,
  retainAudit,
  skillCandidates,
  skillCards,
  skillEvents,
  taskEpisodes,
  usageMetrics,
  windowLedgerRevisions,
  windowLedgers,
  worldFacts,
} from '@server/database/schema';

/**
 * 级联清除记忆库全部数据：子表 → 智能体 → 库，单事务。
 * agentId 缺省时按 bankId 删除挂载该库的全部智能体。
 */
export async function deleteBankCascade(
  db: PostgresJsDatabase,
  bankId: string,
  agentId?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(worldFacts).where(eq(worldFacts.bankId, bankId));
    await tx.delete(experiences).where(eq(experiences.bankId, bankId));
    await tx.delete(observations).where(eq(observations.bankId, bankId));
    await tx.delete(mentalModels).where(eq(mentalModels.bankId, bankId));
    await tx.delete(entities).where(eq(entities.bankId, bankId));
    await tx.delete(relations).where(eq(relations.bankId, bankId));
    await tx.delete(retainAudit).where(eq(retainAudit.bankId, bankId));
    await tx
      .delete(invalidatedMemoryUnits)
      .where(eq(invalidatedMemoryUnits.bankId, bankId));
    await tx
      .delete(consolidationRuns)
      .where(eq(consolidationRuns.bankId, bankId));
    await tx.delete(documents).where(eq(documents.bankId, bankId));
    await tx.delete(skillEvents).where(eq(skillEvents.bankId, bankId));
    await tx.delete(skillCandidates).where(eq(skillCandidates.bankId, bankId));
    await tx.delete(skillCards).where(eq(skillCards.bankId, bankId));
    // 阶段 3 数据流：episode 与候选池均引用 banks，须在删库之前清除
    await tx.delete(taskEpisodes).where(eq(taskEpisodes.bankId, bankId));
    await tx.delete(beliefEvents).where(eq(beliefEvents.bankId, bankId));
    await tx.delete(contentRefs).where(eq(contentRefs.bankId, bankId));
    await tx
      .delete(contradictionPairs)
      .where(eq(contradictionPairs.bankId, bankId));
    await tx.delete(usageMetrics).where(eq(usageMetrics.bankId, bankId));
    await tx.delete(memoryLinks).where(eq(memoryLinks.bankId, bankId));
    await tx.delete(linkBuildRuns).where(eq(linkBuildRuns.bankId, bankId));
    await tx
      .delete(entityMergeDecisions)
      .where(eq(entityMergeDecisions.bankId, bankId));
    // v1.96.0：常驻画布 / 窗口小账本 / 进化账本（均 FK 指向 banks）
    await tx
      .delete(memoryCanvasRevisions)
      .where(eq(memoryCanvasRevisions.bankId, bankId));
    await tx.delete(memoryCanvas).where(eq(memoryCanvas.bankId, bankId));
    await tx
      .delete(windowLedgerRevisions)
      .where(eq(windowLedgerRevisions.bankId, bankId));
    await tx.delete(windowLedgers).where(eq(windowLedgers.bankId, bankId));
    await tx
      .delete(evolutionTrials)
      .where(eq(evolutionTrials.bankId, bankId));
    const agentCond = agentId ? eq(agents.id, agentId) : eq(agents.bankId, bankId);
    await tx.delete(agents).where(agentCond);
    await tx.delete(banks).where(eq(banks.id, bankId));
  });
}
