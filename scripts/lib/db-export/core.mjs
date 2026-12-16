/**
 * db-export 公共层：路径锚定、快照读取、DDL 文本归一化、外键拓扑、语句扫描。
 * 只被 scripts/export-db-assets.mjs 及其 lib 子模块引用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 以脚本位置锚定项目根（scripts/lib/db-export → 上三级），不依赖 cwd */
export const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
export const RAW = path.join(ROOT, 'deploy/db/raw');
export const OUT = path.join(ROOT, 'deploy/db');

/** schema-name.json 缺失时的回退（平台托管 schema） */
export const DEFAULT_SCHEMA = 'workspace_aadkzyogiuqfw';
/** 快照日期锚点缺失时的回退 */
export const DEFAULT_EXPORT_DATE = '2026-12-04';

// 20 张业务表（用于校验快照完整性 + 角色/策略白名单）
export const BUSINESS_TABLES = [
  'banks', 'agents', 'content_refs', 'world_facts', 'experiences', 'observations',
  'mental_models', 'entities', 'relations', 'retain_audit', 'documents',
  'invalidated_memory_units', 'consolidation_runs', 'usage_metrics', 'belief_events',
  'skill_cards', 'skill_events', 'contradiction_pairs', 'memory_links', 'link_build_runs',
  'task_episodes', 'skill_candidates', 'entity_merge_decisions',
];
export const BIZ_SET = new Set(BUSINESS_TABLES);

// 需要整体丢弃的触发器（托管扩展内部 schema，不属于业务）
export const DROP_TRIGGERS = new Set(['apikey_cache_invalidate_trigger', 'proxy_cache_invalidate_trigger']);

/** 已知业务清单下限：低于下限只记 problems（非空即 exit 1），不做精确等值断言 */
export const KNOWN_MIN = {
  constraints: 5,
  uniqueIndexes: 5,
  triggers: 3,
};

/* ------------------------------------------------------------------ io */
export function readText(file) {
  return fs.readFileSync(path.join(RAW, file), 'utf8').replace(/\r\n/g, '\n');
}

export function readData(file) {
  const json = JSON.parse(readText(file));
  if (!json || !Array.isArray(json.data)) throw new Error(`${file}: 缺少 data 数组`);
  return json.data;
}

export function writeOut(file, content) {
  const f = path.join(OUT, file);
  fs.writeFileSync(f, content, 'utf8');
  return { file, bytes: fs.statSync(f).size };
}

export function writeAll(files) {
  return Object.entries(files).map(([file, content]) => writeOut(file, content));
}

export function readSchemaName() {
  const schema = readData('schema-name.json')[0]?.schema;
  return typeof schema === 'string' && schema.trim() ? schema.trim() : DEFAULT_SCHEMA;
}

/** 导出日期取原始快照文件 mtime（tables.json 优先，缺则取任一 DDL 文件） */
export function readSnapshotDate() {
  const anchor =
    ['tables.json'].map((f) => path.join(RAW, f)).find((p) => fs.existsSync(p)) ??
    fs
      .readdirSync(RAW)
      .filter((f) => /^ddl-.+\.txt$/.test(f))
      .sort()
      .map((f) => path.join(RAW, f))[0];
  if (!anchor) return DEFAULT_EXPORT_DATE;
  const mtime = fs.statSync(anchor).mtime;
  const pad = (n) => String(n).padStart(2, '0');
  return `${mtime.getFullYear()}-${pad(mtime.getMonth() + 1)}-${pad(mtime.getDate())}`;
}

/* --------------------------------------------------------- 文本归一化 */
export const stripTablespace = (s) => s.replace(/\s+TABLESPACE\s+pg_default/gi, '');
export const toPublic = (s, schema) => s.split(`${schema}.`).join('public.');
export const ensureSemi = (s) => (s.trimEnd().endsWith(';') ? s.trimEnd() : `${s.trimEnd()};`);

/** 去掉 DDL 尾部的 CREATE TRIGGER 块（统一进 03） */
export function stripTriggerBlock(sql) {
  const idx = sql.indexOf('\nCREATE TRIGGER');
  return idx === -1 ? sql : sql.slice(0, idx);
}

/** pgvector 的 HNSW 索引维度上限（halfvec 为 4000；本项目查询路径不使 halfvec） */
export const HNSW_MAX_DIMENSIONS = 2000;

/** 导出维度缺省值 = 源库实测维度 */
const DEFAULT_VECTOR_DIMENSIONS = 1024;

/**
 * 建库 SQL 的 embedding 维度。
 *
 * 源库（`format_type(atttypid, atttypmod)` 实测）是 `vector(1024)`，而平台 DDL 快照
 * 会丢掉 USER-DEFINED 类型的 typmod（只留 `vector`）。丢维度的直接后果不是「建表失败」，
 * 而是 `CREATE INDEX ... USING hnsw` 报 `column does not have dimensions`，
 * 进而被 docker-entrypoint 的 ON_ERROR_STOP=1 中断整个 initdb。
 *
 * 变量名统一为 `LLM_EMBED_DIMS`（应用侧、db 容器 initdb 渲染、本导出器都读它；
 * 旧名 `EMBED_DIMS` 保留兼容）。维护者在仓库内重导出时：
 * `LLM_EMBED_DIMS=4096 node scripts/export-db-assets.mjs`（见 deploy/db/README）。
 */
