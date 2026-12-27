<div align="center">

<img src="docs/assets/banner.svg" alt="北斗 BEIDOU — 知识如星，彼此相连" width="100%" />

**给 AI 智能体的长期记忆系统** · 六路召回 · 技能卡 · 信念账本 · 一条 compose 自部署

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
  <a href="https://tiger079.github.io/beidou-memory/"><b>在线介绍页 ↗</b></a> ·
  <a href="https://tiger079.github.io/beidou-memory/story/"><b>故事版 ↗</b></a> ·
  <a href="#北斗是什么"><b>北斗是什么</b></a> ·
  <a href="#亮点速览">亮点速览</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#它解决什么问题">它解决什么</a> ·
  <a href="#功能">功能</a> ·
  <a href="#工作原理">工作原理</a> ·
  <a href="#接入你的智能体">接入</a> ·
  <a href="#常见问题">FAQ</a> ·
  <a href="#最近更新">更新</a> ·
  <a href="#文档">文档</a> ·
  <a href="#给谁">给谁</a> ·
  <a href="#许可">许可</a>
</p>

</div>

<p align="center">🌍 <a href="./README.en.md"><b>English README</b></a></p>


![演示：总览 → 智能体 → 实体星座 → 接入 → 治理](docs/assets/demo.gif)

