import { Inject, Injectable, Logger } from '@nestjs/common';
import { readIntEnv } from '@server/common/utils/env';
import { mapLimit } from '@server/common/utils/map-limit';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  collectAnnShadowHealth,
  type AnnShadowHealth,
} from '@server/modules/ai-providers/ann-shadow.check';
import {
  annColumnsGroup,
  annIndexesGroup,
  planSettingsGroup,
} from './checks/setup-ann.checks';
import { collectAnnPlanGroup } from './checks/setup-plan.check';
import {
  collectDbConnection,
  collectEmbeddingCoverage,
  collectSchema,
  collectTriggers,
  collectVectorContract,
} from './checks/setup-db.checks';
import { collectModelConnectivity } from './checks/setup-model.check';
import { collectMcpEndpoint } from './checks/setup-mcp.check';
import { collectMigrationsGroup } from './checks/setup-migrations.check';
import { collectTlsCookie } from './checks/setup-tls.check';
import { resolveBackupDir } from '../migrate/migrate.backup';
import { resolveMigrationsDir } from '../migrate/migrate.service';
import { runtimeEnvDir } from './runtime-env';
import {
  DEFAULT_EXPLAIN_TIMEOUT_MS,
  SETUP_EXPLAIN_TIMEOUT_ENV,
  describeSetupGuard,
} from './setup-write.guard';
import {
  SETUP_CHECK_IDS,
  SETUP_CHECK_TITLES,
  type SetupCheckGroup,
  type SetupCheckId,
    type SetupFixGroupSnapshot,
    type SetupFinding,
    type SetupGroupResult,
  type SetupHealthResult,
  type SetupHealthSummary,
  type SetupRequestFacts,
} from './setup.types';

const logger = new Logger('SetupHealth');

/** 独立检查组的有界并发：页面等待取决于最慢那组，不必串行相加压满连接池 */
const INDEPENDENT_CONCURRENCY = 3;

/** 影子列四组共用一次收集（`collectAnnShadowHealth` 只查一遍库） */
const SHADOW_CHECK_IDS: readonly SetupCheckId[] = [
  'ann-columns',
  'ann-indexes',
  'plan-settings',
  'ann-plan',
];

const HEADLINE_MAX = 160;

/** 组快照的一句话结论：优先 fail/warn，其次首个 finding，最后 detail.note */
export function headlineOf(group: SetupCheckGroup): string {
  return headlineOfParts(group.findings, group.detail);
}

/**
 * 上面的无组版本：组装组的时候还拿不到完整组对象（headline 本身是组的一个字段），
 * 但结论规则必须单点——页面卡片与任务快照看到的是同一句话。
 */
export function headlineOfParts(
  findings: SetupFinding[],
  detail?: Record<string, unknown>,
): string {
  const priority: string[] = ['fail', 'warn', 'info'];
  let picked = findings[0];
  for (const severity of priority) {
    const found = findings.find((item) => item.severity === severity);
    if (found !== undefined) {
      picked = found;
      break;
    }
  }
  if (picked === undefined) {
    const note = detail?.note;
    return typeof note === 'string' ? note : '本次体检无发现';
  }
  const firstLine: string = picked.message.split('\n')[0];
  return firstLine.length > HEADLINE_MAX
    ? `${firstLine.slice(0, HEADLINE_MAX)}…`
    : firstLine;
}

/**
 * 部署体检收集器（自部署专属）。
 *
 * 只读：全部是 catalog / count / EXPLAIN 查询，**不执行 ANALYZE / VACUUM**
 * （会改统计信息，属写操作）。计划组用 `EXPLAIN ANALYZE` 但强制带
 * `SET LOCAL statement_timeout`，超时降级为 `EXPLAIN` 并标 warn。
 *
 * 单项失败不影响整页：任一收集器抛错只把该组标 fail 并保留错误文案。
 *
 * v1.58.0：抽出 `collectGroups(ids)` —— 修复引擎的 before/after 只需要**关联组**
 * 的快照，跑全部十组（含模型真实探测与 EXPLAIN）会白花几秒并重复打模型。
 */
