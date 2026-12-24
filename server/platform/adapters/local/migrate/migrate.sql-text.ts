/**
 * 迁移文件的「可执行语句骨架」提取（v1.82.1）。
 *
 * 为什么需要它：事务内预检原本对整份文件做 `/concurrently/i`，把注释里的
 * 「不使用 CONCURRENTLY」也当成语句 —— `001-content-refs-lifecycle.sql` 第 9 行
 * 的提示注释直接把所有升级中的自部署挡在启动前（容器实测 Exited 1）。
 *
 * 只剥 `--` 也不够：字符串字面量里的 `CONCURRENTLY` 同样是数据不是语句。
 * 因此这里按 PostgreSQL 词法把**注释与字面量内容**一律抹成空格（保留换行，
 * 便于按行号定位），只留语句骨架给预检匹配。
 *
 * 覆盖：`--` 行注释、`/* *\/` 块注释（PG 允许嵌套）、`'…'`（`''` 转义，
 * `E'…'` 额外支持反斜杠）、`"…"` 标识符、`$tag$…$tag$` 美元引用。
 *
 * 未闭合的注释/字面量按「吞到文件尾」处理：这类文件本身已是非法 SQL，
 * 交给执行期报错，预检不为它编造一个更误导的结论。
 */

/** 字符串/注释之外的可执行语句骨架，注释与字面量内容替换为空格。 */
export function stripSqlComments(sql: string): string {
  const out: string[] = [];
  const length: number = sql.length;
  let index: number = 0;

  while (index < length) {
    const char: string = sql[index];
    const next: string = index + 1 < length ? sql[index + 1] : '';

    if (char === '-' && next === '-') {
      while (index < length && sql[index] !== '\n') index += 1;
      continue;
    }

    if (char === '/' && next === '*') {
      let depth: number = 1;
      index += 2;
      while (index < length && depth > 0) {
        if (sql[index] === '/' && sql[index + 1] === '*') {
          depth += 1;
          index += 2;
          continue;
        }
        if (sql[index] === '*' && sql[index + 1] === '/') {
          depth -= 1;
          index += 2;
          continue;
        }
        if (sql[index] === '\n') out.push('\n');
        index += 1;
      }
      continue;
    }

    if (char === "'") {
      const escapes: boolean = isEscapeStringAt(sql, index);
      index += 1;
      while (index < length) {
        if (escapes && sql[index] === '\\') {
          index += 2;
          continue;
        }
        if (sql[index] === "'") {
          if (sql[index + 1] === "'") {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        if (sql[index] === '\n') out.push('\n');
        index += 1;
      }
      out.push(' ');
      continue;
    }

    if (char === '"') {
      index += 1;
      while (index < length) {
        if (sql[index] === '"') {
          if (sql[index + 1] === '"') {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        if (sql[index] === '\n') out.push('\n');
        index += 1;
      }
      out.push(' ');
      continue;
    }

    if (char === '$') {
      const tag: string | null = dollarTagAt(sql, index);
      if (tag !== null) {
        index += tag.length;
        const closeAt: number = sql.indexOf(tag, index);
        const endAt: number = closeAt === -1 ? length : closeAt + tag.length;
        for (let cursor = index; cursor < endAt; cursor += 1) {
          if (sql[cursor] === '\n') out.push('\n');
        }
        index = endAt;
        out.push(' ');
        continue;
      }
    }

    out.push(char);
    index += 1;
  }

  return out.join('');
}

/**
 * 文件里是否有真正的 CONCURRENTLY 语句（注释与字面量里的不算）。
 *
 * 保留词而非 `CREATE INDEX` 整句匹配：`DROP INDEX CONCURRENTLY`、
 * `REINDEX … CONCURRENTLY`、`ALTER TABLE … DETACH PARTITION … CONCURRENTLY`
 * 同样不能在事务块内运行。
 */
export function hasConcurrentStatement(sql: string): boolean {
  return /\bconcurrently\b/i.test(stripSqlComments(sql));
}

/** `E'…'` / `e'…'` 才启用反斜杠转义（标准字符串里 `\` 是普通字符）。 */
function isEscapeStringAt(sql: string, quoteIndex: number): boolean {
  const prefix: string | undefined = sql[quoteIndex - 1];
  if (prefix !== 'E' && prefix !== 'e') return false;
  const before: string | undefined = sql[quoteIndex - 2];
  return before === undefined || !/[A-Za-z0-9_$]/.test(before);
}

/** 当前 `$` 是否开启美元引用，返回起始定界符（`$$` 或 `$tag$`），否则 null。 */
function dollarTagAt(sql: string, index: number): string | null {
  const match: RegExpExecArray | null = /^\$[A-Za-z0-9_]*\$/.exec(
    sql.slice(index),
  );
  return match === null ? null : match[0];
}
