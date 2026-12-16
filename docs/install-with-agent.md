# 用 AI Agent 部署北斗（自部署版）

> **给 AI Agent 的指令文档。** 你（Agent）的任务：在一台 Linux 机器上用 Docker 把北斗记忆系统装起来并跑通初始化，最后给用户一个可登录的地址和一句结论。
>
> **给用户的一句话**：把本文件链接发给你的 AI 助手（Claude Code、Codex、Cursor、Trae 等），它会自己完成安装。
>
> 本文件里的命令都可以直接复制执行；每步都给了校验方式和「失败就停下」的判据。

---

## 0. 适用条件（先确认，不满足就别开始）

| 项 | 要求 | 检查方式 |
|---|---|---|
| 操作系统 | Linux（x86_64 或 arm64） | `uname -sm` |
| Docker | Engine ≥ 20.10 | `docker --version` |
| Compose | **v2**（`docker compose`，不是 `docker-compose`） | `docker compose version` |
| 资源 | 建议 4 核 / 8 GB 内存以上；`/var/lib/docker` 所在盘 ≥ 20 GB 空闲 | `nproc`、`free -g`、`df -h /var/lib/docker` |
| 端口 | 默认 `8080` 未被占用 | `ss -ltn '( sport = :8080 )'` |
| 外网 | 能访问 OpenAI 兼容的 chat + embeddings 端点（自建 vLLM/Ollama 或商用 API） | 见步骤 3 的探测命令 |
| 权限 | 当前用户能跑 `docker`（免 sudo 或已加 docker 组） | `docker ps` 不报权限错 |

**下面这些情况先停下来问用户，不要自己硬上**：机器上没有 Docker、端口 8080 被占用且用户没说换端口、只有 2 GB 内存、无法访问任何 LLM 端点。

---

## 1. 获取代码

> ⚠️ **若仓库是私有的**：下面的 `curl raw/releases` 与 `git clone https://github.com/...` 都需要 GitHub 访问凭据（例如先 `gh auth login` 后用 `gh repo clone <owner>/<repo>`，或 `git clone https://x-access-token:<token>@github.com/<owner>/<repo>.git`），未带凭据会 404 / 要求登录。没有凭据时停下来问用户要，不要反复重试。

**方式 A：下载发布包（推荐）**

```bash
cd ~ && mkdir -p beidou && cd beidou
curl -fLO https://github.com/tiger079/beidou-memory/releases/latest/download/beidou-<version>.tar.gz
tar -xzf beidou-<version>.tar.gz
ls
```

期望：解压出**一个目录**（`package/` 或 `beidou-<version>/`，以 `ls` 实际为准）。进入它，应能看到：

```bash
cd package        # 换成上一步 ls 出来的目录名
ls deploy server client package.json
```

**方式 B：克隆仓库**

```bash
git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou
git checkout <version>
ls deploy server client package.json
```

> 仓库固定为 `tiger079/beidou-memory`；`<version>` 由用户提供，用户没给就问，**不要猜**。本仓库发布包命名形如 `beidou-v1.94.6.tar.gz`，当前版本号见仓库根 `shared/version.ts` 的 `APP_VERSION`。

判定：当前目录同时存在 `deploy/`、`server/`、`client/`、`package.json`。缺任何一个 → 停下，说明解压层级不对，请用户确认包内容。

---

## 2. 配置 `.env`

```bash
cp deploy/docker/env.example deploy/docker/.env
```

必须改这几个键（其余保持默认即可）：

