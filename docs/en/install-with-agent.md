# Deploy BEIDOU with an AI agent (self-hosted)

> **Instruction document for an AI agent.** Your task: install BEIDOU on a Linux machine with Docker, complete the initialization wizard, and hand the user a login URL plus a one-line conclusion.
>
> **For the user**: send this link to your assistant (Claude Code, Codex, Cursor, Trae …) — it does the installation itself.

## 0. Preconditions (stop and ask if not met)

| Item | Requirement | Check |
|---|---|---|
| OS | Linux x86_64 / arm64 | `uname -sm` |
| Docker | Engine ≥ 20.10 | `docker --version` |
| Compose | **v2** (`docker compose`) | `docker compose version` |
| Resources | ≥ 4 cores / 8 GB RAM, ≥ 20 GB free on `/var/lib/docker` | `nproc`, `free -g`, `df -h /var/lib/docker` |
| Port | `8080` free (or user picks another) | `ss -ltn '( sport = :8080 )'` |
| Network | reachable OpenAI-compatible chat + embeddings endpoint | step 3 probe |
| Permission | current user can run `docker` | `docker ps` |

If Docker is missing, port 8080 is taken and the user didn't choose another, RAM < 4 GB, or no LLM endpoint is reachable — stop and ask the user.

## 1. Get the code

> ⚠️ If the repository is private, `curl`/`git clone` need GitHub credentials (`gh auth login` + `gh repo clone`, or an `x-access-token` URL). Stop and ask the user; don't retry blindly.

**Option A — clone**

```bash
git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou
git checkout v1.94.7
ls deploy server client package.json
```

This must show `deploy/`, `server/`, `client/`, `package.json`. Missing any → stop, wrong directory.

## 2. Configure `.env`

```bash
cp deploy/docker/env.example deploy/docker/.env
```

Required keys:

| Key | How to fill | Notes |
|---|---|---|
| `DB_PASSWORD` | `openssl rand -base64 24` | DB password |
| `APP_PORT` | host port, default `8080` | |
| `LLM_BASE_URL` | OpenAI-compatible endpoint, **with `/v1`** | e.g. `http://host.docker.internal:11434/v1` |
| `LLM_API_KEY` | endpoint key; empty for unauthenticated vLLM/Ollama | |
| `LLM_CHAT_MODEL` | chat model id | |
| `LLM_EMBED_MODEL` | embedding model id | |
| `LLM_EMBED_DIMS` | **actual embedding dimension** (e.g. `bge-m3`=1024, `text-embedding-3-large`=3072) | mismatch silently breaks semantic recall; >2000 uses an ANN shadow column |
| `SESSION_SECRET` | leave **empty** (auto-generated) — never a `change-me` value (rejected at startup) | |
| `COOKIE_SECURE` | `false` for http, `true` for https | wrong value = login 200 then 401 |
| `CONSOLE_USERS` | leave empty first; create the account in wizard step 4 | |

Sanity check:

```bash
grep -E '^(DB_PASSWORD|APP_PORT|LLM_BASE_URL|LLM_CHAT_MODEL|LLM_EMBED_MODEL|LLM_EMBED_DIMS)=' deploy/docker/.env
```

Verify embedding dimension against the actual endpoint (e.g. `curl "$LLM_BASE_URL/models" -H "Authorization: Bearer $LLM_API_KEY"`); if it can't be verified, ask the user.

## 3. Start the stack

```bash
docker compose -f deploy/docker/docker-compose.yml up -d --build
```

First build takes 5–15 minutes — do not Ctrl-C.

Verify:

```bash
docker compose -f deploy/docker/docker-compose.yml ps          # db + app Up, db healthy
docker compose -f deploy/docker/docker-compose.yml logs --tail=40 app
curl -fsS -m 10 http://127.0.0.1:${APP_PORT:-8080}/api/health
```

`/api/health` returns 200 JSON; app logs contain no `ExceptionHandler`, no `embedding dims mismatch`, no `Exited`.

## 4. One-time setup token

```bash
docker exec "$(docker compose -f deploy/docker/docker-compose.yml ps -q app)" cat /app/config/setup-token
```

If the file is missing or unreadable: the wizard already completed — skip to step 6.
Treat the token like an install password: don't write it to files, don't echo it in full.

## 5. Finish initialization

**Preferred**: ask the user to open `http://<host>:${APP_PORT:-8080}/setup?t=<token>` in their browser and finish the wizard (probe model → validate dims → create admin account → auto restart → login).

**Automated** (no browser): use the setup API (`POST /api/setup/wizard/probe-model`, `/validate`, `/apply` with header `X-Setup-Token`), request bodies in `shared/setup-wizard.ts` (`consoleUsers` is a JSON **string**). After apply the app restarts itself.

## 6. Verify

1. `GET /api/health` → 200
2. `docker compose -f deploy/docker/docker-compose.yml logs --tail=40 app` → no errors
3. Login works: `curl -fsS -c /tmp/jar -X POST http://127.0.0.1:${APP_PORT:-8080}/api/auth/login -H 'Content-Type: application/json' -d '{"username":"<admin>","password":"<password>"}'` (or use the browser)
4. Report to the user: URL, admin username, **not** the password/token/key, plus the health result.

## 7. Agent discipline

- Never echo or persist secrets (API keys, tokens, passwords) in logs, files, or reports.
- Never `docker compose down -v` (destroys the database volume).
- Never edit source code to bypass errors — stop and report instead.
- If a step fails, include the last 20 log lines in your report and stop.
