# 安全策略 / Security

## 报告漏洞

- 请**不要**在公开 Issue / PR / 讨论里贴密钥、`.env` 内容、真实部署地址或客户数据。
- 报告渠道（按优先级）：
  1. 仓库 **Security** 标签页的 **Report a vulnerability** 私密入口（需仓库已开启 Private vulnerability reporting；若该标签页没有此按钮，说明尚未开启，走第 2 条）
  2. 开一个**不含细节**的 Issue —— 只写「安全问题，请私下联系维护者」，由维护者接洽后换私下渠道沟通
- 报告请附：版本号（`/api/health` 返回）、复现步骤、影响范围、脱敏后的日志或请求片段。

> **维护者**：可在仓库 Settings → Security（Code security）开启 **Private vulnerability reporting**；开启后第 1 条即可用。

## 自部署安全基线

- **对外暴露必须上 HTTPS**，且 `.env` 的 `COOKIE_SECURE` 必须与访问协议一致（http 为 `false`、https 为 `true`）；
  否则会出现「登录成功却立刻 401」。反代配置（关缓冲、转发头覆盖、TLS 叠加栈）见 [`deploy/docker/README.md`](./deploy/docker/README.md)「HTTPS / 反向代理」。
- **MCP 是流式（SSE）通道**：反向代理必须关闭响应缓冲，`X-Forwarded-Proto` / `X-Forwarded-For` / `Host` 必须**覆盖**而不是追加。
- **凭证**：`bdk_` 凭证（控制台签发）与 `OPENAPI_API_KEYS`（`.env`）都只在服务端使用；不要提交进仓库、不要写进前端。
  泄露后立即在控制台吊销（或改 `.env` 后重启）。明文只在签发时显示一次。
- **首次部署**立刻完成安装向导并设置管理员账号；`.env`、`config/runtime.env` 不要纳入版本管理。
- 更新依赖前先看 `npm audit` 与 `THIRD-PARTY-NOTICES.md`。
