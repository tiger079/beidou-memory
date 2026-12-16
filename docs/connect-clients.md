# 接入矩阵：常见客户端配置

前提：实例已部署完成；在控制台「接入」页新建智能体 → 签发一枚 `bdk_` 凭证 → 复制接入卡。

- **端点**：单库 `http://<host>:8080/mcp/<agentId>`（推荐，已绑定智能体，`bankId` 可省略）或多库 `http://<host>:8080/mcp`
- **鉴权**：请求头 `Authorization: Bearer bdk_...`
- **传输**：Streamable HTTP（不是 stdio）。若前面有反向代理，必须关闭响应缓冲（nginx `proxy_buffering off`、Caddy `flush_interval -1`），否则 `initialize` 会卡住
- 配完后**重连 MCP / 刷新工具列表**（多数客户端需要新开会话）；应看到 6 个工具：`memory_whoami`、`memory_banks`、`memory_recall`、`memory_retain`、`memory_retain_status`、`memory_skill_trial`

---

## Claude Code

```bash
claude mcp add --transport http beidou "http://<host>:8080/mcp/<agentId>" \
  --header "Authorization: Bearer bdk_..."
claude mcp list        # 期望：beidou … connected
```

## Cursor

新建项目级 `.cursor/mcp.json`（或全局 `~/.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "beidou": {
      "url": "http://<host>:8080/mcp/<agentId>",
      "headers": { "Authorization": "Bearer bdk_..." }
    }
  }
}
```

保存后在 Cursor `Settings → MCP` 刷新（或重启窗口）。

## Codex CLI

`~/.codex/config.toml`：

```toml
[mcp_servers.beidou]
url = "http://<host>:8080/mcp/<agentId>"
bearer_token_env_var = "BEIDOU_MCP_TOKEN"
```

然后 `export BEIDOU_MCP_TOKEN=bdk_...`（用环境变量，别把凭证写进配置文件）。
不同 Codex 版本的字段名可能略有差异，以 `codex --help` / 当前文档为准。

## Claude Desktop（需要 stdio 桥接）

Claude Desktop 的 `mcpServers` 只接受本地命令，可用 `mcp-remote` 桥接 HTTP：

```json
{
  "mcpServers": {
    "beidou": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "http://<host>:8080/mcp/<agentId>",
        "--header", "Authorization: Bearer bdk_..."
      ]
    }
  }
}
```

## Cherry Studio

设置 → MCP 服务器 → 添加 → 类型选 **HTTP**：URL 填单库端点，在自定义 Header 里加 `Authorization: Bearer bdk_...`，保存并启用。

---

## 先验证再用

配好后让助手按顺序调用一次：`memory_whoami`（只读探针，确认作用域与鉴权）→ `memory_banks` → `memory_recall` → `memory_retain` → `memory_retain_status`。

- 只有 HTTP 客户端的场景：改用 REST `POST /openapi/memory/agents/<agentId>/retain`、`…/recall`、`…/retain-status`（契约见 `docs/openapi.json`）
- 报错对照表、多库场景与接入卡字段说明：见 [`connect-with-agent.md`](./connect-with-agent.md)
