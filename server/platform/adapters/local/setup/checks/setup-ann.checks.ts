import { ANN_SHADOW_TABLES } from '@server/modules/ai-providers/ann-shadow.config';
import type {
  AnnShadowHealth,
  AnnShadowIssueCode,
} from '@server/modules/ai-providers/ann-shadow.check';
import {
  statusOfFindings,
  type SetupFinding,
  type SetupGroupResult,
} from '../setup.types';

/**
 * ANN 影子列三组：形态与缺口 / 索引有效性 / 计划参数。
 *
 * 全部由 `collectAnnShadowHealth()` 一次查询产出（与启动自检同一份判定与文案），
 * 体检页不会因为「和启动自检算法不同」给出互相矛盾的红绿。
 */

function pick(
  health: AnnShadowHealth,
  codes: AnnShadowIssueCode[],
): SetupFinding[] {  return health.issues
    .filter((issue) => codes.includes(issue.code))
    .map((issue) => ({
      code: issue.code,
      severity:
        issue.severity === 'fatal'
          ? ('fail' as const)
          : issue.severity === 'warn'
            ? ('warn' as const)
            : ('info' as const),
      message: issue.message,
    }));
}

function skipped(reason: string): SetupFinding {
  return { code: 'check-skipped', severity: 'info', message: `${reason}（前置项未就绪，无法判定）` };
}

export function annColumnsGroup(health: AnnShadowHealth): SetupGroupResult {  const findings: SetupFinding[] = pick(health, [
    'disabled',
    'column-mismatch',
    'ann-gaps',
  ]);
  if (health.active && !health.checked.columns) {
    findings.push(skipped('影子列形态未检查'));
  } else if (health.active && findings.length === 0) {
    findings.push({
      code: 'ann-columns-ok',
      severity: 'info',
      message: `影子列 halfvec(${health.config.annDims}) × ${ANN_SHADOW_TABLES.length} 张表形态正确，无空值缺口`,
    });
  }
  return {
    status: health.active && !health.checked.columns
      ? 'unknown'
      : statusOfFindings(findings),
    findings,
    fixActions: ['backfill-ann-columns', 'rebuild-ann-columns'],
    detail: {
      active: health.active,
      reason: health.reason,
      annDims: health.config.annDims,
      checked: health.checked.columns,
      columnTypes: health.columnTypes,
      gapRowsInWorldFacts: health.annGapCount,
    },
  };
}

export function annIndexesGroup(health: AnnShadowHealth): SetupGroupResult {
  const findings: SetupFinding[] = pick(health, [
    'disabled',
    'index-missing',
    'index-degraded',
  ]);
  if (health.active && !health.checked.indexes) {
    findings.push(skipped('影子列形态未就绪，索引校验已跳过'));
  } else if (health.active && findings.length === 0) {
    findings.push({
      code: 'ann-indexes-ok',
      severity: 'info',
      message: `有效影子索引 ${health.validIndexCount} 个（m=16 / ef_construction=64）`,
    });
  }
  return {
    status: health.active && !health.checked.indexes
      ? 'unknown'
      : statusOfFindings(findings),
    findings,
    fixActions: ['create-ann-index', 'create-ann-index-fast', 'reindex-ann-invalid'],
    detail: {
      active: health.active,
      checked: health.checked.indexes,
      validIndexCount: health.validIndexCount,
      expected: ANN_SHADOW_TABLES.length,
    },
  };
}

export function planSettingsGroup(health: AnnShadowHealth): SetupGroupResult {
  const findings: SetupFinding[] = pick(health, [
    'disabled',
    'plan-setting-missing',
  ]);
  if (health.active && !health.checked.planSettings) {
    findings.push(skipped('影子列或索引未就绪，计划参数校验已跳过'));
  } else if (health.active && findings.length === 0) {
    findings.push({
      code: 'plan-settings-ok',
      severity: 'info',
      message: '库级 random_page_cost=1.1 已固化（planner 才会选 HNSW 而不是 btree + Sort）',
    });
  }
  const cacheSize: string | undefined = health.planSettings
    .find((item: string) => item.startsWith('effective_cache_size='))
    ?.split('=')[1];
  return {
    status: health.active && !health.checked.planSettings
      ? 'unknown'
      : statusOfFindings(findings),
    findings,
    fixActions: ['replay-plan-settings'],
    detail: {
      active: health.active,
      checked: health.checked.planSettings,
      randomPageCost: health.hasRandomPageCost ? 1.1 : null,
      effectiveCacheSize: cacheSize ?? null,
      rawSettings: health.planSettings,
    },
  };
}