| 键 | 怎么填 | 备注 |
|---|---|---|
| `DB_PASSWORD` | 强随机串：`openssl rand -base64 24` | 数据库密码，只在 compose 内网用 |
| `APP_PORT` | 宿主端口，默认 `8080` | 改了就用新端口访问，下面示例里的 `8080` 要替换 |
| `LLM_BASE_URL` | OpenAI 兼容端点，**要带 `/v1`** | 例：`http://host.docker.internal:11434/v1`、`https://ai.example.com/v1` |
| `LLM_API_KEY` | 端点密钥；无鉴权的自建 vLLM/Ollama **留空** | 留空 = 不带 `Authorization` 头 |
| `LLM_CHAT_MODEL` | 对话模型 id | 例：`qwen2.5-32b-instruct` |
| `LLM_EMBED_MODEL` | 嵌入模型 id | 例：`bge-m3` |
| `LLM_EMBED_DIMS` | **嵌入模型的实际输出维度** | `bge-m3`=1024、`bge-large-zh`=1024、`text-embedding-3-large`=3072。**必须与模型一致**，不符会让语义召回静默失效；>2000 维时数据库自动跳过 HNSW 索引（只做顺序扫描，能用但慢） |
| `COOKIE_SECURE` | 明文 http 部署填 `false`；上了 https 填 `true` | 填错 = 登录接口 200 但随后全 401 |
| `CONSOLE_USERS` | **先留空**，用安装向导第 4 步设置账号 | 留空 = 免登录 `local-admin`，仅限隔离内网 |

改完先自查：

```bash
grep -E '^(DB_PASSWORD|APP_PORT|LLM_BASE_URL|LLM_CHAT_MODEL|LLM_EMBED_MODEL|LLM_EMBED_DIMS)=' deploy/docker/.env
```

**维度一致性检查（不许跳过）**：把 `LLM_EMBED_DIMS` 与端点实际输出维度对上。端点能列模型时先探一次：

```bash
set -a; . deploy/docker/.env; set +a
curl -fsS -m 20 "$LLM_BASE_URL/models" -H "Authorization: Bearer $LLM_API_KEY" | head -c 400
```

拿到模型列表后，**嵌入维度以模型卡或实测为准**；拿不到实测就不要往下走，先问用户或让用户确认维度。

---

## 3. 起栈

```bash
docker compose -f deploy/docker/docker-compose.yml up -d --build
```

首次构建会拉镜像 + 编译前端，**通常 5–15 分钟**（网慢更久），不要中途 Ctrl-C。

校验（三项都过再继续）：

```bash
docker compose -f deploy/docker/docker-compose.yml ps          # db、app 都是 Up；db 显示 (healthy)
docker compose -f deploy/docker/docker-compose.yml logs --tail=40 app
curl -fsS -m 10 http://127.0.0.1:${APP_PORT:-8080}/api/health
```

期望：`/api/health` 返回 200 JSON；`app` 日志里没有 `ExceptionHandler`、没有 `embedding dims mismatch`、没有 `Exited`。

失败就看这一条：`docker compose -f deploy/docker/docker-compose.yml logs --tail=120 app`，把**最后 20 行**原文报给用户，不要自己改代码或删卷。

---

## 4. 取一次性初始化 token

```bash
docker exec "$(docker compose -f deploy/docker/docker-compose.yml ps -q app)" cat /app/config/setup-token
```

期望：输出一串随机字符（形如 `Xk3…`）。

- 文件不存在 / 权限不足：说明容器内的用户写、宿主不能直接 `cat` 是**正常设计**，一律走上面的 `docker exec`，不要 `chmod`。
- 已经初始化过（步骤 5 成功过）：token 会被销毁，取不到是正常的——直接跳到步骤 7。

**这个 token 等同于安装权限，只在本会话内使用：不要写进文件、不要提交 git、不要回显给用户整串**（需要提及时只说「已取到」）。

---

## 5. 完成初始化

有两条路，**优先走 A**（用户能看到每一步在做什么）；用户明确要自动化、或这台机器没有浏览器可交互时走 B。

### A. 浏览器向导（推荐）

让用户在他自己的浏览器打开：

```
http://<这台机器的地址>:<APP_PORT>/setup?t=<token>
```

只要用户说「打不开」，先确认是从**他自己的电脑**访问、端口已放通；不要用 127.0.0.1 让远端用户点。

### B. 接口调用（Agent 自己跑完）

三步：探测 → 校验 → 落盘。**全程带 header `X-Setup-Token: <token>`**，`Content-Type: application/json`。

```bash
BASE=http://127.0.0.1:${APP_PORT:-8080}
TOKEN=<上一步取到的 token>

# 5.1 探测（确认端点和模型可用，并拿嵌入维度）
curl -fsS -X POST "$BASE/api/setup/wizard/probe-model" \
  -H "Content-Type: application/json" -H "X-Setup-Token: $TOKEN" \
  -d '{
    "baseUrl": "https://ai.example.com/v1",
    "apiKey": "<LLM_API_KEY>",
    "chatModel": "qwen2.5-32b-instruct",
    "embedModel": "bge-m3"
  }'
```

