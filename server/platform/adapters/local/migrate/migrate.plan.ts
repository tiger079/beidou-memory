import type { MigrationFile } from './migrate.files';

/**
 * 基线判定与待应用计算（纯函数，v1.67.0）。
 *
 * 判定只看 catalog（`to_regclass`），不数行数：空表也是「结构已建」，
 * `count(*)` 会把「刚建好还没写入」误判成没有结构。
 *
 * 三种局面：
 * - 业务表在、记录表不在 → **baseline**：空卷 initdb 建的库，不执行任何迁移，
 *   只把当前全部版本标记为已应用。老客户从 v1.66 升级上来时走的也是这条
 *   （他们的库同样没有记录表），所以不会重放历史迁移；
 * - 记录表在 → **apply**：只应用比已应用版本大的文件；
 * - 两者都不在 → **refuse-no-schema**：db 容器还没完成 initdb，此时迁移
 *   会把一个空库改造成半套结构，必须拒绝并让运维先起 db。
 */

export type BootstrapDecision = 'baseline' | 'apply' | 'refuse-no-schema';

export interface SchemaProbe {
  businessTable: boolean;
  historyTable: boolean;
}

export function decideBootstrap(probe: SchemaProbe): BootstrapDecision {
  if (probe.historyTable) return 'apply';
  if (probe.businessTable) return 'baseline';
  return 'refuse-no-schema';
}

/** 未应用的迁移（保持文件序）。用 Set 而非 `version > max`：中间层被手工删掉的版本也能补上。 */
export function pendingMigrations(
  files: readonly MigrationFile[],
  appliedVersions: readonly string[],
): MigrationFile[] {
  const applied = new Set<string>(appliedVersions);
  return files.filter((file: MigrationFile) => !applied.has(file.version));
}

export interface BaselineRow {
  version: string;
  slug: string;
  checksum: string;
}

export function baselineRows(files: readonly MigrationFile[]): BaselineRow[] {
  return files.map((file: MigrationFile) => ({
    version: file.version,
    slug: file.slug,
    checksum: file.checksum,
  }));
}

/** 已应用集合里出现「目录里没有的版本」= 有人删掉了历史文件，体检要报出来 */
export function unknownAppliedVersions(
  files: readonly MigrationFile[],
  appliedVersions: readonly string[],
): string[] {
  const known = new Set<string>(
    files.map((file: MigrationFile) => file.version),
  );
  return appliedVersions
    .filter((version: string) => !known.has(version))
    .sort((left: string, right: string) => left.localeCompare(right));
}
