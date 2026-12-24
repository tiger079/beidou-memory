/**
 * 生成结果统计、结构校验与控制台报告。
 * 校验问题收集到 problems：非空时打印失败摘要，调用方据此设退出码 1；
 * 结构校验通过不代表 SQL 语义可回放（仍由人工确认）。
 */
import {
  HNSW_MAX_DIMENSIONS,
  hnswSupported,
  parenBalance,
  scanStatements,
  vectorDimensions,
} from './core.mjs';

const count = (text, re) => (text.match(re) || []).length;

const SQL_FILES = [
  '00-extensions-types.sql',
  '01-tables.sql',
  '02-functions.sql',
  '03-triggers.sql',
  '04-rls-policies.sql',
  'optional-no-rds-ai.sql',
];

export function computeStats(ctx, files) {
  const file00 = files['00-extensions-types.sql'];
  const file01 = files['01-tables.sql'];
  const file02 = files['02-functions.sql'];
  const file03 = files['03-triggers.sql'];
  const file04 = files['04-rls-policies.sql'];
  const fileOptional = files['optional-no-rds-ai.sql'];

  // 语句级计数一律行首锚定，避免注释里的说明文字被计入
  return {
    '00-extensions-types.sql': {
      CREATE_EXTENSION: count(file00, /^CREATE EXTENSION/gm),
      CREATE_TYPE: count(file00, /^\s*CREATE TYPE/gm),
      type_fields: ctx.typeFields.length,
    },
    '01-tables.sql': {
      CREATE_TABLE_IF_NOT_EXISTS: count(file01, /^CREATE TABLE IF NOT EXISTS/gm),
      INDEX_total: count(file01, /^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/gm),
      UNIQUE_INDEX: count(file01, /^CREATE UNIQUE INDEX IF NOT EXISTS/gm),
      PRIMARY_KEY: count(file01, /PRIMARY KEY \(/g),
      FOREIGN_KEY: count(file01, /FOREIGN KEY \(/g),
      CHECK: count(file01, /CONSTRAINT \w+ CHECK/g),
      ALTER_ADD_CHECK: count(file01, /^ALTER TABLE .* ADD CONSTRAINT/gm),
      COMMENT: count(file01, /^COMMENT ON /gm),
    },
    '02-functions.sql': {
      CREATE_OR_REPLACE_FUNCTION: count(file02, /^CREATE OR REPLACE FUNCTION/gm),
      dollar_quote_pairs: count(file02, /\$function\$/g) / 2,
    },
    '03-triggers.sql': {
      CREATE_TRIGGER: count(file03, /^CREATE TRIGGER/gm),
      dropped_triggers: ctx.droppedTriggers.length,
    },
    '04-rls-policies.sql': {
      CREATE_POLICY: count(file04, /^CREATE POLICY/gm),
      ENABLE_RLS: count(file04, /^ALTER TABLE .* ENABLE ROW LEVEL SECURITY/gm),
      FORCE_RLS: count(file04, /^ALTER TABLE .* FORCE ROW LEVEL SECURITY/gm),
      DO_blocks: count(file04, /^DO \$/gm),
      roles: [...ctx.roleList].sort().join('/'),
    },
    'optional-no-rds-ai.sql': {
      CREATE_OR_REPLACE_FUNCTION: count(fileOptional, /^CREATE OR REPLACE FUNCTION/gm),
      dollar_quote_pairs: count(fileOptional, /\$function\$/g) / 2,
    },
  };
}

/** 语句切分（dollar-quote 感知）+ 括号配平（仅非注释行），异常只记 problems */
export function validateFiles(files, warn) {
  const validation = {};
  for (const f of SQL_FILES) {
    const text = files[f];
    const scan = scanStatements(text);
    const bal = parenBalance(text);
    validation[f] = { statements: scan.count, paren_net: bal };
    if (!scan.ok) warn(`${f} 语句未闭合：${scan.error || `尾部残留 "${scan.leftover}"`}`);
    if (bal !== 0) warn(`${f} 括号未配平（非注释行净差 ${bal}）`);
  }
  // v1.56.2：embedding 列维度与 HNSW 索引必须互相自洽——
  // 无维度列建 HNSW 报 `column does not have dimensions`；
  // >2000 维建 HNSW 报 `column cannot have more than 2000 dimensions`。
  // 两种都会让 ON_ERROR_STOP=1 的 initdb 直接中断。
  const tables = files['01-tables.sql'] ?? '';
  const dims = vectorDimensions();
  // 只统计可执行行：>2000 维时 HNSW 语句被改为注释保留，不能计入
  const liveLines = tables
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'));
  const hnsw = liveLines.filter((line) => /USING hnsw \(embedding/.test(line)).length;
  const declared = liveLines
    .flatMap((line) => [...line.matchAll(/embedding\s+[\w.]*vector\((\d+)\)/g)])
    .map((m) => Number(m[1]));
  const expectedHnsw = hnswSupported(dims) ? 3 : 0;
  const allMatch = declared.length > 0 && declared.every((d) => d === dims);
  validation.vector = {
    dims,
    hnsw,
    dimensioned: declared.length,
    ok: allMatch && hnsw === expectedHnsw,
  };
  if (!allMatch) {
    warn(
      `01-tables.sql：embedding 列维度 ${declared.join('/')} 与 LLM_EMBED_DIMS=${dims} 不一致`,
    );
  }
  if (hnsw !== expectedHnsw) {
    warn(
      `01-tables.sql：HNSW 索引 ${hnsw} 个，但 ${dims} 维应为 ${expectedHnsw} 个` +
        `（pgvector HNSW 上限 ${HNSW_MAX_DIMENSIONS} 维）`,
    );
  }
  return validation;
}

export function printReport({ ctx, outs, stats, validation, problems }) {
  console.log('=== export-db-assets ===');
  for (const o of outs) console.log(`  wrote ${o.file.padEnd(28)} ${String(o.bytes).padStart(7)} bytes`);
  console.log('\n=== statement counts ===');
  for (const [f, s] of Object.entries(stats)) {
    console.log(`  [${f}]`);
    for (const [k, v] of Object.entries(s)) console.log(`    ${k}: ${v}`);
  }
  console.log('\n=== structural validation ===');
  for (const [f, v] of Object.entries(validation)) {
    if (f === 'vector') continue;
    console.log(`  ${f.padEnd(28)} statements=${String(v.statements).padStart(4)}  paren_net=${v.paren_net}`);
  }
  if (validation.vector !== undefined) {
    const v = validation.vector;
    console.log(
      `  ${'embedding 维度'.padEnd(24)} dims=${v.dims}  hnsw=${v.hnsw}/${hnswSupported(v.dims) ? 3 : 0}` +
        `  vector(${v.dims})=${v.dimensioned}  ${v.ok ? 'ok' : 'FAILED'}`,
    );
    if (!hnswSupported(v.dims)) {
      console.log(
        `  ${''.padEnd(24)} 维度 > ${HNSW_MAX_DIMENSIONS}：HNSW 已跳过，向量通道退化为顺序扫描`,
      );
    }
  }
  console.log('\n=== table order ===');
  console.log('  ' + ctx.order.join(' > '));
  console.log('\n=== input anomalies ===');
  console.log(problems.length ? problems.map((p) => '  ! ' + p).join('\n') : '  (none)');
  console.log(
    `\n  tables=${ctx.order.length} functions=${ctx.functions.length} triggers=${ctx.bizTriggers.length} ` +
      `policies=${ctx.bizPolicies.length}/${ctx.policies.length} ` +
      `skipped_dead_policies=${ctx.skippedPolicies.length} ` +
      `checks_inline=${ctx.inlineCheck.length} ` +
      `unique_idx_inline=${ctx.inlineUniqueIdx.length}`,
  );
  console.log(
    problems.length
      ? `\n=== FAILED：${problems.length} 条校验问题，退出码 1（见上方 input anomalies）===`
      : '\n=== OK：校验通过，problems 清零 ===',
  );
}