期望：`chat.ok=true`、`embed.ok=true`、`embed.dims=<维度>`。`embed.dims` 必须等于 `.env` 的 `LLM_EMBED_DIMS`：

- 相等 → 继续 5.2；
- 不相等 → **停下**，把 `.env` 的 `LLM_EMBED_DIMS` 改成 `embed.dims`，删掉数据卷重建（`docker compose -f deploy/docker/docker-compose.yml down -v`，**仅限此时库里还没有任何数据**），回到步骤 3。
- `probe-model` 报 `timeout` 且用户端点是内网自建服务：先让用户确认机器能直连该地址（`curl -m 20 <baseUrl>/models`），不要改超时参数硬顶。

```bash
# 5.2 校验（不写盘）：维度、必填、示例口令都会在这里被拦
curl -fsS -X POST "$BASE/api/setup/wizard/validate" \
  -H "Content-Type: application/json" -H "X-Setup-Token: $TOKEN" \
  -d '{
    "baseUrl": "https://ai.example.com/v1",
    "apiKey": "<LLM_API_KEY>",
    "chatModel": "qwen2.5-32b-instruct",
    "embedModel": "bge-m3",
    "modelDims": 1024,
    "consoleUsers": "[{\"name\":\"admin\",\"password\":\"<强口令>\"}]"
  }'
```

期望：`ok=true`、`issues=[]`。非空 `issues` → 逐条按 `message` 修，**不要忽略 warning**（`sample_password` 这类告警会变成重启后起不来）。

`consoleUsers` 说明：**字符串**（JSON 序列化后的数组），元素支持 `name` + `password`（明文）或 `passwordHash`（bcrypt / `scrypt$salt$digest`）。口令用 `openssl rand -base64 18` 生成，交给用户保存。示例值 `change-me`、`password` 这类会被**直接拒绝**。

```bash
# 5.3 落盘（写 runtime.env → 回读校验 → 销毁 token）
curl -fsS -X POST "$BASE/api/setup/wizard/apply" \
  -H "Content-Type: application/json" -H "X-Setup-Token: $TOKEN" \
  -d '{
    "baseUrl": "https://ai.example.com/v1",
    "apiKey": "<LLM_API_KEY>",
    "chatModel": "qwen2.5-32b-instruct",
    "embedModel": "bge-m3",
    "modelDims": 1024,
    "consoleUsers": "[{\"name\":\"admin\",\"password\":\"<强口令>\"}]"
  }'
```

期望：`restartRequired=true`、`savedKeys` 含 `LLM_BASE_URL` / `LLM_CHAT_MODEL` / `LLM_EMBED_MODEL` / `CONSOLE_USERS` 等键名（**只有键名，不回显值**）。

`autoRestart=true` 时服务端会在 1.5 秒后退出、由容器策略自动拉起——**这是正常的**，等 20–40 秒再校验。返回 `autoRestart=false` 时按 `restartHint`（默认 `docker compose -f deploy/docker/docker-compose.yml restart app`）手动重启。

---

## 6. 等重启生效

```bash
sleep 20
curl -fsS -m 10 http://127.0.0.1:${APP_PORT:-8080}/api/setup/status | head -c 400
```

期望：`state` 为 `initialized`，且 `loadedRev` 与 `configRev` 一致（不一致 = 新进程还没起来，再等 10 秒重试，最多 60 秒）。

60 秒仍不一致：看 `docker compose … logs --tail=60 app`，把报错原文交给用户。

---

## 7. 验收（三项都要过）

```bash
BASE=http://127.0.0.1:${APP_PORT:-8080}

# 7.1 部署体检：summary 里不能有 fail
curl -fsS -m 120 "$BASE/api/setup/health" | head -c 1200

# 7.2 登录接口可用（未登录时应返回 loggedIn:false 而不是 500）
curl -s -m 10 "$BASE/api/auth/me"

# 7.3 首页能出 HTML（不是 404/502）
curl -fsS -m 10 "$BASE/" | head -c 120
```

