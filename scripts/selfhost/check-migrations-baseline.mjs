#!/usr/bin/env node
/**
 * scripts/selfhost/check-migrations-baseline.mjs — 迁移与空库基线的一致性断言
 *
 * 为什么需要：空卷由 initdb 回放 `deploy/db/*.sql` 建库，runner 判定为「基线」后
 * **不会执行任何迁移**（直接把已有版本标记为已应用）。因此：
 *
 *   只写 migration、忘记同步 `01-tables.sql` ⇒
 *     老客户升级后结构正确（跑了 migration）；
 *     新客户结构**静默缺列**（基线标记已应用、但基线里没有这个列）。
 *
 * 这类分叉在运行期只表现为「某列不存在」，很难归因。本脚本把规则做成构建期断言：
 *
 *   1. migration 里的 `ALTER TABLE <t> ADD COLUMN <c>` ⇒ 基线 `<t>` 的建表块必须已有 `<c>`；
 *   2. migration 里的 `CREATE TABLE <t>` ⇒ 基线必须已有同名建表语句；
 *   3. 反向不检查（基线有、迁移没有是正常的——那是历史结构）。
 *
 * 用法：node scripts/selfhost/check-migrations-baseline.mjs [--strict]
 * 退出码：0 通过；1 有不一致（可直接挂进 build.mjs）
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DB_DIR = path.join(ROOT, 'deploy/db');
const MIGRATIONS_DIR = path.join(DB_DIR, 'migrations');
const BASELINE_FILE = path.join(DB_DIR, '01-tables.sql');

const problems = [];

if (!existsSync(BASELINE_FILE)) {
  console.error(`✗ 找不到空库基线：${path.relative(ROOT, BASELINE_FILE)}`);
  process.exit(1);
}

const baseline = readFileSync(BASELINE_FILE, 'utf8');

/** 从基线里抽出每张表的建表块：table -> block 文本 */
function parseBaselineTables(sql) {
  const tables = new Map();
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(?:public)\s*\.\s*)?"?([a-zA-Z_][\w]*)"?\s*\(/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const name = m[1].toLowerCase();
    // 从 '(' 处按括号配对找到块尾
    let depth = 1;
    let i = re.lastIndex;
    while (i < sql.length && depth > 0) {
      const ch = sql[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      i += 1;
    }
    tables.set(name, sql.slice(m.index, i));
  }
  return tables;
}

const baselineTables = parseBaselineTables(baseline);

if (!existsSync(MIGRATIONS_DIR)) {
  console.log('✓ 迁移与基线一致性通过（无 migrations 目录）');
  process.exit(0);
}

const files = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

const ADD_COLUMN_RE =
  /alter\s+table\s+(?:if\s+exists\s+)?(?:(?:public)\s*\.\s*)?"?([a-zA-Z_][\w]*)"?\s+add\s+column\s+(?:if\s+not\s+exists\s+)?"?([a-zA-Z_][\w]*)"?/gi;
const CREATE_TABLE_RE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(?:public)\s*\.\s*)?"?([a-zA-Z_][\w]*)"?/gi;

let checkedAdds = 0;
let checkedCreates = 0;

for (const file of files) {
  const sql = readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
  // 去掉行注释，避免注释里的示例语句被误判
  const stripped = sql.replace(/--[^\n]*/g, '');

  for (const m of stripped.matchAll(ADD_COLUMN_RE)) {
    const table = m[1].toLowerCase();
    const column = m[2].toLowerCase();
    checkedAdds += 1;
    const block = baselineTables.get(table);
    if (block === undefined) {
      problems.push(
        `${file}: ALTER TABLE ${table} ADD COLUMN ${column} —— 基线 01-tables.sql 里没有表 ${table}`,
      );
      continue;
    }
    const colRe = new RegExp(`\\b${column}\\b`, 'i');
    if (!colRe.test(block)) {
      problems.push(
        `${file}: ALTER TABLE ${table} ADD COLUMN ${column} —— 基线 01-tables.sql 的 ${table} 建表块里没有该列。` +
          '新客户会因「基线已标记该迁移为已应用」而静默缺列，必须同时更新 01-tables.sql',
      );
    }
  }

  for (const m of stripped.matchAll(CREATE_TABLE_RE)) {
    const table = m[1].toLowerCase();
    checkedCreates += 1;
    if (!baselineTables.has(table)) {
      problems.push(
        `${file}: CREATE TABLE ${table} —— 基线 01-tables.sql 里没有该表；新客户会缺表（基线已把该迁移标记为已应用）`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error('✗ 迁移与空库基线不一致：');
  for (const p of problems) console.error(`  - ${p}`);
  console.error(
    '\n规则：改表结构的迁移，必须同时把 deploy/db/01-tables.sql 更新到同一形态。' +
      '\n依据：deploy/db/migrations/README.md「首次部署为什么不会重放这些迁移」。',
  );
  process.exit(1);
}

console.log(
  `✓ 迁移与基线一致（${files.length} 个迁移文件；校验 ADD COLUMN ${checkedAdds} 处、CREATE TABLE ${checkedCreates} 处）`,
);
