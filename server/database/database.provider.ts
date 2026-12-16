/**
 * 数据库端口：token 与类型名与平台完全一致，业务代码零改动。
 *
 * - 托管形态：PlatformModule 已用同一 token 提供平台连接池，
 *   本文件只做常量与类型出口，不新增 provider。
 * - 自部署形态：`local-database.module.ts` 用同一 token 提供
 *   `drizzle(postgres(DATABASE_URL))`，业务代码无需感知。
 *
 * token 值必须与平台一致（平台实现是字符串常量 `'DRIZZLE_DATABASE'`），
 * 否则托管形态下注入会找不到 provider。
 */

export const DRIZZLE_DATABASE = 'DRIZZLE_DATABASE';

export type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