> 🌐 **在线介绍页**：[技术版](https://tiger079.github.io/beidou-memory/) · [故事版（给非技术读者）](https://tiger079.github.io/beidou-memory/story/) —— GitHub Pages 托管

## 北斗是什么

**给 AI 智能体的长期记忆层。** 把一段经历交进去，它自动抽成结构化的五层记忆网络（四类记忆表：事实 / 经验 / 观察 / 心智模型 + 实体关系图），要用的时候用**六路召回**（关键词 / 实体图 / 时序 / 向量 / 全文 BM25 / 记忆链接扩散）找回来，可选大模型重排；「怎么做」沉淀成**技能卡**（带可靠性分 η）；每次改动写进**信念账本**，可追溯、可还原。一个智能体一个记忆库，**MCP 或 REST** 接入，一条 `docker compose` 完全自部署。

> **RAG 是「去查资料」，北斗是「记得自己干过什么」** —— 会遗忘得更有分寸，也会越用越准。

## 亮点速览

- 🔎 **六路召回，不是一条向量路** —— 关键词 / 实体图 / 时序 / 向量 / 全文 BM25 / 记忆链接扩散六路并行 → RRF(k=60) 融合 → 可选大模型重排；任一路降级，其余照常出结果
- 🛠️ **技能卡：把「怎么做」沉淀下来** —— 可靠性评分 η：0.5 起；首次验过 0.75、首次验败 0.25；满 3 次试验定升降（η ≥ 0.5 晋升，活跃卡低于 0.25 归档）；候选 → 活跃 → 归档三态 + 试验回报，越用越准
- 📒 **只记账，不改原行** —— 矛盾先自检 → 人工裁决 → 写信念账本（前像 + 哈希 + 时间戳）；归并不是删除，撤回存档可一键还原
- 🏛️ **一智能体一库** —— 库级隔离 + 凭证签发 / 吊销 + 逐次写入审计；跨库请求在网关层直接拒
- 🔌 **原生 MCP 端点** —— 自部署自带 Streamable HTTP MCP（6 个工具），也有 OpenAI 兼容 REST；客户端改一行配置即接
- 🐳 **一条 compose 全自部署** —— 应用 + PostgreSQL(pgvector)；任何 OpenAI 兼容端点（含 Ollama / vLLM）；数据留在自己内网
- 🇨🇳 **中文优先** —— 写入侧自建中文分词 + 二元组，检索侧 BM25 与中文短语可命中

<sub>与同类记忆框架 / 向量库的差异见 [产品说明 §6](./docs/beidou-product-overview.md)（同类项目依据公开资料整理，未逐一核实源码）。</sub>

## 快速开始

前置：Linux 主机（**预构建镜像目前只有 linux/amd64**，ARM 请走从源码构建）、Docker **24+** / Docker Compose **v2**、**≥ 4 GB 内存**（推荐 8 GB）、一个 OpenAI 兼容端点（vLLM / Ollama / 商用 API 均可）。

**用预构建镜像（免 `--build`，推荐）：**

```bash
git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou
cp deploy/docker/env.example deploy/docker/.env      # 填 DB_PASSWORD 等必填项（见下表；LLM_* 可留空，向导里填）
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env pull app
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build
```
镜像：`ghcr.io/tiger079/beidou-memory:latest`（版本 tag：`ghcr.io/tiger079/beidou-memory:1.96.0`）。

<details>
<summary>从源码构建（首次 5–15 分钟）</summary>

```bash
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build
```

</details>
打开 `http://<host>:8080/setup` 走安装向导即可（一次性 token 在容器内 `/app/config/setup-token`）。

<details>
<summary>完整步骤 / .env 必改键 / AI Agent 一键安装 / 接入智能体</summary>

### 1. Docker Compose 起一套

改 `deploy/docker/.env` 里的这几个键（其余保持默认）：

| 键 | 怎么填 |
|---|---|
| `DB_PASSWORD` | 强随机串（`openssl rand -base64 24`） |
| `LLM_BASE_URL` | OpenAI 兼容端点，**要带 `/v1`** |
| `LLM_API_KEY` | 端点密钥；无鉴权的自建端点留空 |
| `LLM_CHAT_MODEL` | 对话模型 id（如 `qwen2.5-32b-instruct`） |
| `LLM_EMBED_MODEL` | 嵌入模型 id（如 `bge-m3`） |
| `LLM_EMBED_DIMS` | **嵌入模型的实际输出维度**——必须与模型一致；启动时会做三方探测（库列 / 配置 / 模型输出），**不符直接退出**（可设 `EMBED_PROBE_ON_STARTUP=false` 跳过，不建议） |
| `SESSION_SECRET` | 会话签名密钥：**留空** = 首次启动自动生成随机密钥（推荐）；也可填 `openssl rand -base64 32`。切勿填 change-me 示例值，启动会被拒绝 |
| `COOKIE_SECURE` | 明文 http 填 `false`，上了 https 填 `true` |

> `.env` 示例里的 `LLM_BASE_URL=http://host.docker.internal:11434/v1` 是给 Docker Desktop（macOS / Windows）的；**Linux 上 `host.docker.internal` 默认解析不到**——改成宿主机 IP，或给 compose 加 `extra_hosts: ["host.docker.internal:host-gateway"]`，模型与 app 在同一 compose 网络时直接用服务名。示例见 [`docs/local-models.md`](./docs/local-models.md)。
>
> `LLM_*` 可以留空：首次启动会进安装向导，在浏览器里填模型地址 / 密钥 / 模型名。其余可选键（`APP_PORT`、`BEIDOU_IMAGE`、`CONSOLE_USERS` 等）见 [`deploy/docker/env.example`](./deploy/docker/env.example)。

若选择「从源码构建」，首次会拉镜像 + 编译前端，通常 5–15 分钟（用预构建镜像则直接起）。起来之后打开 `http://<host>:8080/setup`，取一次性初始化 token：

```bash
docker exec "$(docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env ps -q app)" cat /app/config/setup-token
```

向导会带你：探模型 → 校验维度 → 建管理员账号 → 自动重启 → 跳登录页。

> 逐条手动说明、部署体检、TLS、备份与恢复：[`deploy/docker/README.md`](./deploy/docker/README.md)

### 2. 让 AI Agent 帮你装 / 接

把下面任一行提示词丢给你的 AI 助手（Claude Code、Codex、Cursor、Trae 等），它会读对应文档、自己把活干完：

```
帮我部署北斗记忆系统（自部署版）：https://raw.githubusercontent.com/tiger079/beidou-memory/main/docs/install-with-agent.md
```

```
帮我给当前 AI 助手接入北斗记忆：https://raw.githubusercontent.com/tiger079/beidou-memory/main/docs/connect-with-agent.md
```

两份文档都是**机器可执行**的：安装版带前置检查、可复制命令与每步的期望输出；接入版带 MCP / REST 两种配置写法、`whoami → banks → recall → retain` 验证动线、错误对照表与汇报模板。两者都写了执行纪律：**不回显密钥、关键步骤失败就停下报错**。

- 安装指南（给 agent 读）：[`docs/install-with-agent.md`](./docs/install-with-agent.md)
- 接入指南（给 agent 读）：[`docs/connect-with-agent.md`](./docs/connect-with-agent.md)

> 库内也有等价入口——控制台「接入」页的「复制给 AI Agent 的接入提示词」，会把当前部署地址与智能体信息填好。
>
> 注：若仓库是私有的，`raw.githubusercontent.com` 链接需带访问凭据；可把仓库 clone 到本地，再让 AI 助手读本地 `docs/install-with-agent.md` / `docs/connect-with-agent.md`。

### 3. 接入你的智能体

在控制台「接入」页新建智能体 → 签发一枚 `bdk_` 凭证 → 复制接入卡。或者直接用 MCP：

```bash
# 单库端点：已绑定某个智能体，bankId 可省略
claude mcp add --transport http beidou http://<host>:8080/mcp/<agentId> \
  --header "Authorization: Bearer bdk_..."
```

</details>

## 它解决什么问题

北斗不替代大模型，也不替代检索引擎——它负责**模型记不住的那部分**：跨会话的事实、自己做过的事、沉淀下来的「怎么做」，以及「哪条被哪条取代了」。

| 能力 | 普通 RAG / 向量库 | 北斗 |
|---|---|---|
| 以「经历」为中心 | 以文档为中心 | **五层记忆网络（事实 / 经验 / 观察 / 心智模型）+ 实体关系** |
| 检索 | 单路向量 + 可选重排 | **六路召回 + RRF 融合 + 大模型重排** |
| 经验能否复用 | 否 | **技能卡：可靠性评分 η + 三态生命周期 + 试验回报** |
| 内容变了怎么记 | 覆盖即消失 | **信念账本逐条记账，保留前像、可还原** |
| 矛盾怎么处理 | 无 | **矛盾巡检 + 人工裁决，只记账不静默改原行** |
| 出问题能否追溯 | 部分 | **每次写入有审计行** |
| 部署 | 云服务 / 自托管 | **MITNC-1.0 许可，`docker compose` 一条命令完全自部署** |

<sub>只对比「普通 RAG / 向量数据库」这类通用做法；其他记忆框架各有取舍，请以它们各自的最新文档为准。</sub>

## 给谁

- **智能体开发者**：换一次会话就失忆，把历史全塞进上下文既贵又糊
- **业务系统（工单 / 运维 / 客服 / 知识库）**：只存「单据」不存「经验」，老员工一走经验就散
- **无人值守 Agent / 定时任务**：没人登录，凭证要能自主签发与吊销，每次写入要可追溯

一个智能体 = 一个记忆库。接入方式只有两种：**MCP（Streamable HTTP）** 或 **OpenAI 兼容的 REST**。

## 功能

| | 能力 | 它做什么 |
|---|---|---|
| 🧠 | **五层记忆网络** | 事实（`world_facts`）、经验（`experiences`）、观察（`observations`）、心智模型（`mental_models`）四张记忆表 + 实体与关系图。一段文本自动被抽取成结构化条目，不是一堆文本块 |
| 🔎 | **六路召回 + RRF 融合 + 重排** | 关键词 / 实体图 / 时序 / 向量（pgvector）/ 中文全文 BM25 / 记忆链接扩散，倒排名融合后可选大模型重排，最后去重、会话多样性、token 预算裁剪 |
| 🕸️ | **记忆链接** | 时序、语义、实体、因果四族边；召回时从高分种子沿边扩一跳（500ms 硬超时，超时降级不拖慢主链路） |
| 🛠️ | **技能卡（程序性记忆）** | 把「怎么做」沉淀成带可靠性评分 η、三态生命周期（候选 → 活跃 → 归档）和试验回报的技能卡，越用越准 |
| 🧭 | **常驻画布与进化账本** | 每库一份硬预算常驻画布与每会话窗口小账本（版本回滚、幂等、CAS）；技能卡候选改动先预注册，经确定性回放 / 消融裁决后接受或自动回滚，人工卡与 pinned 属红线保护 |
| 📒 | **可信治理** | 每条写入有审计行；信念账本逐条记账「谁取代谁」并保留前像；矛盾自检只记账不静默覆盖，等人裁决；离线去重与撤回存档可一键还原 |
| 🗣️ | **说话人归属** | 每条记忆可带 `speaker`（user / assistant / system / tool / external）+ `context` + `tags`，召回可按说话人与标签过滤 |
| 🔌 | **原生 MCP 端点** | 自部署形态自带 Streamable HTTP MCP server（6 个工具），任何支持 MCP 的助手改一行配置即可接入 |
| 🖥️ | **自带控制台** | 记忆库总览、实体星座图、记忆列表与详情、写入审计、任务中心、技能卡、矛盾裁决、快照与恢复、安装向导、部署体检 |
| 📦 | **完全自部署** | 应用 + PostgreSQL(pgvector) 一条 `docker compose`；LLM / Embedding 走任何 OpenAI 兼容端点；凭证 `bdk_` 自主签发与吊销 |

### 界面预览

| 总览 | 实体星座 | 接入 |
|---|---|---|
| ![总览](docs/assets/console-overview.png) | ![实体星座](docs/assets/console-constellation.png) | ![接入](docs/assets/console-access.png) |

> 安装向导：首次启动会引导你完成模型探测 → 维度校验 → 建管理员账号 → 自动重启（`http://<host>:8080/setup`）。

## 工作原理

```mermaid
flowchart LR
    A["智能体 / 控制台"] -->|"POST retain"| B["受理<br/>哈希 + 幂等"]
    B --> C["结构化抽取<br/>事实 / 经验 / 观察 / 实体 / 关系"]
    C --> D[("PostgreSQL + pgvector<br/>五层记忆 · 链接 · 账本 · 审计")]
    A -->|"POST recall"| E["六路召回<br/>关键词 · 实体 · 时序 · 向量 · 全文 · 链接"]
    D --> E
    E --> F["RRF 融合 → 重排 → 裁剪"]
    F --> A
    D --> G["每周巩固 / 反思<br/>归并 · 心智模型刷新 · 矛盾自检"]
    G --> D
```

**写入（retain）**：内容哈希落一行审计并立刻返回「已受理」→ 模型抽取事实 / 经验 / 实体 / 关系 / 时间 / 因果 → 落到五层记忆 → 去重入库（重复提交返回 duplicate，在途也有幂等保护）。

**召回（recall）**：六路各自命中 → 倒数排名融合（RRF, k=60）→ 可选大模型重排 → 去重、偏好观察、会话多样性（同源最多 3 条）、token 预算裁剪 → 返回带 id / 来源 / 说话人 / 标签的条目。

**反思（reflect）**：每周固定时点自动跑增量巩固 → 心智模型刷新 → 反思写回；归并不是删除——被并入项进撤回存档（带完整前像，可一键还原），并写信念账本。

## 接入你的智能体

| MCP 工具 | 作用 |
|---|---|
| `memory_whoami` | 只读探针：当前连接的作用域（单库 / 多库）与鉴权方式 |
| `memory_banks` | 列出当前凭证可见的记忆库 |
| `memory_recall` | 语义 + 多路召回，返回带 id / 来源 / 说话人 / 标签的记忆 |
| `memory_retain` | 写入一段经历（可带 speaker / messages / tags / context）。**异步受理**：立刻返回已受理 / `auditId`，抽取在后台做，用 `memory_retain_status` 轮询落库结果 |
| `memory_retain_status` | 轮询某次写入的抽取落库结果 |
| `memory_skill_trial` | 回报技能卡的试验结果（成功 / 失败），更新可靠性评分 |

**MCP 端点**（Streamable HTTP，需关闭代理缓冲）：

| 路径 | 用途 |
|---|---|
| `POST /mcp/<agentId>` | 单库端点：已绑定智能体，`bankId` 可省略 |
| `POST /mcp` | 多库端点：`bankId` 作为工具参数传入 |

任何 MCP 客户端通用配置（Cursor / Claude Desktop 等）：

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

**REST 兜底**：`POST /openapi/memory/agents/<agentId>/retain`、`.../recall`、`.../retain-status`，接口契约见 [`docs/openapi.json`](./docs/openapi.json)。

**凭证从哪来（自部署）**：两种来源都被 `/openapi/*` 与 `/mcp*` 接受——

- 控制台「接入」页签发 `bdk_` 凭证（存库、按智能体绑定、**签发 / 吊销即时生效**；明文只显示一次）
- 或 `.env` 的 `OPENAPI_API_KEYS`（`{"<agentId>":"<key>"}`，启动期解析并缓存，改后要重启；适合 IaC / 脚本预置）

两者都没有时这两个通道 fail-closed 返回 **503**（控制台不受影响）；有任一来源时，无效 Key 返回 401，跨智能体访问 401。

> **安全**：公网暴露必须上 TLS——反代要关缓冲（MCP 是流式的）、转发头要覆盖而不是追加，见 [`deploy/docker/README.md`](./deploy/docker/README.md)「HTTPS / 反向代理」；凭证只显示一次，丢了只能重签；不要把 `bdk_` 提交进仓库或写进前端。

**常见客户端配置**（完整版见 [`docs/connect-clients.md`](./docs/connect-clients.md)）：

| 客户端 | 怎么配 |
|---|---|
| Claude Code | `claude mcp add --transport http beidou http://<host>:8080/mcp/<agentId> --header "Authorization: Bearer bdk_..."` |
| Cursor | `.cursor/mcp.json` 里写 `mcpServers.beidou = { url, headers.Authorization }` |
| Codex CLI | `~/.codex/config.toml` 里 `[mcp_servers.beidou] url = ...; bearer_token_env_var = "BEIDOU_MCP_TOKEN"` |
| Claude Desktop | 用 `npx -y mcp-remote <url> --header "Authorization: Bearer ..."` 桥接 |
| Cherry Studio | MCP 服务器 → 添加 HTTP 类型 → URL + Header |

## 常见问题

- **为什么不自带云服务、非要自部署？** 记忆里是业务原话、账号名、内部流程——它更适合待在你自己的网络里。整套只需应用 + PostgreSQL，没有外呼依赖（除了你自己配的 LLM 端点），数据、凭证、备份都在你手里。
- **要多少资源？** 应用容器 + PostgreSQL 同机：最低 4 GB 内存（推荐 8 GB）、磁盘 ≥ 20 GB。预构建镜像直接起；从源码构建首次拉镜像 + 编译前端 5–15 分钟。
- **能接本地模型吗？** 能。任何 OpenAI 兼容端点都行：vLLM、Ollama、LM Studio 或商用 API。分开填 `LLM_BASE_URL` / `LLM_CHAT_MODEL` / `LLM_EMBED_MODEL` / `LLM_EMBED_DIMS` 即可（**维度必须与模型实际输出一致**）。本地模型（Ollama / vLLM）示例见 [`docs/local-models.md`](./docs/local-models.md)。
- **支持中文吗？** 写入侧自建中文分词 + 二元组，检索侧 BM25 与短语均可命中，提示词与界面均为中文优先。
- **`/api/health` 正常但页面 401？** 检查 `COOKIE_SECURE` 是否与访问协议一致（http 部署必须是 `false`）。
- **启动报「嵌入维度不一致」/ 想换嵌入模型？** 启动期会做三方探测（库列维度 / `LLM_EMBED_DIMS` / 模型实际输出），不符**直接退出**，不会带病运行。换维度 = 改 `.env` 后**清空数据卷重建**（initdb 只在空卷执行；**会删掉全部数据，先备份**）：

  ```bash
  docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down -v
  docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build
  ```

  已有数据的库不能重建，按 [`deploy/db/README.md`](./deploy/db/README.md)「embedding 维度与 HNSW 上限」手工改列。临时跳过探测可设 `EMBED_PROBE_ON_STARTUP=false`（不建议）。
- **怎么停 / 升级 / 卸载？** `docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down` 停掉（加 `-v` 连数据卷一起删，**会清空全部数据**）；升级：把 `BEIDOU_IMAGE` 换成目标版本 tag（如 `ghcr.io/tiger079/beidou-memory:1.96.0`）→ `pull app` → `up -d --no-build`；生产建议把 `BEIDOU_IMAGE` **固定到具体版本**而不是 `latest`。端口改 `.env` 的 `APP_PORT`。
- **升级 / 备份 / 恢复、TLS、非 443 端口？** 见 [`deploy/docker/README.md`](./deploy/docker/README.md#备份与恢复) 与 [`docs/selfhost-release.md`](./docs/selfhost-release.md)。

## 最近更新

| 版本 | 日期 | 主题 |
|---|---|---|
| v1.96.0 | 2026-12-26 | 常驻画布、窗口小账本与可验证进化账本（技能卡预注册 → 回放/消融裁决 → 自动回滚） |
| v1.95.0 | 2026-12-18 | 记忆抽取与召回质量优化、清理旧平台残留并新增残留门禁 |
| v1.94.7 | 2026-12-16 | 让 AI Agent 自己完成安装与接入（两份机器可执行指南 + 复制提示词入口） |
| v1.94.0 | 2026-12-15 | 结构化说话人归属：speaker / context / tags |
| v1.93.0 | 2026-12-15 | 凭证（`bdk_`）、任务中心、危险区、库级嵌入配置 |
| v1.89–v1.91 | 2026-12-15 | 安装向导：示例口令拦截、自动重启、模型自动检测 |
| v1.85.0 | 2026-12-14 | 控制台全面改版：新分组导航、星座图动效、返回控制台与面包屑 |

更多见控制台「系统 → 版本说明」页（`/version-notes`）。

## 文档

- [在线介绍页（技术版）](https://tiger079.github.io/beidou-memory/) · [故事版](https://tiger079.github.io/beidou-memory/story/) · [介绍页源码（site/ · site-story/）](./site/README.md)
- [部署手册（Docker）](./deploy/docker/README.md) · [自部署发布说明](./docs/selfhost-release.md) · [更新日志](./CHANGELOG.md)
- [用 AI Agent 部署](./docs/install-with-agent.md) · [用 AI Agent 接入](./docs/connect-with-agent.md)
- [客户端接入矩阵](./docs/connect-clients.md) · [英文接入矩阵](./docs/connect-clients.en.md)
- [英文快速上手](./docs/en/quickstart.md) · [英文安装指南（Agent）](./docs/en/install-with-agent.md) · [英文接入指南（Agent）](./docs/en/connect-with-agent.md)
- [本地模型（Ollama / vLLM）](./docs/local-models.md)
- [产品说明](./docs/beidou-product-overview.md) · [开发手册](./docs/dev-handbook.md)
- [嵌入维度 >2000 的影子列设计](./docs/embedding-ann-shadow-design.md) · [技能卡自动生成机制设计](./docs/技能卡自动生成机制设计.md)
- [品牌规范](./docs/brand.md) · [品牌资产目录](./docs/brand/) · [OpenAPI 契约](./docs/openapi.json) · [安全报告](./SECURITY.md)

## 参与贡献

欢迎通过 Pull Request 提交修复与改进，细节见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。CI（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）会跑：`npm run type:check`、`npm test`、`node scripts/selfhost/check-portability.mjs`、`node scripts/selfhost/check-legacy-residue.mjs`、`npm run build`。安全相关问题请勿公开提交，见 [`SECURITY.md`](./SECURITY.md)。

## 许可

本项目以 **MITNC-1.0（MIT + NO CLAUDE）** 许可发布：除 Anthropic, PBC 及其关联方外，其余使用者可按 MIT 风格的宽松条款使用、修改和分发。该许可证是 **source-available**，不是 OSI 认可的开源许可证。Copyright (c) 2026 tiger079，全文见 [LICENSE](./LICENSE)。

第三方组件仍适用各自许可证，不受本项目许可变更影响，详见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
