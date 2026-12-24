import { createHash } from 'crypto';
import { readdir, readFile } from 'fs/promises';
import { join } from 'path';

/**
 * 迁移文件解析（自部署专属，v1.67.0）。
 *
 * `deploy/db/migrations/NNN-slug.sql`：NNN 三位递增、slug 小写连字符。
 *
 * 三条硬边界，都是「静默略过比报错更危险」的场合：
 * 1. 文件名不合规 → 抛错。`1-foo.sql` 被默默跳过，结果是以为升级了、库其实没动；
 * 2. 版本重复 → 抛错。两个文件同版本，先跑哪个不可判定；
 * 3. checksum 取文件全文 sha256。已应用的版本内容被改过，体检能比对出来（只增不改的兜底）。
 */

export const MIGRATION_FILE_PATTERN = /^(\d{3})-([a-z0-9]+(?:-[a-z0-9]+)*)\.sql$/;

export interface MigrationFile {
  version: string;
  slug: string;
  fileName: string;
  filePath: string;
  content: string;
  checksum: string;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function parseMigrationFileName(
  fileName: string,
): { version: string; slug: string } | null {
  const matched: RegExpExecArray | null = MIGRATION_FILE_PATTERN.exec(fileName);
  if (matched === null) return null;
  return { version: matched[1], slug: matched[2] };
}

export function checksumOf(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function loadMigrationFiles(
  dir: string,
): Promise<MigrationFile[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error: unknown) {
    throw new Error(
      `迁移目录不可读：${dir}（${errorMessageOf(error)}）。` +
        '自部署发布必须随包带 deploy/db/migrations；可用 MIGRATIONS_DIR 指定其它目录',
    );
  }

  const sqlNames: string[] = names
    .filter((name: string) => name.endsWith('.sql'))
    .sort();
  const files: MigrationFile[] = [];
  const seen = new Set<string>();

  for (const fileName of sqlNames) {
    const parsed = parseMigrationFileName(fileName);
    if (parsed === null) {
      throw new Error(
        `迁移文件名不合规：${join(dir, fileName)}` +
          '（应为 NNN-slug.sql，如 001-add-skill-card-note.sql）',
      );
    }
    if (seen.has(parsed.version)) {
      throw new Error(
        `迁移版本重复：${parsed.version}（${join(dir, fileName)}）——同一版本只能有一个文件`,
      );
    }
    seen.add(parsed.version);

    const filePath: string = join(dir, fileName);
    const content: string = await readFile(filePath, 'utf8');
    files.push({
      version: parsed.version,
      slug: parsed.slug,
      fileName,
      filePath,
      content,
      checksum: checksumOf(content),
    });
  }

  return files.sort((left: MigrationFile, right: MigrationFile) =>
    left.version.localeCompare(right.version),
  );
}