@Injectable()
export class SetupHealthService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async collect(
    facts: SetupRequestFacts | null = null,
  ): Promise<SetupHealthResult> {
    const groups: SetupCheckGroup[] = await this.collectGroups(
      SETUP_CHECK_IDS,
      facts,
    );
    return {
      generatedAt: new Date().toISOString(),
      mode: 'local',
      summary: this.summarize(groups),
      guard: describeSetupGuard(),
      groups,
    };
  }

  /** 修复任务态的 before / after：只取关联组的判据，不做全量体检 */
  async snapshotGroups(
    ids: readonly SetupCheckId[],
  ): Promise<SetupFixGroupSnapshot[]> {
    const groups: SetupCheckGroup[] = await this.collectGroups(ids, null);
    return groups.map((group) => ({
      id: group.id,
      title: group.title,
      status: group.status,
      headline: headlineOf(group),
    }));
  }

  private summarize(groups: SetupCheckGroup[]): SetupHealthSummary {
    return {
      ok: groups.filter((group) => group.status === 'ok').length,
      warn: groups.filter((group) => group.status === 'warn').length,
      fail: groups.filter((group) => group.status === 'fail').length,
      unknown: groups.filter((group) => group.status === 'unknown').length,
      skipped: groups.filter((group) => group.status === 'skip').length,
    };
  }

  private async collectGroups(
    ids: readonly SetupCheckId[],
    facts: SetupRequestFacts | null,
  ): Promise<SetupCheckGroup[]> {
    const wanted = new Set<SetupCheckId>(ids);
    const timeoutMs: number = readIntEnv(
      SETUP_EXPLAIN_TIMEOUT_ENV,
      DEFAULT_EXPLAIN_TIMEOUT_MS,
      true,
    );
    const results = new Map<SetupCheckId, SetupGroupResult>();

    const allIndependent: {
      id: SetupCheckId;
      run: () => Promise<SetupGroupResult>;
    }[] = [
      { id: 'db-connection', run: () => collectDbConnection(this.db) },
      { id: 'schema', run: () => collectSchema(this.db) },
      { id: 'vector-contract', run: () => collectVectorContract(this.db) },
      { id: 'triggers', run: () => collectTriggers(this.db) },
      { id: 'embedding-coverage', run: () => collectEmbeddingCoverage(this.db) },
      { id: 'model-connectivity', run: () => collectModelConnectivity() },
      { id: 'mcp-endpoint', run: () => collectMcpEndpoint() },
      {
        // 请求事实只在页面体检时有值；后台快照（修复任务的 before/after）传 null，
        // 该组回 unknown 而不是谎报 ok。
        id: 'tls-cookie',
        run: async () => collectTlsCookie(facts),
      },
      {
        id: 'db-migrations',
        run: () =>
          collectMigrationsGroup(this.db, {
            // 与启动时同一份解析：体检看到的待应用清单就是重启后会执行的清单
            migrationsDir: resolveMigrationsDir(),
            backupDir: resolveBackupDir(runtimeEnvDir()),
          }),
      },
    ];
    const independent = allIndependent.filter((task) => wanted.has(task.id));

    await mapLimit(
      independent,
      INDEPENDENT_CONCURRENCY,
      async (task): Promise<null> => {
        results.set(task.id, await this.runGroup(task.id, task.run));
        return null;
      },
    );

    const shadowWanted = SHADOW_CHECK_IDS.filter((id) => wanted.has(id));
    if (shadowWanted.length > 0) {
      const shadowError = await this.collectShadowGroups(
        results,
        timeoutMs,
        new Set<SetupCheckId>(shadowWanted),
      );
      if (shadowError !== null) {
        logger.warn(`[setup] 影子列收集失败：${shadowError}`);
      }
    }

      return ids.map((id) => {
        const result: SetupGroupResult = results.get(id) ?? {
          status: 'unknown',
          findings: [],
          fixActions: [],
          detail: { note: '收集器未返回结果' },
        };
        return {
          id,
          title: SETUP_CHECK_TITLES[id],
          headline: headlineOfParts(result.findings, result.detail),
          ...result,
        };
      });
  }

  /** 影子列四组共用一次收集；失败时整块标 fail（不让页面假装 ok） */
  private async collectShadowGroups(
    results: Map<SetupCheckId, SetupGroupResult>,
    timeoutMs: number,
    wanted: Set<SetupCheckId>,
  ): Promise<string | null> {
    let health: AnnShadowHealth | null = null;
    let error: string | null = null;
    try {
      health = await collectAnnShadowHealth(this.db);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }

    const keep = (id: SetupCheckId, result: SetupGroupResult): void => {
      if (wanted.has(id)) results.set(id, result);
    };

    if (health === null) {
      const failed = this.failureGroup(
        `影子列体检查询失败：${error ?? '未知错误'}`,
      );
      for (const id of SHADOW_CHECK_IDS) keep(id, failed);
      return error;
    }

    const shadow: AnnShadowHealth = health;
    keep('ann-columns', annColumnsGroup(shadow));
    keep('ann-indexes', annIndexesGroup(shadow));
    keep('plan-settings', planSettingsGroup(shadow));
    if (wanted.has('ann-plan')) {
      results.set(
        'ann-plan',
        await this.runGroup('ann-plan', () =>
          collectAnnPlanGroup(this.db, shadow, timeoutMs),
        ),
      );
    }
    return null;
  }

  private async runGroup(
    id: SetupCheckId,
    run: () => Promise<SetupGroupResult>,
  ): Promise<SetupGroupResult> {
    try {
      return await run();
    } catch (error) {
      const message: string =
        error instanceof Error ? error.message : String(error);
      logger.warn(`[setup] 体检项 ${id} 查询失败：${message}`);
      return this.failureGroup(message);
    }
  }

  private failureGroup(message: string): SetupGroupResult {
    return {
      status: 'fail',
      findings: [{ code: 'check-error', severity: 'fail', message }],
      fixActions: [],
      detail: { error: message },
    };
  }
}
