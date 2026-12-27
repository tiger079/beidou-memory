<div align="center">

<img src="docs/assets/banner.svg" alt="BEIDOU — knowledge connected like stars" width="100%" />

**Long-term memory for AI agents** · six-way recall · skill cards · belief ledger · one `docker compose` to self-host

<p>
  <a href="https://github.com/tiger079/beidou-memory/releases"><img src="https://img.shields.io/github/v/release/tiger079/beidou-memory?style=for-the-badge&color=0EA5E9" alt="Latest release" /></a>
  <a href="https://github.com/tiger079/beidou-memory/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tiger079/beidou-memory/ci.yml?style=for-the-badge" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red?style=for-the-badge" alt="License MITNC-1.0" /></a>
  <img src="https://img.shields.io/badge/Node-%E2%89%A522.0-43853D?style=for-the-badge&logo=node.js&logoColor=white" alt="Node >= 22" />
  <img src="https://img.shields.io/badge/Docker-Compose%20v2-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose v2" />
  <img src="https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL pgvector" />
  <img src="https://img.shields.io/badge/MCP-Streamable%20HTTP-0EA5E9?style=for-the-badge" alt="MCP Streamable HTTP" />
</p>

<p>
  <a href="https://tiger079.github.io/beidou-memory/"><b>Live site ↗</b></a> ·
  <a href="https://tiger079.github.io/beidou-memory/story/"><b>Story edition ↗</b></a> ·
  <a href="#what-is-beidou"><b>What is BEIDOU</b></a> ·
  <a href="#highlights-at-a-glance">Highlights</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-problem-does-it-solve">What it solves</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#connect-your-agent">Connect an agent</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#recent-updates">Updates</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="#who-its-for">Who it's for</a> ·
  <a href="#license">License</a>
</p>

</div>

<p align="center"><a href="./README.md">Chinese README</a> · <b>English</b></p>

![Demo: Overview → Agents → Entity constellation → Access → Governance](docs/assets/demo.en.gif)

