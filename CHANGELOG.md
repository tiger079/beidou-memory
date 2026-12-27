# 更新日志 / Changelog

本项目的重要变更。版本号以 `shared/version.ts` 的 `APP_VERSION` 与 GitHub Releases 为准；
更细的版本说明在控制台「系统 → 版本说明」（`/version-notes`）。

## v1.96.0 — 2026-12-26

- 新增常驻小画布与窗口小账本：promote / rewrite / evict、按 revision 回滚、operationId / commandId 幂等、版本 CAS
- 新增可验证进化账本：技能卡预注册基线/候选快照 → 确定性回放与消融裁决 → 接受后自动/手动回滚，人工卡与 pinned 红线保护
- 召回注入规范补充前缀缓存、不可信数据与硬预算要求

## v1.95.0 — 2026-12-18

- 记忆抽取与召回质量优化
- 清理旧平台残留并新增残留门禁（`npm run check:legacy`）

## v1.94.7 — 2026-12-16

- 让 AI Agent 自己完成安装与接入：`docs/install-with-agent.md`、`docs/connect-with-agent.md`，控制台「接入」页新增复制提示词入口

## v1.94.0 — 2026-12-15

- 结构化说话人归属：`speaker` / `context` / `tags`

## v1.93.0 — 2026-12-15

- 控制台签发 `bdk_` 凭证（可吊销；`/openapi/*` 与 `/mcp*` 同权）
- 任务中心、危险区、库级嵌入配置

## v1.92.0 / v1.92.1

- 登录页改为独立路由 `/login`
- 安装向导重启后落点改为整页导航（`window.location.replace`）

## v1.89–v1.91 — 2026-12-15

- 安装向导：示例口令拦截、自动重启、模型自动检测

## v1.85.0 — 2026-12-14

- 控制台全面改版：新分组导航、星座图动效、返回控制台与面包屑
