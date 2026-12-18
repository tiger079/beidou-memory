# 参与贡献

欢迎提 Issue / PR。这个仓库同时是**可自部署的线上形态**，所以对改动的验证要求比较高：每个 PR 都应该能在干净环境里 `npm ci && npm run build && npm test` 通过。

## 开始之前

- 需要 Node.js ≥ 22、npm ≥ 10；如果要验证容器链路，还需要 Docker 与 Docker Compose v2。
- 先搜一下已有 Issue，避免重复；大的改动请先开 Issue 对齐方向再做。

## 本地开发

```bash
npm ci --ignore-scripts
npm run type:check          # server + client 类型检查
npm test                    # 344 条单测（不需要数据库；需要 DB 的会自动跳过）
node scripts/selfhost/check-portability.mjs   # 导入图 / 共享层边界 / Dockerfile COPY 一致性
node scripts/selfhost/check-legacy-residue.mjs # 旧平台残留（旧网关名 / 旧沙箱路径）必须 0 命中
npm run build               # 品牌冻结断言 → 迁移基线 → 可移植性 → 服务端 swc → 前端 vite
```

需要连真实数据库的测试：设置 `DATABASE_URL` 后运行 `node scripts/run-tests.mjs --all`。

## 一些约定

- **品牌与契约冻结**：表名、API 路由、MCP 工具名（`memory_*`）、环境变量名、`shared/api.interface.ts` 的导出/导入字段不要改名——`scripts/selfhost/check-brand-freeze.mjs` 会拦。
- **共享层边界**：`server/modules/**`、`shared/**`、`client/src/api/**` 不允许 import `platform/adapters/local/*`、`setup/*`、`ann-shadow.*`（`check-portability` 会拦）。
- **schema 变更**：改 `deploy/db` 下 SQL 的同时要过 `node scripts/selfhost/check-migrations-baseline.mjs`；本地渲染可用 `bash deploy/db/render-initdb.sh <输出目录>`。
- **安全**：不要在 Issue/PR 里贴密钥、`.env` 内容、真实部署地址。凭证只用 `bdk_` 占位符。
- **提交信息**：一句话说明「改了什么 / 为什么」，中英文均可。

## 可以入手的方向

- 文档：更清晰的部署示例、客户端配置片段（Cursor / Claude Code / Cherry Studio 等）
- 测试：需要数据库的端到端用例、边界输入（超长文本、并发写入、维度不一致）
- 模型接入：嵌入 / 重排模型的兼容性反馈
- UI：控制台可访问性、移动端适配

## 报告问题

请附上：版本号（`v1.94.7`，或 `/api/health` 的返回）、复现步骤、期望与实际结果、相关日志（**先去掉密钥与内网地址**）。安全问题请勿公开提交 Issue。