- `7.1`：关注 `summary.fail`（应为 0）。有 `warn` 可以交付，但要在结论里点名（常见：`tls-cookie` 明文 http 未开 Secure 属预期、`ann-plan` 库太小不适用）。
- 有 `fail` → 按体检返回的组名对照：`db-migrations`（重启自动应用迁移）、`model-connect`（端点/密钥/模型名）、`embedding-contract`（维度）、`mcp-endpoint`（MCP 未开时是 `skip`，不算失败）。

最后告诉用户：

1. 访问地址：`http://<机器地址>:<APP_PORT>/`（**用 `admin` + 第 5 步设置的口令登录**）
2. 部署体检页：`/deploy`；安装向导入口已在初始化后自动关闭
3. MCP 端点（给智能体接入用）：`http://<机器地址>:<APP_PORT>/mcp`（多库）/ `/mcp/<agentId>`（单库），鉴权头 `Authorization: Bearer <key>`，key 在控制台「接入 → 接入凭证」签发
4. 下一步可选：接入 AI 助手 → 见 [`connect-with-agent.md`](./connect-with-agent.md)

---

## 常见失败与处置

| 现象 | 原因 | 动作 |
|---|---|---|
| `up` 后 `app` 反复重启 | 模型/维度不符、`.env` 值非法 | `logs --tail=120 app` 拿原文；`embedding dims mismatch` → 改 `LLM_EMBED_DIMS` 并重建空卷；其它按报错修 `.env` |
| `/api/setup/status` 一直 `uninitialized` | 初始化没落盘 / 重启未生效 | 重做步骤 5.3，再等 60 秒；仍不行看 app 日志 |
| 体检 `model-connect` fail | 端点地址缺 `/v1`、密钥错、模型名错、网络不通 | 在**容器内**探一次：`docker exec <app> node -e "fetch(process.env.LLM_BASE_URL+'/models').then(r=>r.text()).then(t=>console.log(t.slice(0,200)))"` |
| 体检 `embedding-contract` fail | `LLM_EMBED_DIMS` ≠ 模型实际维度 | 按 5.1 的 `embed.dims` 对齐；已有数据时**不能**直接改维度，需迁移（见 `deploy/docker/README.md`） |
| 登录 200 但随后全 401 | `COOKIE_SECURE` 与实际协议不符 | http 部署改 `false`、https 改 `true`，重启 app |
| 向导返回 `unlock_required` / `invalid_token` | token 取错、或用的是旧容器的 token | 重新从**当前运行中**的容器取 token（步骤 4） |
| 向导返回 `already_initialized` | 已经初始化过 | 别重复 apply，直接走验收（步骤 7） |
| 端口冲突 | 8080 被占 | 改 `.env` 的 `APP_PORT` 后重新 `up -d` |

---

## Agent 执行纪律（重要）

1. **不要回显密钥**：`LLM_API_KEY`、`CONSOLE_USERS` 里的口令、一次性 setup token、`bdk_` 开头的接入凭证，一律不在终端输出、不写进文件、不贴进聊天或工单。需要说明时只说「已配置」。
2. **每步失败就停**：把该步的**校验命令输出原文**（截断到 20 行）报给用户，给出你判断的原因，不要连续试 3 种以下不同的猜测。
3. **不许跳过维度一致性检查**：`LLM_EMBED_DIMS` 与模型不符时语义召回会静默失效（写入正常、检索永远空），这是本项目最常见的「装好了但不好用」。
4. **不许 `docker compose down -v`**，除非「库里还没有任何数据」且属于维度纠正（步骤 5.1）——它会删掉全部记忆。
5. **不许改源码或 compose 文件**来绕过报错；要改配置只改 `deploy/docker/.env`。
6. **不要自动把服务暴露到公网**；需要 https 时按 `deploy/docker/README.md`「HTTPS / 反向代理」加叠加文件，且 `COOKIE_SECURE=true`。
7. **完成标准**：步骤 7 三项都过，并且你把「访问地址 + 登录账号名 + 体检 fail 数 + 下一步建议」四样给到用户。**不要再把本文档的排障表整段复制给用户**——只说结论和未通过项。
