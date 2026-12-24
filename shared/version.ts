/**
 * 产品版本单一事实源（v1.67.1）。
 *
 * 为什么从 `client/src/version-notes/latest.ts` 搬到这里：版本不只前端在用——
 * 迁移前备份文件名（`pre-migrate-<version>-<ts>.dump`）、启动日志、导出包名
 * （`beidou-<version>.tar.gz`）、关于页都读它。原先前端独有时，服务端只能拿到
 * `unknown`，于是备份名变成 `pre-migrate-unknown-…`（客户实测踩到）。
 *
 * 改版本 = 只改这一个常量 + 新增一篇 `client/src/version-notes/`；`latest.ts` 只做转发。
 */
export const APP_VERSION = 'v1.95.0';
