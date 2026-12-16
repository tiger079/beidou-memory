# Client connection matrix

Prerequisite: the instance is deployed; create an agent and issue a `bdk_` key in the console's **Access** page.

- **Endpoint**: single-bank `http://<host>:8080/mcp/<agentId>` (recommended; `bankId` can be omitted) or multi-bank `http://<host>:8080/mcp`
- **Auth**: header `Authorization: Bearer bdk_...`
- **Transport**: Streamable HTTP (not stdio). If behind a reverse proxy, disable response buffering (nginx `proxy_buffering off`, Caddy `flush_interval -1`) or `initialize` will hang.
- After configuring, reconnect / refresh the tool list. You should see 6 tools: `memory_whoami`, `memory_banks`, `memory_recall`, `memory_retain`, `memory_retain_status`, `memory_skill_trial`.

## Claude Code

```bash
claude mcp add --transport http beidou "http://<host>:8080/mcp/<agentId>" \
  --header "Authorization: Bearer bdk_..."
claude mcp list        # expect: beidou ... connected
```

## Cursor

Create `.cursor/mcp.json` in the project (or `~/.cursor/mcp.json` globally):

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

Refresh under `Settings → MCP` (or restart the window).

## Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.beidou]
url = "http://<host>:8080/mcp/<agentId>"
bearer_token_env_var = "BEIDOU_MCP_TOKEN"
```

Then `export BEIDOU_MCP_TOKEN=bdk_...` (use an env var, don't store the key in the file). Field names vary slightly across Codex versions — check its docs.

## Claude Desktop (stdio bridge)

Claude Desktop only launches local commands; bridge HTTP with `mcp-remote`:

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

Settings → MCP Servers → Add → type **HTTP**: URL = single-bank endpoint, add header `Authorization: Bearer bdk_...`, save and enable.

---

Verify with: `memory_whoami` (read-only probe) → `memory_banks` → `memory_recall` → `memory_retain` → `memory_retain_status`.

HTTP-only clients can use REST: `POST /openapi/memory/agents/<agentId>/retain`, `…/recall`, `…/retain-status` (contract: `docs/openapi.json`). Error table and multi-bank details: see [`docs/en/connect-with-agent.md`](./connect-with-agent.md).
