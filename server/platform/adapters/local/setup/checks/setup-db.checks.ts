import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { readIntEnv } from '@server/common/utils/env';
import { readAnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';
import { embeddingProbe } from './setup-model-probe';
import {
  statusOfFindings,
  type SetupFinding,
  type SetupGroupResult,
} from '../setup.types';

/**
 * 部署体检：结构类四组（数据库与扩展 / 表结构 / 向量列契约 / 触发器完整性）
 * 与覆盖率一组。全部只读，不执行 ANALYZE / VACUUM（会改统计信息）。
 */

const MEMORY_TABLES = ['world_facts', 'experiences', 'observations'] as const;

/** schema.ts 的 23 张表；缺任何一张都说明建库回放没走完 */
const REQUIRED_TABLES = [
  'banks',
  'agents',
  'world_facts',
  'experiences',
  'observations',
  'mental_models',
  'entities',
  'relations',
  'retain_audit',
  'documents',
  'usage_metrics',
  'consolidation_runs',
  'invalidated_memory_units',
  'belief_events',
  'content_refs',
  'memory_links',
  'link_build_runs',
  'skill_cards',
  'skill_events',
  'contradiction_pairs',
  'entity_merge_decisions',
  'task_episodes',
  'skill_candidates',
] as const;

/** 三张网络表必须有的列（召回依赖 embedding / bm25_terms / entities） */
const REQUIRED_MEMORY_COLUMNS = ['embedding', 'bm25_terms', 'entities'] as const;

export async function collectDbConnection(
  db: PostgresJsDatabase,
): Promise<SetupGroupResult> {
  const rows = (await db.execute(sql`
    SELECT current_database() AS database,
           current_setting('server_version') AS server_version,
           EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS has_vector,
           EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') AS has_pgcrypto,
           EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'rds_ai') AS has_rds_ai
  `)) as unknown as {
    database: string;
    server_version: string;
    has_vector: boolean;
    has_pgcrypto: boolean;
    has_rds_ai: boolean;
  }[];

  const row = rows[0];
  const findings: SetupFinding[] = [];
  if (row === undefined) {
    return {
      status: 'fail',
      findings: [{ code: 'db-unreachable', message: '数据库查询无返回', severity: 'fail' }],
      fixActions: [],
    };
  }

  findings.push({
    code: 'db-version',
    severity: 'info',
    message: `PostgreSQL ${row.server_version} · 库 ${row.database}`,
  });

  if (!row.has_vector) {
    findings.push({
      code: 'vector-extension-missing',
      severity: 'fail',
      message:
        '缺 vector 扩展：向量列与 HNSW 索引都不可用（召回第四路与影子列失效）。请回放 deploy/db/00-extensions-types.sql',
    });
  }
  if (!row.has_pgcrypto) {
    findings.push({
      code: 'pgcrypto-missing',
      severity: 'warn',
      message:
        '缺 pgcrypto 扩展：若建库脚本使用 gen_random_uuid() 之外的能力（摘要/随机）会报错。请回放 deploy/db/00-extensions-types.sql',
    });
  }
  if (row.has_rds_ai) {
    findings.push({
      code: 'rds-ai-present',
      severity: 'info',
      message:
        '检测到 rds_ai 扩展：托管库特征。自部署应走应用侧补向量（EMBED_SWEEP_MINUTES），两者并存不冲突',
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: [],
    detail: {
      database: row.database,
      serverVersion: row.server_version,
      extensions: {
        vector: row.has_vector,
        pgcrypto: row.has_pgcrypto,
        rdsAi: row.has_rds_ai,
      },
    },
  };
}

export async function collectSchema(
  db: PostgresJsDatabase,
): Promise<SetupGroupResult> {
  const tableRows = (await db.execute(sql`
    SELECT c.relname AS name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind = 'r' AND n.nspname = current_schema()
  `)) as unknown as { name: string }[];
  const present = new Set<string>(tableRows.map((row) => row.name));
  const missing: string[] = REQUIRED_TABLES.filter(
    (name: string) => !present.has(name),
  );

  const columnRows = (await db.execute(sql`
    SELECT c.relname AS table_name, a.attname AS column_name
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE NOT a.attisdropped
       AND a.attnum > 0
       AND c.relname IN ('world_facts', 'experiences', 'observations')
  `)) as unknown as { table_name: string; column_name: string }[];
  const columnsByTable = new Map<string, Set<string>>();
  for (const row of columnRows) {
    const set = columnsByTable.get(row.table_name) ?? new Set<string>();
    set.add(row.column_name);
    columnsByTable.set(row.table_name, set);
  }

  const findings: SetupFinding[] = [];
  if (missing.length > 0) {
    findings.push({
      code: 'tables-missing',
      severity: 'fail',
      message: `缺 ${missing.length} 张表：${missing.join('、')}。请回放 deploy/db（initdb 按 render-initdb.sh --list 顺序执行）`,
    });
  }
  for (const table of MEMORY_TABLES) {
    if (!present.has(table)) continue;
    const columns = columnsByTable.get(table) ?? new Set<string>();
    const absent: string[] = REQUIRED_MEMORY_COLUMNS.filter(
      (name: string) => !columns.has(name),
    );
    if (absent.length > 0) {
      findings.push({
        code: `columns-missing-${table}`,
        severity: 'fail',
        message: `${table} 缺列：${absent.join('、')}（召回与触发器依赖）`,
      });
    }
  }
  if (findings.length === 0) {
    findings.push({
      code: 'schema-ok',
      severity: 'info',
      message: `${REQUIRED_TABLES.length} 张表齐全，三张网络表关键列齐全`,
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: [],
    detail: { tablesPresent: present.size, missing },
  };
}

export async function collectVectorContract(
  db: PostgresJsDatabase,
): Promise<SetupGroupResult> {
  const expectedDims: number = readIntEnv('LLM_EMBED_DIMS', 1024);
  const rows = (await db.execute(sql`
    SELECT c.relname AS table_name,
           format_type(a.atttypid, a.atttypmod) AS column_type
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE a.attname = 'embedding'
       AND NOT a.attisdropped
       AND c.relname IN ('world_facts', 'experiences', 'observations')
  `)) as unknown as { table_name: string; column_type: string }[];

  const actual: Record<string, string> = {};
  for (const row of rows) actual[row.table_name] = row.column_type;

  const expected = `vector(${expectedDims})`;
  const findings: SetupFinding[] = [];
  for (const table of MEMORY_TABLES) {
    const type: string | undefined = actual[table];
    if (type === undefined) {
      findings.push({
        code: `embedding-missing-${table}`,
        severity: 'fail',
        message: `${table}.embedding 不存在：向量通道与影子列都不可用（先修表结构）`,
      });
      continue;
    }
    if (type !== expected) {
      findings.push({
        code: `embedding-dims-${table}`,
        severity: 'fail',
        message: `${table}.embedding 实际为 ${type}，期望 ${expected}（LLM_EMBED_DIMS）。换维度 = 改 .env + down -v 重建；已有数据须先把该列置 NULL 再 alter column`,
      });
    }
  }
  // 第三方校验里的「模型实际输出」：与「模型连通」组共用 5 分钟缓存，不会重复调用
  const probe = await embeddingProbe();
  if (!probe.configured) {
    findings.push({
      code: 'embedding-model-unconfigured',
      severity: 'warn',
      message:
        '未配置 LLM_BASE_URL 或 LLM_EMBED_MODEL，无法校验模型实际输出维度（列与配置的比较仍有效）',
    });
  } else if (!probe.ok) {
    findings.push({
      code: 'embedding-model-unreachable',
      severity: 'warn',
      message: `嵌入模型探测失败（${probe.error ?? '未知错误'}）：模型输出维度无法校验，先修「模型连通」组`,
    });
  } else if (probe.dims !== expectedDims) {
    findings.push({
      code: 'embedding-model-dims',
      severity: 'fail',
      message:
        `嵌入模型实际输出 ${String(probe.dims)} 维，期望 ${expectedDims}（LLM_EMBED_DIMS）：` +
        '列、配置、模型三方必须一致，否则向量写入会静默置空。换维度 = 改 .env + down -v 重建',
    });
  }

  if (findings.length === 0) {
    const modelNote: string =
      probe.ok && probe.dims !== null
        ? `；模型实际输出 ${String(probe.dims)} 维一致`
        : '';
    findings.push({
      code: 'embedding-contract-ok',
      severity: 'info',
      message: `三张网络表 embedding 均为 ${expected}，与 LLM_EMBED_DIMS 一致${modelNote}`,
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: [],
    detail: {
      expected,
      actual,
      shadowActive: readAnnShadowConfig().active,
      modelDims: probe.dims,
      modelProbe: {
        configured: probe.configured,
        ok: probe.ok,
        status: probe.status,
        error: probe.error,
        probedAt: probe.probedAt,
      },
    },
  };
}

export async function collectTriggers(
  db: PostgresJsDatabase,
): Promise<SetupGroupResult> {
  const rows = (await db.execute(sql`
    SELECT c.relname AS table_name, t.tgname AS name, t.tgenabled AS enabled
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
     WHERE NOT t.tgisinternal
       AND c.relname IN ('world_facts', 'experiences', 'observations')
     ORDER BY c.relname, t.tgname
  `)) as unknown as { table_name: string; name: string; enabled: string }[];

  const byTable = new Map<string, { name: string; enabled: string }[]>();
  for (const row of rows) {
    const list = byTable.get(row.table_name) ?? [];
    list.push({ name: row.name, enabled: row.enabled });
    byTable.set(row.table_name, list);
  }

  const findings: SetupFinding[] = [];
  for (const table of MEMORY_TABLES) {
    const triggers = byTable.get(table) ?? [];
    const embeddingTrigger = triggers.find(
      (item) => item.name === `tg_${table}_embedding`,
    );
    if (embeddingTrigger === undefined) {
      findings.push({
        code: `embedding-trigger-missing-${table}`,
        severity: 'fail',
        message: `${table} 缺 tg_${table}_embedding：新记忆不会再生成向量（向量通道对新增内容永久为空）`,
      });
    } else if (embeddingTrigger.enabled !== 'O') {
      findings.push({
        code: `embedding-trigger-disabled-${table}`,
        severity: 'fail',
        message: `${table}.tg_${table}_embedding 处于停用态（tgenabled=${embeddingTrigger.enabled}）：改为 ENABLE 或重建库`,
      });
    }

    if (!readAnnShadowConfig().active) continue;
    const shadowTrigger = triggers.find(
      (item) => item.name === `tg_zz_${table}_ann_shadow`,
    );
    if (shadowTrigger === undefined) {
      findings.push({
        code: `shadow-trigger-missing-${table}`,
        severity: 'warn',
        message: `${table} 缺 tg_zz_${table}_ann_shadow：影子列不会自动维护，新写入行不会进入 ANN 候选（精确路径不受影响）。回放 deploy/db/local/ann-shadow.sql 的触发器部分`,
      });
    }
  }
  if (findings.length === 0) {
    findings.push({
      code: 'triggers-ok',
      severity: 'info',
      message: 'tg_*_embedding 三条触发器均存在且启用',
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: ['rebuild-triggers'],
    detail: {
      triggers: rows.map((row) => ({
        table: row.table_name,
        name: row.name,
        enabled: row.enabled,
      })),
    },
  };
}

const COVERAGE_WARN_RATIO = 0.99;

export async function collectEmbeddingCoverage(
  db: PostgresJsDatabase,
): Promise<SetupGroupResult> {
  const rows = (await db.execute(sql`
    SELECT 'world_facts' AS table_name, count(*)::int AS total, count(embedding)::int AS embedded FROM world_facts
    UNION ALL
    SELECT 'experiences', count(*)::int, count(embedding)::int FROM experiences
    UNION ALL
    SELECT 'observations', count(*)::int, count(embedding)::int FROM observations
  `)) as unknown as { table_name: string; total: number; embedded: number }[];

  const findings: SetupFinding[] = [];
  const tables = rows.map((row) => {
    const missing: number = Math.max(0, row.total - row.embedded);
    const ratio: number = row.total === 0 ? 1 : row.embedded / row.total;
    if (row.total > 0 && ratio < COVERAGE_WARN_RATIO) {
      findings.push({
        code: `coverage-${row.table_name}`,
        severity: 'warn',
        message: `${row.table_name}：${row.total} 行中 ${missing} 行缺向量（覆盖 ${(ratio * 100).toFixed(1)}%）。这些行只能走关键词/实体/BM25 通道；执行「重生成向量」或等待 EMBED_SWEEP_MINUTES 扫描`,
      });
    }
    return {
      table: row.table_name,
      total: row.total,
      embedded: row.embedded,
      coverage: Number(ratio.toFixed(4)),
    };
  });

  const totalRows: number = tables.reduce((sum, item) => sum + item.total, 0);
  if (totalRows === 0) {
    findings.push({
      code: 'coverage-empty',
      severity: 'info',
      message: '三张记忆网络表暂无数据（新部署属正常）',
    });
  } else if (findings.length === 0) {
    findings.push({
      code: 'coverage-ok',
      severity: 'info',
      message: `三张网络表 ${totalRows} 行全部已有向量`,
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: ['backfill-embeddings'],
    detail: { tables },
  };
}
