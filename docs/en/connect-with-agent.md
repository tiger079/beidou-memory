# Connect with BEIDOU (using an AI agent)

> **Instruction document for an AI agent.** Your job: connect yourself (or another agent the user names) to an **already deployed** BEIDOU instance, run the recall → retain → read-back loop, and report the result to the user.
>
> **For the user**: send this file's link together with your access-card details to your assistant (Claude Code, Cursor, Codex, Trae …); it configures MCP and verifies recall and writes on its own.
>
> Prerequisite: the instance is deployed and initialized (`GET /api/setup/health` → `summary.fail` is 0).

---

## 1. Ask the user for four things (stop if any is missing)

| # | Item | Where to get it | Looks like |
|---|---|---|---|
| 1 | **Base URL** | Console address bar | `https://memory.example.com`, `http://10.1.2.3:8080` (no trailing `/`) |
| 2 | **agentId** | Console **Access** page → agent card | UUID, e.g. `6405d9bb-…` |
| 3 | **bankId** (memory bank) | same card ("bound bank") | UUID, e.g. `f58aca23-…` |
| 4 | **API key** | Access page → credential (starts with `bdk_`) | long random string |

**Rules**: item 4 must be **pasted by the user**. Never guess it, never use a sample value, never print it in logs/commits/reports. Use env vars (`$BEIDOU_KEY`) in every command below.

## 2. Choose a channel

| Channel | When | Endpoint | Auth |
|---|---|---|---|
| **MCP (recommended)** | Any MCP-capable assistant | `POST <base>/mcp/<agentId>` (single bank) or `POST <base>/mcp` (multi-bank) | `Authorization: Bearer <key>` |
| **REST (fallback)** | HTTP-only clients | `POST <base>/openapi/memory/agents/<agentId>/retain`, `…/recall`, `…/retain-status` | `Authorization: Bearer <key>` |

MCP uses **Streamable HTTP** (not stdio). If a reverse proxy is in front, disable response buffering, otherwise `initialize` hangs.

## 3. Configure MCP

### 3.1 Claude Code

```bash
export BEIDOU_BASE="https://memory.example.com"
export BEIDOU_KEY="<key>"
export BEIDOU_AGENT="6405d9bb-..."

claude mcp add --transport http beidou "$BEIDOU_BASE/mcp/$BEIDOU_AGENT" \
  --header "Authorization: Bearer $BEIDOU_KEY"
claude mcp list            # expect: beidou ... connected
```

### 3.2 Other MCP clients (JSON)

```json
{
  "mcpServers": {
    "beidou": {
      "type": "http",
      "url": "https://memory.example.com/mcp/6405d9bb-...",
      "headers": { "Authorization": "Bearer <key>" }
    }
  }
}
```

Per-client paths (Cursor / Codex / Claude Desktop / Cherry Studio): [`docs/connect-clients.en.md`](../connect-clients.en.md).

After saving, reconnect / refresh the tool list. You should see six tools:

```
memory_whoami  memory_banks  memory_recall
memory_retain  memory_retain_status  memory_skill_trial
```

### 3.3 Claude Desktop (via the mcp-remote bridge)

Claude Desktop's `mcpServers` only accepts local commands (stdio); use `mcp-remote` to bridge to the HTTP endpoint.
Config file: macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "beidou": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://memory.example.com/mcp/6405d9bb-...",
        "--header", "Authorization: Bearer <key>"
      ]
    }
  }
}
```

Fully quit and restart Claude Desktop after saving (a new chat is not enough).

### 3.4 Auth and transport (all three clients)

- **Auth**: every request carries `Authorization: Bearer bdk_...` (issued under Access → Credentials in the console, shown once). Missing/wrong → 401.
- **Transport**: Streamable HTTP, not stdio. The server answers with `application/json` or `text/event-stream` (SSE) depending on the client's `Accept`; the client must allow both: `Accept: application/json, text/event-stream`.
- **Disable proxy buffering first**: nginx `proxy_buffering off`, Caddy `flush_interval -1`; otherwise SSE gets buffered and `initialize` hangs.
- More clients (Codex CLI / Cherry Studio …): [`connect-clients.en.md`](../connect-clients.en.md).

## 4. Verify: whoami → banks → recall → retain → read-back

1. Call `memory_whoami` — read-only probe; confirm scope (`single` + agentId/bankId) and auth type (`bdk_` or env key).
2. Call `memory_banks` — the bound bank should be listed.
3. Call `memory_recall` with `{"query": "ping"}` — empty is fine; it proves auth and routing.
4. Call `memory_retain` with a harmless note, e.g. `{"content":"[connect self-test] BEIDOU MCP connectivity check — no business meaning, safe to delete","tags":["self-test"]}`.
5. Poll `memory_retain_status` with the returned `auditId` until it completes, then `memory_recall` the same text to confirm it is readable.
6. Report: base URL, agentId, channel, tools found, whoami result, self-test item id. **Never include the key.**

## 5. REST fallback (curl)

```bash
BASE="https://memory.example.com"; KEY="<key>"; AGENT="6405d9bb-..."

curl -sS -X POST "$BASE/openapi/memory/agents/$AGENT/retain" \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"content":"[connect self-test] no business meaning"}'

curl -sS -X POST "$BASE/openapi/memory/agents/$AGENT/recall" \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"query":"connect self-test"}'
```

## 6. Error table

| Symptom | Likely cause | Fix |
|---|---|---|
| 401 `invalid token` | key wrong/revoked | issue a new `bdk_` key in the console |
| 401 `agent mismatch` | key bound to another agent | use that agent's key or path |
| 403 | credential not bound to this agent | re-check access card |
| `initialize` hangs / times out | proxy buffering / TLS terminator | disable buffering; Streamable HTTP needs no chunk buffering |
| 404 on `/mcp` | using hosted-style gateway path | use this deployment's `/mcp/<agentId>` |
| 503 `not_initialized` | setup wizard not finished | finish `/setup` first |
| recall returns nothing | embedding dims mismatch, or memory still processing | check `LLM_EMBED_DIMS`; poll `memory_retain_status` |

## 7. Discipline

- Never echo, log, or commit the key. Never call `down -v` or modify source to work around errors.
- If any critical step fails, stop and report the exact error to the user instead of retrying blindly.