> 🌐 **Live intro site**: [Technical edition](https://tiger079.github.io/beidou-memory/) · [Story edition (for non-technical readers)](https://tiger079.github.io/beidou-memory/story/) — hosted on GitHub Pages

## What is BEIDOU

**A long-term memory layer for AI agents.** Hand it an experience and it extracts a structured five-layer memory network (four memory tables: facts / experiences / observations / mental models, plus an entity-relation graph); retrieve it later with **six-way recall** (keyword / entity graph / temporal / vector / full-text BM25 / link diffusion → RRF fusion → optional LLM rerank). Capture "how-to" as **skill cards** with a reliability score η; record every change in a **belief ledger** that stays traceable and restorable. One agent = one memory bank; connect over **MCP** or REST, and self-host everything with one `docker compose`.

> **RAG looks up documents; BEIDOU remembers what the agent has done.** It forgets with better judgment, and gets more accurate the more you use it.

## Highlights at a glance

- 🔎 **Six-way recall — not a single vector path.** Keyword / entity graph / temporal / vector / full-text BM25 / link diffusion in parallel → RRF (k=60) fusion → optional LLM rerank; if one path degrades, the rest still answer.
- 🛠️ **Skill cards — capture the "how".** Reliability score η: starts at 0.5; first verified pass → 0.75, first verified fail → 0.25; after 3 trials it is promoted/archived (η ≥ 0.5 promotes; an active card below 0.25 is archived). Candidate → active → archived lifecycle with trial reporting: the more you use them, the sharper they get.
- 📒 **A ledger, not an overwrite.** Contradictions are self-checked, human-arbitrated, then recorded in the belief ledger (pre-image + hash + timestamp). Merging is not deleting — merged items go to a restorable archive.
- 🏛️ **One agent, one bank.** Bank-level isolation, `bdk_` credential issue/revoke and per-write audit; cross-bank requests are rejected at the gateway.
- 🔌 **Native MCP endpoint.** Streamable HTTP MCP with 6 tools plus an OpenAI-compatible REST API — one line of client config to connect.
- 🐳 **One `docker compose` to self-host.** App + PostgreSQL(pgvector); any OpenAI-compatible endpoint (Ollama / vLLM included); your data stays inside your network.
- 🇨🇳 **Chinese-first.** Built-in Chinese tokenizer + bigrams on the write side; BM25 and Chinese phrase queries hit on the read side.

<sub>See [product notes §6](./docs/beidou-product-overview.md) for how BEIDOU differs from other memory frameworks (competitor notes are drawn from public material and not individually source-verified).</sub>

## Quick start

Prerequisites: Linux host (**prebuilt images are linux/amd64 only** — on ARM, build from source), Docker **24+** / Docker Compose **v2**, **≥ 4 GB RAM** (8 GB recommended), and an OpenAI-compatible endpoint (vLLM, Ollama, or a commercial API).

**Use the prebuilt image (no `--build`; recommended):**

```bash
git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou
cp deploy/docker/env.example deploy/docker/.env      # fill DB_PASSWORD etc. (see table; LLM_* may stay empty and be filled in the wizard)
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env pull app
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build
```
Image: `ghcr.io/tiger079/beidou-memory:latest` (version tag: `ghcr.io/tiger079/beidou-memory:1.96.0`).

<details>
<summary>Build from source (first build: 5–15 minutes)</summary>

```bash
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build
```

</details>

Open `http://<host>:8080/setup` and follow the setup wizard (the one-time token is in the container at `/app/config/setup-token`).

<details>
<summary>Full steps / required .env keys / AI-agent install / connect your agent</summary>

### 1. Start a stack with Docker Compose

Change these keys in `deploy/docker/.env` (leave the rest at their defaults):

| Key | What to put there |
|---|---|
| `DB_PASSWORD` | A strong random string (`openssl rand -base64 24`) |
| `LLM_BASE_URL` | OpenAI-compatible endpoint, **must include `/v1`** |
| `LLM_API_KEY` | Endpoint API key; leave empty for an unauthenticated self-hosted endpoint |
| `LLM_CHAT_MODEL` | Chat model id (e.g. `qwen2.5-32b-instruct`) |
| `LLM_EMBED_MODEL` | Embedding model id (e.g. `bge-m3`) |
| `LLM_EMBED_DIMS` | **The embedding model's actual output dimension** — must match the model; on startup there is a three-way probe (column / config / model output) and a mismatch **exits immediately** (`EMBED_PROBE_ON_STARTUP=false` skips it — not recommended) |
| `SESSION_SECRET` | Session-signing secret: **leave empty** to auto-generate a random key on first start (recommended); or set `openssl rand -base64 32`. Never use the `change-me` example value — startup is rejected |
| `COOKIE_SECURE` | `false` for plain HTTP; `true` once HTTPS is enabled |

> The `LLM_BASE_URL=http://host.docker.internal:11434/v1` in the sample `.env` targets Docker Desktop (macOS / Windows); **on Linux `host.docker.internal` does not resolve by default** — use the host IP, add `extra_hosts: ["host.docker.internal:host-gateway"]` to the compose file, or use the service name when the model runs on the same compose network. See [`docs/local-models.md`](./docs/local-models.md).
>
> `LLM_*` may be left empty: the first start opens the setup wizard where you enter the model endpoint / key / model ids. Other optional keys (`APP_PORT`, `BEIDOU_IMAGE`, `CONSOLE_USERS`, …) are documented in [`deploy/docker/env.example`](./deploy/docker/env.example).

If you chose the source build, the first run pulls images and compiles the frontend; usually 5–15 minutes (the prebuilt image starts right away). Once it is up, open `http://<host>:8080/setup` and read the one-time setup token:

```bash
docker exec "$(docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env ps -q app)" cat /app/config/setup-token
```

The wizard probes the model → validates the embedding dimension → creates the admin account → restarts automatically → redirects to the login page.

> Step-by-step manual instructions, deployment health check, TLS, backup and restore: [`deploy/docker/README.md`](./deploy/docker/README.md)

### 2. Let an AI agent install or connect it for you

Give either prompt below to your AI assistant (Claude Code, Codex, Cursor, Trae, …). It will read the matching guide and do the work:

```
Deploy BEIDOU (self-hosted): https://raw.githubusercontent.com/tiger079/beidou-memory/main/docs/en/install-with-agent.md
```

```
Connect this AI assistant to BEIDOU memory: https://raw.githubusercontent.com/tiger079/beidou-memory/main/docs/en/connect-with-agent.md
```

Both guides are **machine-executable**: the install guide includes prerequisite checks, copyable commands and the expected output of each step; the connection guide includes both MCP and REST configurations, a `whoami → banks → recall → retain` verification flow, an error table and a reporting template. Both state the execution rules: **never echo secrets; stop and report if a key step fails**.

- Install guide (for an agent): [`docs/en/install-with-agent.md`](./docs/en/install-with-agent.md)
- Connection guide (for an agent): [`docs/en/connect-with-agent.md`](./docs/en/connect-with-agent.md)

> The console has the same entry: the “Copy the agent connection prompt” button on the Access page fills in the current deployment address and agent details.
>
> Chinese originals: [`docs/install-with-agent.md`](./docs/install-with-agent.md) / [`docs/connect-with-agent.md`](./docs/connect-with-agent.md). If the repository is private, the `raw.githubusercontent.com` link needs credentials; you can clone the repo locally and point the AI assistant at the local files instead.

### 3. Connect your agent

In the console's Access page, create an agent → issue a `bdk_` credential → copy the connection card. Or use MCP directly:

```bash
# Single-bank endpoint: bound to one agent, bankId can be omitted
claude mcp add --transport http beidou http://<host>:8080/mcp/<agentId> \
  --header "Authorization: Bearer bdk_..."
```

</details>

## What problem does it solve

BEIDOU replaces neither the LLM nor a search engine — it covers **the part the model cannot remember**: cross-session facts, what the agent did, accumulated "how-to" knowledge, and which memory superseded which.

| Capability | Ordinary RAG / vector DB | BEIDOU |
|---|---|---|
| Centered on experience | Document-centric | **Five-layer memory network (facts / experiences / observations / mental models) + entity relations** |
| Retrieval | Single-path vector + optional rerank | **Six-way recall + RRF fusion + LLM rerank** |
| Reusable experience | No | **Skill cards: reliability score η + three-state lifecycle + trial feedback** |
| How changes are recorded | Overwrite and lose history | **Belief ledger records every change, keeps pre-images, restorable** |
| Contradictions | None | **Contradiction sweep + human arbitration; record, never silently overwrite** |
| Traceability | Partial | **An audit row per write** |
| Deployment | Cloud or self-hosted | **MITNC-1.0 license, fully self-hosted with one `docker compose` command** |

<sub>Compared only against the general "ordinary RAG / vector database" approach; other memory frameworks make different trade-offs — refer to their own up-to-date docs.</sub>

## Who it's for

- **Agent developers**: every new session starts from zero; stuffing the whole history into context is expensive and noisy.
- **Business systems (ticketing / operations / support / knowledge bases)**: they store tickets but not experience; when a senior employee leaves, the know-how leaves with them.
- **Unattended agents / scheduled jobs**: no one logs in, so credentials must be issued and revoked autonomously and every write must be traceable.

One agent = one memory bank. There are only two ways to connect: **MCP (Streamable HTTP)** or an **OpenAI-compatible REST API**.

## Features

| | Capability | What it does |
|---|---|---|
| 🧠 | **Five-layer memory network** | Four memory tables — facts (`world_facts`), experiences (`experiences`), observations (`observations`), mental models (`mental_models`) — plus an entity and relation graph. Incoming text is automatically extracted into structured items, not stored as raw chunks |
| 🔎 | **Six-way recall + RRF fusion + rerank** | Keyword / entity graph / temporal / vector (pgvector) / Chinese full-text BM25 / memory-link diffusion. Results go through reciprocal-rank fusion, optional LLM rerank, then dedupe, session diversity and token-budget trimming |
| 🕸️ | **Memory links** | Four edge families: temporal, semantic, entity and causal. At recall time, expand one hop from top-scoring seeds (500 ms hard timeout; degrades to empty without slowing the main path) |
| 🛠️ | **Skill cards (procedural memory)** | Turn “how to do it” into skill cards with a reliability score η, a three-state lifecycle (candidate → active → archived) and trial feedback — improving with use |
| 🧭 | **Resident canvas and evolution ledger** | A hard-budget resident canvas per bank plus a per-window ledger (revision rollback, idempotency, CAS); skill-card changes are pre-registered, judged by deterministic replay / ablation, and accepted or auto-rolled back — manual and pinned cards are protected redlines |
| 📒 | **Trustworthy governance** | Every write has an audit row; a belief ledger records who superseded whom and keeps pre-images; a contradiction check records issues instead of silently overwriting them, waiting for human arbitration; offline dedup and a retract archive allow one-click restore |
| 🗣️ | **Speaker attribution** | Every memory can carry `speaker` (user / assistant / system / tool / external) + `context` + `tags`; recall can filter by speaker and tags |
| 🔌 | **Native MCP endpoint** | Self-hosted builds include a Streamable HTTP MCP server (6 tools); any MCP-capable assistant connects with a one-line config change |
| 🖥️ | **Built-in console** | Memory-bank overview, entity constellation, memory list and detail, write audit, task center, skill cards, contradiction arbitration, snapshots and restore, setup wizard, deployment health check |
| 📦 | **Fully self-hosted** | App + PostgreSQL(pgvector) in one `docker compose` stack; any OpenAI-compatible LLM / embedding endpoint; `bdk_` credentials can be issued and revoked by you |

### UI preview

| Overview | Entity constellation | Access |
|---|---|---|
| ![Overview](docs/assets/console-overview.png) | ![Entity constellation](docs/assets/console-constellation.png) | ![Access](docs/assets/console-access.png) |

> Setup wizard: the first start walks you through model probe → dimension check → admin account → automatic restart (`http://<host>:8080/setup`).

## How it works

```mermaid
flowchart LR
    A["Agent / Console"] -->|"POST retain"| B["Accept<br/>hash + idempotency"]
    B --> C["Structured extraction<br/>facts / experiences / observations / entities / relations"]
    C --> D[("PostgreSQL + pgvector<br/>five-layer memory · links · ledger · audit")]
    A -->|"POST recall"| E["Six-way recall<br/>keyword · entity · temporal · vector · full-text · links"]
    D --> E
    E --> F["RRF fusion → rerank → trim"]
    F --> A
    D --> G["Weekly consolidation / reflection<br/>merge · refresh mental models · contradiction check"]
    G --> D
```

**Write (retain)**: the content hash is recorded in an audit row and the request is accepted immediately → the model extracts facts / experiences / entities / relations / times / causality → items land in the five memory layers → deduplicated on storage (a repeat submission returns `duplicate`; in-flight requests are also protected by idempotency).

**Recall**: all six paths retrieve independently → reciprocal-rank fusion (RRF, k=60) → optional LLM rerank → dedupe, preference observation, session diversity (at most 3 from one source), token-budget trimming → results with id / source / speaker / tags.

**Reflect**: a weekly scheduled incremental consolidation → refreshes mental models → writes reflections back. Merging is not deletion: merged items go to a retract archive (full pre-image, one-click restore) and are recorded in the belief ledger.

## Connect your agent

| MCP tool | Purpose |
|---|---|
| `memory_whoami` | Read-only probe: the current connection scope (single-bank / multi-bank) and authentication method |
| `memory_banks` | List the memory banks this credential can see |
| `memory_recall` | Semantic + multi-path recall; returns memories with id / source / speaker / tags |
| `memory_retain` | Write an experience (optionally with speaker / messages / tags / context). **Asynchronous**: returns accepted / `auditId` immediately; extraction runs in the background — poll the result with `memory_retain_status` |
| `memory_retain_status` | Poll the extraction and storage result of a write |
| `memory_skill_trial` | Report a skill-card trial result (success / failure) to update its reliability score |

**MCP endpoints** (Streamable HTTP; disable proxy buffering):

| Path | Purpose |
|---|---|
| `POST /mcp/<agentId>` | Single-bank endpoint: already bound to an agent, `bankId` can be omitted |
| `POST /mcp` | Multi-bank endpoint: pass `bankId` as a tool argument |

Generic configuration for any MCP client (Cursor, Claude Desktop, etc.):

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

**REST fallback**: `POST /openapi/memory/agents/<agentId>/retain`, `.../recall`, `.../retain-status`. See the API contract in [`docs/openapi.json`](./docs/openapi.json).

**Where credentials come from (self-hosted)**: both sources are accepted by `/openapi/*` and `/mcp*` —

- A `bdk_` credential issued on the console's Access page (stored in the DB, bound to one agent, **issue/revoke takes effect immediately**; the plaintext is shown once)
- Or `OPENAPI_API_KEYS` in `.env` (`{"<agentId>":"<key>"}`, parsed and cached at startup — restart after changing; good for IaC / scripted provisioning)

With neither source the two channels fail closed with **503** (the console is unaffected). With either source present, a bad key returns 401 and cross-agent access returns 401.

> **Security**: any public exposure needs TLS — the reverse proxy must disable buffering (MCP is streaming) and set forwarding headers instead of appending them; see [`deploy/docker/README.md`](./deploy/docker/README.md) "HTTPS / reverse proxy". Credentials are shown once and must be re-issued if lost; never commit `bdk_` or put it in front-end code.

**Client configs** (full matrix: [`docs/connect-clients.en.md`](./docs/connect-clients.en.md)):

| Client | How to configure |
|---|---|
| Claude Code | `claude mcp add --transport http beidou http://<host>:8080/mcp/<agentId> --header "Authorization: Bearer bdk_..."` |
| Cursor | `.cursor/mcp.json` → `mcpServers.beidou = { url, headers.Authorization }` |
| Codex CLI | `~/.codex/config.toml` → `[mcp_servers.beidou] url = ...; bearer_token_env_var = "BEIDOU_MCP_TOKEN"` |
| Claude Desktop | bridge with `npx -y mcp-remote <url> --header "Authorization: Bearer ..."` |
| Cherry Studio | MCP Servers → add HTTP type → URL + header |

## FAQ

- **Why not a hosted cloud service — why self-host?** Memory contains raw business conversations, account names and internal workflows — it belongs inside your own network. The whole stack needs only the app + PostgreSQL, with no outbound dependencies (except the LLM endpoint you configure); data, credentials and backups stay in your hands.
- **How many resources?** App container + PostgreSQL on the same machine: **≥ 4 GB RAM** (8 GB recommended), ≥ 20 GB disk. The prebuilt image starts right away; a source build pulls images and compiles the frontend in 5–15 minutes.
- **Can it use local models?** Yes — any OpenAI-compatible endpoint works: vLLM, Ollama, LM Studio or a commercial API. Set `LLM_BASE_URL` / `LLM_CHAT_MODEL` / `LLM_EMBED_MODEL` / `LLM_EMBED_DIMS` separately (**the dimension must match the model's actual output**). See [`docs/local-models.md`](./docs/local-models.md) (Chinese) for Ollama / vLLM examples.
- **Does it support Chinese?** Yes. On the write side it ships its own Chinese tokenizer and bigrams; on the retrieval side both BM25 and phrase matching work. Prompts and UI are Chinese-first.
- **`/api/health` is OK but the page returns 401?** Check that `COOKIE_SECURE` matches the access protocol (it must be `false` for plain HTTP deployments).
- **Startup reports an embedding dimension mismatch / want to switch embedding models?** On startup there is a three-way probe (column / `LLM_EMBED_DIMS` / model output); a mismatch **exits immediately** instead of running degraded. Changing the dimension = edit `.env`, then **recreate the data volume** (initdb runs only on an empty volume; **this deletes all data — back up first**):

  ```bash
  docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down -v
  docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build
  ```

  A database that already holds data cannot be recreated — migrate the column by hand as described in [`deploy/db/README.md`](./deploy/db/README.md) ("embedding 维度与 HNSW 上限"). `EMBED_PROBE_ON_STARTUP=false` skips the probe temporarily (not recommended).
- **How do I stop / upgrade / uninstall?** Stop with `docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down` (add `-v` to drop the data volume too — **deletes all data**). Upgrade: point `BEIDOU_IMAGE` at the target version tag (e.g. `ghcr.io/tiger079/beidou-memory:1.96.0`) → `pull app` → `up -d --no-build`; for production, pin `BEIDOU_IMAGE` to a specific version instead of `latest`. Change the port via `APP_PORT` in `.env`.
- **Upgrade / backup / restore, TLS, non-443 ports?** See [`deploy/docker/README.md`](./deploy/docker/README.md) and [`docs/selfhost-release.md`](./docs/selfhost-release.md).

## Recent updates

| Version | Date | Topic |
|---|---|---|
| v1.96.0 | 2026-12-26 | Always-on canvas, window ledger and verifiable evolution ledger (skill-card pre-registration → replay/ablation verdict → automatic rollback) |
| v1.95.0 | 2026-12-18 | Memory extraction/recall quality improvements; legacy platform residue removed with a new residue gate |
| v1.94.7 | 2026-12-16 | Let AI agents install and connect themselves (two machine-executable guides + copy-prompt entry) |
| v1.94.0 | 2026-12-15 | Structured speaker attribution: speaker / context / tags |
| v1.93.0 | 2026-12-15 | Credentials (`bdk_`), task center, danger zone, bank-level embedding config |
| v1.89–v1.91 | 2026-12-15 | Setup wizard: example-password blocking, automatic restart, automatic model detection |
| v1.85.0 | 2026-12-14 | Console redesign: new grouped navigation, constellation animation, back-to-console and breadcrumbs |

More in the console under “System → Version notes” (`/version-notes`).

## Documentation

- [Live intro site (GitHub Pages)](https://tiger079.github.io/beidou-memory/) · [Story edition](https://tiger079.github.io/beidou-memory/story/) · [Site source (site/ · site-story/)](./site/README.md)
- [Deployment guide (Docker)](./deploy/docker/README.md) · [Self-hosted release notes](./docs/selfhost-release.md) · [Changelog](./CHANGELOG.md)
- [Deploy with an AI agent (English)](./docs/en/install-with-agent.md) · [Connect with an AI agent (English)](./docs/en/connect-with-agent.md)
- [Deploy with an AI agent (Chinese)](./docs/install-with-agent.md) · [Connect with an AI agent (Chinese)](./docs/connect-with-agent.md)
- [Client connection matrix](./docs/connect-clients.en.md) · [English quickstart](./docs/en/quickstart.md)
- [Local models (Ollama / vLLM)](./docs/local-models.md) (Chinese)
- [Product overview](./docs/beidou-product-overview.md) · [Development handbook](./docs/dev-handbook.md)
- [Embedding >2000-d shadow column design](./docs/embedding-ann-shadow-design.md) (Chinese) · [Skill-card generation design](./docs/技能卡自动生成机制设计.md) (Chinese)
- [Brand guidelines](./docs/brand.md) · [Brand assets](./docs/brand/) · [OpenAPI contract](./docs/openapi.json) · [Security](./SECURITY.md)

## Contributing

Pull requests for fixes and improvements are welcome — see [`CONTRIBUTING.md`](./CONTRIBUTING.md) for details. CI ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs `npm run type:check`, `npm test`, `node scripts/selfhost/check-portability.mjs`, `node scripts/selfhost/check-legacy-residue.mjs`, `npm run build`. For security issues, do not open a public issue — see [`SECURITY.md`](./SECURITY.md).

## License

This project is released under **MITNC-1.0 (MIT + NO CLAUDE)**: permissive MIT-style terms for everyone except Anthropic, PBC and its affiliates. This is a **source-available** license, not an OSI-approved open-source license. Copyright (c) 2026 tiger079. See [LICENSE](./LICENSE) for the full text.

Third-party components keep their own licenses and are not affected by this change; see [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).
