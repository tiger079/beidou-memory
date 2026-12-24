import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { pgSqlStateOf } from '@server/common/utils/pg-errors';
import {
  ANN_PLAN_MIN_ROWS,
  annDisabledMessage,
  annIndexDegradedMessage,
  annNoVectorsMessage,
  annPlanExecutionMs,
  annPlanSql,
  annPlanText,
  planBankShare,
  planUsesAnnIndex,
  type AnnShadowHealth,
  type AnnShadowProbe,
} from '@server/modules/ai-providers/ann-shadow.check';
import {
  statusOfFindings,
  type SetupCheckStatus,
  type SetupFinding,
  type SetupGroupResult,
} from '../setup.types';

/**
 * 计划断言组：`EXPLAIN ANALYZE` **会真的执行查询**，必须带超时。
 *
 * 硬约束（v1.57.6 一期第 2 轮，v1.57.7 修订）：
 * - 在事务里 `SET LOCAL statement_timeout`（默认 5s，`SETUP_EXPLAIN_TIMEOUT_MS` 可调），
 *   会话级 SET 会残留在连接池里污染后续查询，禁止；
 * - 超时（SQLSTATE 57014）降级为不带 ANALYZE 的 `EXPLAIN`，**标 warn、不标红**，
 *   并写明「计划已确认但未实测耗时」；
 * - **数据量不足（world_facts < ANN_PLAN_MIN_ROWS）不算异常**：planner 必然扫描 + Sort，
 *   返回 `ok` + `plan-not-applicable`，否则全新部署永远无法全绿；
 * - 只有「计划之前的检查」（影子列形态 / 索引 / 计划参数）失败才叫「跳过」，
 *   `skippedBy` 记录真实原因码，不得复用一个计划结论码；
 * - 本组**不执行** `ANALYZE` / `VACUUM`（会改统计信息）；`ANALYZE` 只允许出现在
 *   建索引修复动作末尾。
 */

const STATEMENT_TIMEOUT_SQLSTATE = '57014';

/** 计划之前的检查：它们未就绪时 EXPLAIN 无论怎么跑都没意义 */
const BLOCKING_CODES: readonly string[] = [
  'column-mismatch',
  'index-missing',
  'plan-setting-missing',
];

/** 阻断项 → 该去修哪一组（体检页标题，便于直接对照） */
const GROUP_OF_CODE: Record<string, string> = {
  'column-mismatch': '影子列形态与缺口',
  'index-missing': '影子索引有效性',
  'plan-setting-missing': '计划参数',
};

export interface PlanVerdictInput {
  plan: string;
  share: number;
  analyzedMs: number | null;
  timedOut: boolean;
  timeoutMs: number;
}

export interface PlanVerdict {
  status: SetupCheckStatus;
  finding: SetupFinding;
}

/** 纯函数：把计划文本落成体检结论（单测覆盖超时降级不标红） */
export function verdictOfPlan(input: PlanVerdictInput): PlanVerdict {
  const pct: string = (input.share * 100).toFixed(1);

  if (input.timedOut) {
    return {
      status: 'warn',
      finding: {
        code: 'plan-timeout',
        severity: 'warn',
        message:
          `EXPLAIN ANALYZE 超过 ${input.timeoutMs}ms 已回退为 EXPLAIN：` +
          `计划已确认但未实测耗时（最大库占比 ${pct}%）。` +
          `需要实测时调大 SETUP_EXPLAIN_TIMEOUT_MS 后重试。\n${input.plan}`,
      },
    };
  }

  if (planUsesAnnIndex(input.plan)) {
    const measured: string =
      input.analyzedMs === null
        ? ''
        : `，实测 ${Math.round(input.analyzedMs)}ms`;
    return {
      status: 'ok',
      finding: {
        code: 'plan-ann',
        severity: 'info',
        message: `计划走 idx_*_embedding_ann（最大库占比 ${pct}%${measured}）`,
      },
    };
  }

  if (input.share <= 0.5) {
    return {
      status: 'ok',
      finding: {
        code: 'plan-small-bank',
        severity: 'info',
        message: `小库走非 HNSW 计划属预期（最大库占比 ${pct}%，实测与精确 top20 一致）\n${input.plan}`,
      },
    };
  }

  return {
    status: 'warn',
    finding: {
      code: 'plan-not-used',
      severity: 'warn',
      message:
        `计划未使用 idx_*_embedding_ann（最大库占比 ${pct}%）：先看计划参数组，` +
        `random_page_cost 已是 1.1 仍如此再考虑 ANALYZE 三张表。\n${input.plan}`,
    },
  };
}

export type PlanGroupDecision =
  | { kind: 'ready'; result: SetupGroupResult }
  | { kind: 'measure'; target: AnnShadowProbe };

/**
 * 纯函数：不需要真跑 EXPLAIN 的分支全在这里（单测直接喂 AnnShadowHealth）。
 * 只有「可以量」时才返回 `measure`，由调用方带超时执行。
 */
