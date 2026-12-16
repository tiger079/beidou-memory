# Quickstart (English)

Deploy BEIDOU on a Linux host with Docker Compose, complete the setup wizard, and connect your agent.

## Requirements

- Linux (x86_64 or arm64), Docker Engine ≥ 20.10, Docker Compose **v2** (`docker compose`)
- 4 cores / 8 GB RAM, ≥ 20 GB free disk
- An OpenAI-compatible endpoint for **chat** and **embeddings** (vLLM, Ollama, or a cloud API)

## 1. Start the stack

```bash
git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou
cp deploy/docker/env.example deploy/docker/.env
```

Edit `deploy/docker/.env` — at minimum:

| Key | Value |
|---|---|
| `DB_PASSWORD` | strong random string (`openssl rand -base64 24`) |
| `LLM_BASE_URL` | endpoint URL, **including `/v1`** |
| `LLM_API_KEY` | API key; leave empty for an unauthenticated self-hosted endpoint |
| `LLM_CHAT_MODEL` | chat model id, e.g. `qwen2.5-32b-instruct` |
| `LLM_EMBED_MODEL` | embedding model id, e.g. `bge-m3` |
| `LLM_EMBED_DIMS` | **actual embedding dimension of the model** (must match, or semantic recall silently fails) |
| `SESSION_SECRET` | leave **empty** to auto-generate on first start (recommended) |
| `COOKIE_SECURE` | `false` for plain HTTP, `true` behind HTTPS |

```bash
docker compose -f deploy/docker/docker-compose.yml up -d --build
```

The first build takes 5–15 minutes (image pulls + frontend build).

## 2. Complete the setup wizard

```bash
# one-time setup token (inside the container)
docker exec "$(docker compose -f deploy/docker/docker-compose.yml ps -q app)" cat /app/config/setup-token
```

Open `http://<host>:8080/setup?t=<token>`: probe the model → validate embedding dimension → create the admin account → the app restarts automatically → log in.

Health check: `curl -fsS http://127.0.0.1:8080/api/health`.

## 3. Connect an agent

In the console **Access** page: create an agent → issue a `bdk_` key → copy the access card. Or connect by MCP directly:

```bash
claude mcp add --transport http beidou http://<host>:8080/mcp/<agentId> \
  --header "Authorization: Bearer bdk_..."
```

More clients (Cursor / Codex / Claude Desktop / Cherry Studio): [`docs/connect-clients.en.md`](../connect-clients.en.md).
Agent-executable guides: [`install-with-agent.md`](./install-with-agent.md) · [`connect-with-agent.md`](./connect-with-agent.md).
Full Docker guide: [`deploy/docker/README.md`](../../deploy/docker/README.md).
