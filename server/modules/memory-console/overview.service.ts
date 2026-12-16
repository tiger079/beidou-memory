import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  agents,
  consolidationRuns,
  contradictionPairs,
  documents,
  entities,
  experiences,
  invalidatedMemoryUnits,
  mentalModels,
  observations,
  relations,
  retainAudit,
  skillCandidates,
  skillCards,
  worldFacts,
} from '@server/database/schema';
import type {
  BankOverview,
  ConsolidationRun,
  GlobalOverview,
  OverviewGovernance,
  RetainAudit,
} from '@shared/api.interface';
import { toIso } from './serialize.util';
import { MemoryStatsService } from './memory-stats.service';
import { OpsService } from './ops.service';

const RECENT_AUDITS_LIMIT = 8;
const RECENT_RUNS_LIMIT = 5;

@Injectable()
export class OverviewService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly statsService: MemoryStatsService,
    private readonly opsService: OpsService,
  ) {}

  async globalOverview(days: number): Promise<GlobalOverview> {
    const ops = await this.opsService.getOverview();

    const [
      agentRows,
      relationRows,
      skillCardRows,
      candidateRows,
      documentRows,
      mentalModelRows,
      governance,
      recentAudits,
      recentRuns,
      daily,
    ] = await Promise.all([
      this.db.select({ cnt: count() }).from(agents),
      this.db.select({ cnt: count() }).from(relations),
      this.db.select({ cnt: count() }).from(skillCards),
      this.countPendingCandidates(null),
      this.db.select({ cnt: count() }).from(documents),
      this.db.select({ cnt: count() }).from(mentalModels),
      this.governanceCounts(null),
      this.recentAudits(null),
      this.recentRuns(null),
      this.statsService.dailyStats(null, days),
    ]);

    return {
      totals: {
        banks: ops.totals.banks,
        agents: agentRows[0]?.cnt ?? 0,
        worldFacts: ops.totals.facts,
        experiences: ops.totals.experiences,
        observations: ops.totals.observations,
        mentalModels: mentalModelRows[0]?.cnt ?? 0,
        entities: ops.totals.entities,
        relations: relationRows[0]?.cnt ?? 0,
        skillCards: skillCardRows[0]?.cnt ?? 0,
        skillCandidatesPending: candidateRows[0]?.cnt ?? 0,
        documents: documentRows[0]?.cnt ?? 0,
      },
      governance,
      daily,
      banks: ops.banks,
      recentAudits,
      recentRuns,
    };
  }

  async bankOverview(bankId: string, days: number): Promise<BankOverview> {
    const [
      agentRows,
      factRows,
      expRows,
      obsRows,
      mentalModelRows,
      entityRows,
      relationRows,
      skillCardRows,
      candidateRows,
      documentRows,
      auditRows,
      governance,
      recentAudits,
      recentRuns,
      daily,
    ] = await Promise.all([
      this.db
        .select({ cnt: count() })
        .from(agents)
        .where(eq(agents.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(worldFacts)
        .where(eq(worldFacts.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(experiences)
        .where(eq(experiences.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(observations)
        .where(eq(observations.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(mentalModels)
        .where(eq(mentalModels.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(entities)
        .where(eq(entities.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(relations)
        .where(eq(relations.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(skillCards)
        .where(eq(skillCards.bankId, bankId)),
      this.countPendingCandidates(bankId),
      this.db
        .select({ cnt: count() })
        .from(documents)
        .where(eq(documents.bankId, bankId)),
      this.db
        .select({ cnt: count() })
        .from(retainAudit)
        .where(eq(retainAudit.bankId, bankId)),
      this.governanceCounts(bankId),
      this.recentAudits(bankId),
      this.recentRuns(bankId),
      this.statsService.dailyStats(bankId, days),
    ]);

    return {
      totals: {
        agents: agentRows[0]?.cnt ?? 0,
        worldFacts: factRows[0]?.cnt ?? 0,
        experiences: expRows[0]?.cnt ?? 0,
        observations: obsRows[0]?.cnt ?? 0,
        mentalModels: mentalModelRows[0]?.cnt ?? 0,
        entities: entityRows[0]?.cnt ?? 0,
        relations: relationRows[0]?.cnt ?? 0,
        skillCards: skillCardRows[0]?.cnt ?? 0,
        skillCandidatesPending: candidateRows[0]?.cnt ?? 0,
        documents: documentRows[0]?.cnt ?? 0,
      },
      governance,
      recentAudits,
      recentRuns,
      daily,
    };
  }

  private async countPendingCandidates(bankId: string | null) {
    const where = bankId
      ? and(
          eq(skillCandidates.bankId, bankId),
          eq(skillCandidates.status, 'pending'),
        )
      : eq(skillCandidates.status, 'pending');
    return this.db.select({ cnt: count() }).from(skillCandidates).where(where);
  }

  private async governanceCounts(bankId: string | null): Promise<OverviewGovernance> {
    const bankFilter = bankId ?? null;
    const [contradictionRows, invalidatedRows, statusRows] = await Promise.all([
      this.db
        .select({ cnt: count() })
        .from(contradictionPairs)
        .where(
          bankFilter
            ? and(
                eq(contradictionPairs.bankId, bankFilter),
                eq(contradictionPairs.status, 'pending'),
              )
            : eq(contradictionPairs.status, 'pending'),
        ),
      this.db
        .select({ cnt: count() })
        .from(invalidatedMemoryUnits)
        .where(
          bankFilter
            ? and(
                eq(invalidatedMemoryUnits.bankId, bankFilter),
                isNull(invalidatedMemoryUnits.restoredAt),
              )
            : isNull(invalidatedMemoryUnits.restoredAt),
        ),
      this.db
        .select({ status: retainAudit.status, cnt: count() })
        .from(retainAudit)
        .where(bankFilter ? eq(retainAudit.bankId, bankFilter) : undefined)
        .groupBy(retainAudit.status),
    ]);

    let degraded = 0;
    let failed = 0;
    for (const row of statusRows) {
      if (row.status === 'degraded') degraded = Number(row.cnt);
      else if (row.status === 'failed') failed = Number(row.cnt);
    }

    return {
      contradictionsPending: contradictionRows[0]?.cnt ?? 0,
      invalidatedActive: invalidatedRows[0]?.cnt ?? 0,
      degradedAudits: degraded,
      failedAudits: failed,
    };
  }

  private async recentAudits(bankId: string | null): Promise<RetainAudit[]> {
    const rows = await this.db
      .select()
      .from(retainAudit)
      .where(bankId ? eq(retainAudit.bankId, bankId) : undefined)
      .orderBy(desc(retainAudit.createdAt))
      .limit(RECENT_AUDITS_LIMIT);
    return rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      source: row.source,
      rawDigest: row.rawDigest,
      hash: row.hash,
      status: row.status,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
    }));
  }

  private async recentRuns(bankId: string | null): Promise<ConsolidationRun[]> {
    const rows = await this.db
      .select()
      .from(consolidationRuns)
      .where(bankId ? eq(consolidationRuns.bankId, bankId) : undefined)
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(RECENT_RUNS_LIMIT);
    return rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      candidates: row.candidates,
      merged: row.merged,
      invalidated: row.invalidated,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
    }));
  }
}