export function vectorDimensions() {
  const raw = process.env.LLM_EMBED_DIMS ?? process.env.EMBED_DIMS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_VECTOR_DIMENSIONS;
  const dims = Number(raw);
  if (!Number.isInteger(dims) || dims <= 0 || dims > 16000) {
    throw new Error(`LLM_EMBED_DIMS 非法：${raw}（期望正整数，如 1024 / 4096）`);
  }
  return dims;
}

export const hnswSupported = (dims) => dims <= HNSW_MAX_DIMENSIONS;

/** 只还原 `embedding` 列声明；函数返回类型 `RETURNS public.vector` 必须保持无维度 */
function restoreVectorDimensions(sql) {
  const dims = vectorDimensions();
  return sql.replace(
    /^(\s*embedding\s+)([A-Za-z_][\w]*\.)?vector(?=\s|,|$)/gm,
    (_match, head, schema) => `${head}${schema ?? ''}vector(${dims})`,
  );
}

/**
 * 维度超过 HNSW 上限（2000）时索引必然建不起来（调大维度后实测报
 * `column cannot have more than 2000 dimensions for hnsw index`）。
 * 这里把索引语句改为注释保留原文，代价是向量通道退化为顺序扫描。
 */
function dropHnswIndexes(sql) {
  const dims = vectorDimensions();
  return sql
    .split('\n')
    .map((line) =>
      line.includes('USING hnsw')
        ? `-- [跳过] ${dims} 维 > HNSW 上限 ${HNSW_MAX_DIMENSIONS}，` +
          `pgvector 建不了该索引，向量通道退化为顺序扫描；原文如下：\n-- ${line.trim()}`
        : line,
    )
    .join('\n');
}

export function normalizeDdl(raw, schema) {
  let sql = raw;
  sql = stripTriggerBlock(sql);
  sql = toPublic(sql, schema);
  sql = restoreVectorDimensions(sql);
  if (!hnswSupported(vectorDimensions())) sql = dropHnswIndexes(sql);
  // `CREATE  TABLE`（双空格、无 IF NOT EXISTS）→ `CREATE TABLE IF NOT EXISTS`
  sql = sql.replace(/CREATE\s{2,}TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\./g, 'CREATE TABLE IF NOT EXISTS public.');
  sql = stripTablespace(sql);
  sql = sql
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!sql.endsWith(';')) sql += ';';
  return { sql: sql + '\n' };
}

export function normalizeIndexDef(def, schema) {
  let s = toPublic(def, schema);
  s = stripTablespace(s).trim();
  s = s.replace(/^CREATE\s+UNIQUE\s+INDEX\s+/i, 'CREATE UNIQUE INDEX IF NOT EXISTS ');
  s = s.replace(/^CREATE\s+INDEX\s+/i, 'CREATE INDEX IF NOT EXISTS ');
  return ensureSemi(s);
}

/* --------------------------------------------------------- 依赖 & 拓扑 */
export function fkDeps(sql, schema) {
  const deps = new Set();
  const re = /REFERENCES\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) {
    const t = m[1].toLowerCase();
    if (t !== 'public' && t !== schema) deps.add(t);
  }
  return deps;
}

export function topoSort(tables, depMap, warn) {
  const deps = new Map();
  for (const t of tables) {
    deps.set(t, new Set([...(depMap.get(t) || [])].filter((d) => tables.includes(d))));
  }
  // 被越多表引用越靠前（banks > content_refs > 其余）
  const refCount = new Map(tables.map((t) => [t, 0]));
  for (const t of tables) for (const d of deps.get(t)) refCount.set(d, refCount.get(d) + 1);

  const order = [];
  const done = new Set();
  const pending = new Set(tables);
  while (pending.size) {
    const ready = [...pending].filter((t) => [...deps.get(t)].every((d) => done.has(d)));
    if (!ready.length) {
      warn(`FK 环或未解析依赖，无法拓扑排序：剩余 ${[...pending].join(', ')}`);
      return { order: [...order, ...[...pending].sort()], cyc: true };
    }
    ready.sort((a, b) => refCount.get(b) - refCount.get(a) || a.localeCompare(b));
    const pick = ready[0];
    order.push(pick);
    done.add(pick);
    pending.delete(pick);
  }
  return { order, cyc: false };
}

/* --------------------------------------------- 结构校验：语句切分/配平 */
/** 去掉整行注释后按 `;` 切分语句，跳过单引号字符串与 dollar-quote 块 */
export function scanStatements(sql) {
  const text = sql
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');
  let i = 0;
  let count = 0;
  let cur = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'") {
      cur += ch;
      i += 1;
      while (i < text.length) {
        cur += text[i];
        if (text[i] === "'") {
          if (text[i + 1] === "'") {
            cur += text[i + 1];
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '$') {
      const m = /^\$[A-Za-z_]*\$/.exec(text.slice(i));
      if (m) {
        const tag = m[0];
        const end = text.indexOf(tag, i + tag.length);
        if (end === -1) return { ok: false, count, error: `未闭合 dollar-quote ${tag}` };
        cur += text.slice(i, end + tag.length);
        i = end + tag.length;
        continue;
      }
    }
    if (ch === ';') {
      count += 1;
      cur = '';
      i += 1;
      continue;
    }
    cur += ch;
    i += 1;
  }
  const leftover = cur.trim();
  return { ok: leftover.length === 0, count, leftover: leftover.slice(0, 60) };
}

/** 非注释行括号净差（不含字符串感知，用于粗配平断言） */
export function parenBalance(text) {
  let bal = 0;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('--')) continue;
    for (const ch of line) {
      if (ch === '(') bal += 1;
      else if (ch === ')') bal -= 1;
    }
  }
  return bal;
}
