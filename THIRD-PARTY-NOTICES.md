# 第三方组件许可声明（THIRD-PARTY-NOTICES）

本项目以 MITNC-1.0（MIT + NO CLAUDE）许可发布（见仓库根 `LICENSE`，Copyright (c) 2026 tiger079）。本文件逐条列出分发物中包含的第三方组件及其许可；第三方组件仍适用各自许可证，不受本项目许可变更影响。

## 1. @modelcontextprotocol/sdk

- 名称：`@modelcontextprotocol/sdk`（当前版本 1.32.2，自部署原生 MCP 通道使用）
- 许可：MIT
- 版权行：Copyright (c) Model Context Protocol contributors
- 许可文本位置：`node_modules/@modelcontextprotocol/sdk/LICENSE`
- 链接：https://github.com/modelcontextprotocol/typescript-sdk

## 2. Phosphor Icons（`ph-graph`）

- 名称：Phosphor Icons —— 品牌图标 `ph-graph`（经 `client/src/components/BrandIcon.tsx` 使用）
- 许可：MIT
- 版权行：Copyright (c) Phosphor Icons contributors
- 链接：https://github.com/phosphor-icons/core （`LICENSE`）

## 3. 其余运行时依赖

其余直接与间接依赖以各包 `package.json` 的 `license` 字段与包内 `LICENSE` 为准，以 MIT 与 Apache-2.0 为主。完整清单可用 `npm ls --all` 枚举；如新增依赖的许可影响分发，须更新本文件。

## 维护

- 新增/升级第三方依赖影响许可时更新本文件，并同步关于页 `/about` 的摘要。
- 本文件与 `LICENSE` 随导出包分发（`scripts/selfhost/package-contents.mjs` 的 `INCLUDE_FILES`），并 `COPY` 进自部署镜像（`deploy/docker/Dockerfile.local`）。