export function decidePlanGroup(health: AnnShadowHealth): PlanGroupDecision {
  if (!health.active) {
    return {
      kind: 'ready',
      result: {
        status: 'ok',
        findings: [
          {
            code: 'plan-disabled',
            severity: 'info',
            message: annDisabledMessage(health.reason),
          },
        ],
        fixActions: [],
        detail: { active: false, reason: health.reason },
      },
    };
  }

  const blocker = health.issues.find(
    (issue) =>
      issue.severity === 'fatal' && BLOCKING_CODES.includes(issue.code),
  );
  if (blocker !== undefined) {
    return {
      kind: 'ready',
      result: {
        status: 'unknown',
        findings: [
          {
            code: 'plan-skipped',
            severity: 'info',
            message:
              `已跳过计划断言：先修「${GROUP_OF_CODE[blocker.code]}」` +
              `（真实原因 ${blocker.code}）。该组修好前 EXPLAIN 只会报错或给出无意义的计划`,
          },
        ],
        fixActions: [],
        detail: { active: true, skippedBy: blocker.code },
      },
    };
  }

  const smallData = health.issues.find(
    (issue) => issue.code === 'plan-small-data',
  );
  if (smallData !== undefined) {
    return {
      kind: 'ready',
      result: {
        status: 'ok',
        findings: [
          {
            code: 'plan-not-applicable',
            severity: 'info',
            message: smallData.message,
          },
        ],
        fixActions: [],
        detail: {
          active: true,
          applicable: false,
          minRows: ANN_PLAN_MIN_ROWS,
          totalRows: health.probe?.total ?? null,
          indexCount: health.validIndexCount,
        },
      },
    };
  }

  if (health.probe === null) {
    return {
      kind: 'ready',
      result: {
        status: 'ok',
        findings: [
          {
            code: 'no-vectors',
            severity: 'info',
            message: annNoVectorsMessage(),
          },
        ],
        fixActions: [],
        detail: { active: true, applicable: false, probe: null },
      },
    };
  }

  if (health.probe.indexCount === 0) {
    return {
      kind: 'ready',
      result: {
        status: 'warn',
        findings: [
          {
            code: 'index-degraded',
            severity: 'warn',
            message: annIndexDegradedMessage(health.probe.total),
          },
        ],
        fixActions: ['create-ann-index'],
        detail: { active: true, indexCount: 0 },
      },
    };
  }

  return { kind: 'measure', target: health.probe };
}

interface MeasureOutcome {
  plan: string;
  analyzedMs: number | null;
  timedOut: boolean;
}

async function measurePlan(
  db: PostgresJsDatabase,
  target: AnnShadowProbe,
  timeoutMs: number,
): Promise<MeasureOutcome> {
  try {
    const rows = await db.transaction(
      async (tx): Promise<Record<string, unknown>[]> => {
        await tx.execute(
          sql.raw(`SET LOCAL statement_timeout = ${Math.floor(timeoutMs)}`),
        );
        const result = await tx.execute(annPlanSql(target, true));
        return result as unknown as Record<string, unknown>[];
      },
    );
    const plan: string = annPlanText(rows);
    return { plan, analyzedMs: annPlanExecutionMs(plan), timedOut: false };
  } catch (error) {
    if (pgSqlStateOf(error) !== STATEMENT_TIMEOUT_SQLSTATE) throw error;
    const rows = (await db.execute(
      annPlanSql(target, false),
    )) as unknown as Record<string, unknown>[];
    return { plan: annPlanText(rows), analyzedMs: null, timedOut: true };
  }
}

export async function collectAnnPlanGroup(
  db: PostgresJsDatabase,
  health: AnnShadowHealth,
  timeoutMs: number,
): Promise<SetupGroupResult> {
  const decision: PlanGroupDecision = decidePlanGroup(health);
  if (decision.kind === 'ready') return decision.result;

  const target: AnnShadowProbe = decision.target;
  const outcome: MeasureOutcome = await measurePlan(db, target, timeoutMs);
  const verdict: PlanVerdict = verdictOfPlan({
    plan: outcome.plan,
    share: planBankShare(target),
    analyzedMs: outcome.analyzedMs,
    timedOut: outcome.timedOut,
    timeoutMs,
  });

  return {
    status: verdict.status,
    findings: [verdict.finding],
    fixActions: ['create-ann-index', 'create-ann-index-fast', 'replay-plan-settings'],
    detail: {
      active: true,
      applicable: true,
      minRows: ANN_PLAN_MIN_ROWS,
      timeoutMs,
      timedOut: outcome.timedOut,
      analyzedMs: outcome.analyzedMs,
      totalRows: target.total,
      topBankRows: target.topBankRows,
      bankShare: Number(planBankShare(target).toFixed(4)),
      plan: outcome.plan,
    },
  };
}
