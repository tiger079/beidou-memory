# 数据库增量迁移（migrations）

**这里是第二版及以后的唯一升级路径。** `deploy/db/*.sql` 是空卷基线（由 db 容器 initdb 渲染并回放），**只服务首次建库，不承载任何后续变更**。

## 约定

- 文件名：`NNN-slug.sql`，`NNN` 三位数字递增（`001`、`002`…），`slug` 小写连字符。
- **只增不改**：已发布的迁移文件禁止编辑。checksum 取文件全文 sha256，改了历史文件会与 `schema_migrations.checksum` 对不上（体检可比对出来）。
- 每个文件**自身幂等**：用 `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`，重跑不报错。
- **禁止 `CONCURRENTLY`**：runner 在事务内执行单个文件，`CREATE INDEX CONCURRENTLY` 不能在事务块内运行。大表建索引请写成「迁移只加列/加约束」+ 发布后人工执行 `CONCURRENTLY` 步骤，并在版本说明里写清。
- 一个文件对应一次发布的最小结构变更，别把不相关的变更塞进同一个文件（失败回滚是整文件级的）。

## 执行时机

应用启动时、对外监听端口之前由 `MigrateService` 执行（`server/platform/adapters/local/migrate/`）：

- `MIGRATE_ON_BOOT=true`（缺省）：检测并应用待应用的迁移；
- `MIGRATE_ON_BOOT=false`：只打印待应用列表，不动库（给「先人工备份」的谨慎部署用）；
- 全程持 `pg_advisory_lock`，多副本/重启不会重复执行；
- 应用前 `pg_dump -Fc` 备份到 `config/backups/pre-migrate-<version>-<ts>.dump`，保留最近 5 份（`BACKUP_BEFORE_MIGRATE=false` 可关，不推荐）；
- 失败：回滚该文件 → 写 `schema_migration_failures` → **进程退出**（fail-loud，不允许带着半套结构对外服务）。

## 首次部署为什么不会「重放」这些迁移

空卷由 initdb 建好完整结构，此时 `banks` 存在而 `schema_migrations` 不存在 → runner 判定为**基线**：建记录表、把当前全部迁移标记为「已应用」（`duration_ms=0`）、打一行 `[migrate] 基线：…`，**不执行任何 SQL**。

所以新增迁移时，它同时是「第二版升级脚本」和「新客户基线的一部分」——新客户不需要跑它（initdb 已含该结构），老客户靠它升级。两边结果必须一致：**改表结构的迁移，必须同时把 `deploy/db/01-tables.sql` 等基线文件更新到同一形态**（否则新老客户结构分叉）。

## 自动校验（构建期）

`node scripts/selfhost/check-migrations-baseline.mjs`（已挂进 `build.mjs`，在可移植性校验之前）：
扫描迁移里的 `ALTER TABLE ... ADD COLUMN` 与 `CREATE TABLE`，断言 `01-tables.sql` 的建表块里**已经有**同名列/表。
缺了即构建失败——防止「老客户升级正常、新客户静默缺列」的分叉。

## 手工执行

```bash
# 看当前状态（不动库）
MIGRATE_ON_BOOT=false docker compose ... up -d app && docker compose ... logs app | grep migrate

# 只重跑未应用的迁移（体检 db-migrations 组的 retry-migrations 按钮同一实现）
# 或直接重启 app（迁移在启动时自动执行）
```

## 目录里为什么有 README.md

目录必须随包存在（`deploy/db` 整目录进导出包与镜像）。git 不保留空目录，所以用本文件占位；runner 只扫 `*.sql`。
