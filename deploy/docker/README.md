# 自部署（Docker）

同一份源码产出两个版本：**托管版**（`main.ts` + `app.module.ts`，走平台）与
**本地版**（`main.local.ts` + `app.local.module.ts`，零平台运行时依赖）。
两者共享全部业务代码、数据库 schema 与 shared 契约。

## 两种获取方式

### 方式 A：导出本地版包（推荐，不需要私有 npm 源）

```bash
node scripts/selfhost/make-local-package.mjs   # 生成零私有源依赖清单
node scripts/selfhost/pack-local.mjs --tar     # 产出 tmp/selfhost/package(.tar.gz)

# 客户机（推荐走 Docker，镜像内不需要私有源）：
tar -xzf beidou-<版本>.tar.gz && cd package
cp deploy/docker/env.example deploy/docker/.env   # 填必填项
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build

# 或不走 Docker，直接跑：
npm ci --ignore-scripts      # 依赖全部来自 registry.npmmirror.com
npm run build
npm start
```

导出包只含自部署需要的源码目录与脚本，**零私有依赖、零私有源地址**。
`npm run check:portability` 可自证。

### 方式 B：在本仓内构建镜像（托管侧可用）

`deploy/docker/Dockerfile.local` 直接 `npm ci`，依赖全部来自公共 npm 源；
请一律走方式 A。

两种镜像的分工：

| Dockerfile | 构建上下文 | 依赖源 | 用途 |
|---|---|---|---|
| `Dockerfile` | 本仓根 | 私有源（含平台包） | 仓内托管侧构建 / 调试 |
| `Dockerfile.local` | **导出包根**（lock 已净化） | 仅公共镜像 | 客户机部署（compose 默认） |

在仓内用 local 镜像调试时，显式指向导出包（compose 的相对路径以文件所在目录为基准）：

```bash
APP_BUILD_CONTEXT=../../tmp/selfhost/package \
  docker compose -f deploy/docker/docker-compose.yml up -d --build
```

## 前置

- Docker 24+ / Docker Compose v2
- 一个 OpenAI 兼容端点（vLLM / Ollama / 商用 API），嵌入维度见下；本地模型（Ollama / vLLM）示例见 [`../../docs/local-models.md`](../../docs/local-models.md)
- 4GB+ 内存（`pgvector` + Node 22）

### 嵌入模型维度（选型硬限制）

| 维度 | HNSW | 说明 |
|---|---|---|
| ≤2000（推荐 1024，如 bge-m3） | 可建 | 3 条索引全建，向量通道走索引 |
| >2000（如 Qwen3-Embedding-8B = 4096） | 需影子列 | initdb 渲染时注释掉原列索引；设 `EMBED_ANN_SHADOW=on` 时建 `halfvec(min(DIMS,4000))` 影子列，HNSW 索引由运维显式建（见下） |

只需在 `.env` 里设一个 `LLM_EMBED_DIMS`：db 容器的 initdb 按它渲染建库 SQL 的
`vector(N)`（>2000 自动跳过 HNSW），应用侧读同一个变量做三方探测（列维度 → 配置 →
模型输出），不符**直接退出**，不会带着「向量全丢、语义召回静默失效」运行。
**换维度 = 改 `.env` + 清空数据卷重建**（`docker compose down -v`，initdb 只在空卷时执行）；
已有数据的库需置 NULL 后手工改列，见 `deploy/db/README.md`「embedding 维度与 HNSW 上限」。
临时跳过启动探测可设 `EMBED_PROBE_ON_STARTUP=false`（不建议）。

**超长维度（>2000）需要 ANN 时**：设 `EMBED_ANN_SHADOW=on`（db 与应用两侧都要有这个变量），
initdb 会追加 `deploy/db/local/ann-shadow.sql`（影子列 + 触发器，写入由 DB 维护，应用零改动）；
索引**不在 initdb 建**，由运维挑低峰执行 `deploy/db/local/ann-index.sql`，前提是
`shm_size: 512m`（compose 需加）+ `maintenance_work_mem=128–256MB` +
`max_parallel_maintenance_workers=0`。查询侧依赖 `hnsw.iterative_scan`（pgvector ≥ 0.8）
补偿 `bank_id` 后过滤，否则小库会静默少召回。方案、验收与回滚见
`docs/embedding-ann-shadow-design.md`。

**计划参数已在 initdb 固化（无需手工）**：每张库都会在回放末尾执行
`deploy/db/local/plan-settings.sql`，把 `random_page_cost=1.1`、`effective_cache_size`
（缺省 4GB，可用 `PG_EFFECTIVE_CACHE_SIZE` 覆盖）写成库级设置。这一步不是调优：实测默认
参数下 planner 会选 `idx_*_bank` + Sort（1518 ms）绕过 13 ms 的 HNSW，且不报错。
已有数据卷不会重跑 initdb，需手工执行一次该文件（幂等），再 `show random_page_cost` 确认。

**开启 4096 维影子列（可选，默认关闭）**：`.env` 设 `EMBED_ANN_SHADOW=on`（db 与应用两侧同一变量），
且 `LLM_EMBED_DIMS > 2000` 才会生效；initdb 追加 `deploy/db/local/ann-shadow.sql`
（`halfvec(min(DIMS,4000))` 影子列 + 三个 `tg_zz_*` 触发器，写入由 DB 维护，应用零改动）。
之后按顺序做三步（详见 `deploy/db/README.md`）：

```bash
# 1) 回填（每批 2000 行 COMMIT）+ 建索引 + 计划参数
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/ann-index.sql
# 2) 确认库级计划参数（新连接才看得到）
psql "$DATABASE_URL" -c 'show random_page_cost' -c 'show effective_cache_size'
# 3) 计划断言：必须看到 Index Scan using idx_*_embedding_ann
psql "$DATABASE_URL" -c "EXPLAIN SELECT id FROM world_facts WHERE embedding_ann IS NOT NULL ORDER BY embedding_ann <=> (SELECT fn_memory_ann_shadow(embedding) FROM world_facts WHERE embedding IS NOT NULL LIMIT 1) LIMIT 20"
```

看到 `Seq Scan` 或 `idx_*_bank` + `Sort` 都说明计划参数没生效（实测 1518ms vs 13ms）。
容器需 `shm_size: 512m`（compose 已加），建索引时 `maintenance_work_mem=128–256MB` +
`max_parallel_maintenance_workers=0`。回滚：设 `EMBED_ANN_SHADOW=off` 重启即回到精确扫描，
清理顺序见 `docs/embedding-ann-shadow-design.md` §11。

## 启动

```bash
cp deploy/docker/env.example deploy/docker/.env
# 编辑 .env：DB_PASSWORD 必填；SESSION_SECRET 可留空（首次启动自动生成随机密钥）
# 页面标题可用 APP_TITLE 覆盖（缺省「北斗」）
# LLM_* 可留空：首次启动会进安装向导，在浏览器里填模型地址/密钥/模型名
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build
```

首次启动会回放 `deploy/db/*.sql`（卷为空时才执行）：

| 文件 | 作用 |
|---|---|
| `00-extensions-types.sql` | pgcrypto / vector / user_profile 复合类型 |
| `01-tables.sql` | 22 张表 + 索引 + 外键 + CHECK |
| `02-functions.sql` | `fn_memory_*`（含 `fn_memory_embed_input`） |
| `optional-no-rds-ai.sql` | 无 `rds_ai` 时的嵌入占位实现（自部署必选） |
| `03-triggers.sql` | 三张网络表的向量触发器 |
| `04-rls-policies.sql` | **不挂载**：行级隔离由应用层 `bank_id` 过滤承担 |

访问 `http://<host>:8080` 即为控制台；智能体通道在 `/openapi/*`。

## 安装向导（首次启动）

`.env` 没填 `LLM_*` / `CONSOLE_USERS` 时，部署处于**未初始化**态：除 `/api/setup/*`、
`/api/auth/*`、`/api/health` 外，业务接口一律 503 `not_initialized`。此时走浏览器向导：

```bash
# 1) 取解锁 token（**在容器里读**；宿主 cat 会 Permission denied，这是 0600 的预期行为）
docker exec <app容器名> cat /app/config/setup-token

# 2) 浏览器打开（token 用过会从地址栏自动抹除，并存入 sessionStorage）
#    http://<host>:8080/setup?t=<token>
```

六步：环境（默认模型服务地址 + API Key；**key 可留空**＝无鉴权调用，适配自部署 vLLM/Ollama；
关闭「与对话模型使用同一服务」后展开对话/嵌入两组）→ 模型（**进入本步自动检测一次 `/models`**，
也可手输或重新检测后搜索选择，选中嵌入模型自动探推荐维度）→
维度（库列 vs 模型输出，第 2 步提前提示不一致）→ 账号（用户名/密码/确认密码表单，
高级 JSON 可双向编辑）→ 可选项 → 确认。

- 向导**同服务写 5 个键**：`LLM_BASE_URL` / `LLM_API_KEY` / `LLM_CHAT_MODEL` /
  `LLM_EMBED_MODEL` / `CONSOLE_USERS`；**拆分服务再写** `LLM_EMBED_BASE_URL` /
  `LLM_EMBED_API_KEY`，落到容器内 `/app/config/runtime.env`（0600，明文口令）。
- `LLM_EMBED_DIMS` / `EMBED_ANN_SHADOW` **不归向导管**：它们是建库期输入（db 容器 initdb 按它
  渲染建库 SQL），只能改 `.env` 并重建数据卷。
- 维度不一致时向导给两条不同处置：库内**没有**记忆库 → 给可复制的 `down -v` 重建命令；
  库内**已有**记忆库 → 只给列迁移说明，**绝不提示重建卷**（会丢数据）。
- 「测试连接」是真实调用 chat + embedding（首次冷启动可能十几秒；服务端默认 30s 超时、
  传输失败自动重试一次）。

保存成功后**服务会自己重启**（v1.91.0 起）：apply 响应落地约 1.5 秒后进程主动退出，由 compose 里
`app: restart: unless-stopped` 拉起新进程；向导页轮询 `/api/setup/status`，看到
`loadedRev === configRev` 就自动跳进控制台，**不需要敲命令**。

兜底（未在容器内运行，或显式 `SETUP_AUTO_RESTART=off`，或 60 秒仍未起来）：向导页会显示命令，
手工执行后页面同样会自动检测到新配置：

```bash
docker compose -f deploy/docker/docker-compose.yml restart app
curl -s http://127.0.0.1:8080/api/setup/status   # 期望 state=initialized、missing=[]
```

> 账号口令不能是 `password` / `admin123` 这类示例值：启动期会拒绝启动（`SAMPLE_SECRET_PATTERN`），
> 向导第 4 步与 `validate` / `apply` 都会当场拦下，不必等到重启才发现。

重启后 `GET /api/memory/banks` 返回 401 属正常（账号已生效，先登录）；控制台用向导里配的
账号登录。日常检查走 `/setup/health`（部署体检 13 组，含 v1.78.4 新增的「TLS 与 Cookie」；托管形态无此功能）。

### 智能体接入（openapi）

自部署形态没有平台网关，**鉴权由应用内守卫承担**。Key 有两个来源，都被 `/openapi/*` 与 `/mcp*` 接受：

1. **控制台「接入」页签发的 `bdk_` 凭证**（v1.93.0 起，推荐）：存库里、按智能体绑定、**签发 / 吊销即时生效**；明文只显示一次
2. **`.env` 的 `OPENAPI_API_KEYS`**：启动期解析并缓存，改后要重启；适合 IaC / 脚本预置

   ```bash
   # 推荐：按智能体绑定（等价于平台网关的 Key scope 隔离）
   OPENAPI_API_KEYS={"<agentId-A>":"$(openssl rand -hex 24)","<agentId-B>":"$(openssl rand -hex 24)"}

   # 兼容旧格式：逗号分隔，任何有效 Key 可访问全部智能体（无隔离）
   OPENAPI_API_KEYS=$(openssl rand -hex 24)
   ```

调用方带 `Authorization: Bearer <key>` 访问 `/openapi/*`。**两个来源都没有时**通道 fail-closed 返回 **503**（控制台 `/api/*` 不受影响）；只要有一个来源在管，无效 Key 回 401。

**按智能体隔离已在应用内实现**：用 `{"<agentId>":"<key>"}` 格式时，A 的 Key 访问
B 的路径返回 401（`API Key 无效或无权访问该智能体`），与平台网关的字面路径 scope 语义一致。
值可以是数组（同一智能体多枚 Key，便于轮换），同一枚 Key 也可以绑多个智能体。

**没解析出 agentId 的路径一律 401**（v1.56.0 修）：此前具体绑定的 Key 能访问
`/openapi/memory/retain` 这类不带 agentId 段的路径，只靠旧路径 410 tombstone 挡住，
属于侥幸拦截。旧格式（逗号分隔）仍可用，但**没有隔离**，多智能体部署请迁移到映射格式。

Key 配置在**启动期**解析并缓存：JSON 写坏 / Key 形状不合法（旧格式要求 ≥16 位）时
容器直接退出并给出可读错误，不会等到请求期 500。

### MCP 接入（自部署原生，v1.64.0）

自部署形态**自带 MCP server**（官方 `@modelcontextprotocol/sdk` + Streamable HTTP），任何支持
MCP 的客户端（Claude Code / Cursor / Cherry Studio / Dify）填个 URL 就能接，不需要平台网关。

| 地址 | 模式 | 适用 |
|---|---|---|
| `http://<host>:<port>/mcp` | 多库 | 工具参数里带 `bankId`（先调 `memory_banks`） |
| `http://<host>:<port>/mcp/<agentId>` | 单库 | 路径即库，等价 `/openapi/memory/agents/<agentId>/*` |

工具：`memory_whoami` / `memory_banks` / `memory_recall` / `memory_retain` /
`memory_retain_status` / `memory_skill_trial`。

**鉴权**复用上面 openapi 的 Key（控制台签发的 `bdk_` 凭证 或 `OPENAPI_API_KEYS`）：单库路径要求 Key 绑定该 agentId；
多库路径任意有效 Key。两个开关语义不同：

| 变量 | 缺省 | 作用 |
|---|---|---|
| `MCP_ENABLED` | `true` | `false` 时 `/mcp*` 直接 **404**（等于没有这个通道，排障二分用） |
| `MCP_REQUIRE_AUTH` | `true` | `false` 时免 Key（仅纯内网）。两个 Key 来源都没有且未关鉴权 → 503 |

客户端示例：

```bash
# Claude Code
claude mcp add --transport http memory-<name> http://<host>:<port>/mcp/<agentId> \
  --header "Authorization: Bearer <key>"
```

```json
{
  "mcpServers": {
    "memory": {
      "type": "streamable-http",
      "url": "http://<host>:<port>/mcp/<agentId>",
      "headers": { "Authorization": "Bearer <key>" }
    }
  }
}
```

**反代必须关缓冲**（POST 可能返回 SSE 流，缓冲会让 initialize 后卡住）。完整配置（含
`proxy_set_header Connection ''`、转发头覆盖、body 上限与 caddy 版本）见下方
「HTTPS / 反向代理」第 3 节——那里是唯一事实源，不要在这里再维护第二份片段。

**在哪拿连接串（v1.65.0）**：控制台「智能体管理」把某个智能体的接入通道设为 **D · MCP 连接**，
打开它的接入卡就能看到**单库 `/mcp/<agentId>`** 与**多库 `/mcp`** 两条 `claude mcp add` 命令，
各带复制按钮（整卡复制也会包含【MCP 连接】段）——不必手拼 URL。同时「部署体检」多了一组
`MCP 通道`：会在服务端用官方 SDK 做一次真实 `initialize` + `tools/list`，报告工具数与握手耗时；
`MCP_ENABLED=false` 时这组显示「跳过」（不计告警）。

**体积**：SDK 实测 95 个包 / `node_modules` 约 +29MB / npmmirror 安装 7 秒，纯 JS 无原生模块，
离线包不受影响（公共依赖已指向 npmmirror），镜像会略大。

**注意**：`/openapi/*` 通道保留不变——它是「客户端不支持 MCP」时的兼容通道，两者可共存。

## HTTPS / 反向代理（v1.78.4）

内网 HTTPS 上线有三条会真正让人踩坑的线：**cookie 的 Secure 必须与协议一致**、
**转发头必须覆盖而不是追加**、**流式（MCP）必须不缓冲**。下面按「先对错、再配置」写。

三种形态，选一个：

| 形态 | 做法 | 宿主机暴露 | `COOKIE_SECURE` |
|---|---|---|---|
| 内网明文（缺省） | 只起主 compose | 8080 | `false` |
| 内网 HTTPS（**方式 A**，推荐） | 主 compose + `docker-compose.tls.yml`（Caddy） | 80 / 443 | `true` |
| 已有 nginx / Apache（**方式 B**） | 只起主 compose，前面挂既有反代 | 反代自己 | `true` |

### 1. `COOKIE_SECURE`：配错就会「登录成功但立刻掉线」

| 访问协议 | `COOKIE_SECURE` | 结果 |
|---|---|---|
| https | `true` | 正确 |
| https | `false` | 能用，但会话 cookie 不带 `Secure`，明文回环上会被一起发出去（不推荐） |
| **http** | **`true`** | **登录态直接失效**——见下 |
| http | `false` | 内网/调试正常；对外暴露必须补 TLS |

开着 `Secure` 却让用户走 http 的现象极易误判：

- 登录接口返回 **200 / `loggedIn: true`**，浏览器也写回了 cookie；
- 下一个请求开始全部 **401**，页面退回登录页；
- **服务端日志里没有任何错误**——请求根本没带 cookie，服务端只是「未登录」。

原因：浏览器按规范**拒收**从明文连接收到的 `Secure` cookie，不降级、不报错。这也是
「重启后好了 / 换台机器又不行」类反馈的常见来源（有人走 https、有人走 http）。

处置只有两条，二选一：

```bash
# A. 真上 TLS（见下方方式 A/B），然后在 deploy/docker/.env 设 COOKIE_SECURE=true 并重启
docker compose -f deploy/docker/docker-compose.yml restart app

# B. 暂时保持明文 http，则把 COOKIE_SECURE 改回 false 并重启
```

三点必须知道：

1. **改完必须重启容器**才对进程生效。
2. 优先级：`config/runtime.env`（向导写入）**高于** `.env`。向导不写 `COOKIE_SECURE`，
   但如果你手工往 `runtime.env` 写过，改 `.env` 不会生效。
3. 别靠肉眼——**部署体检第 13 组「TLS 与 Cookie」**（`tls-cookie`）把这件事做成了断言：
   请求是 https 但没开 Secure → `warn`；开了 Secure 但请求是 http → `fail` 并直接给两条处置。

```bash
# 登录后取体检结果，看 tls-cookie 组
curl -s -b jar -c jar https://<host>/api/setup/health | python3 -m json.tool \
  | sed -n '/tls-cookie/,/}/p'
```

### 2. `trust proxy` 与转发头：**覆盖**，不要追加

应用侧 `server/main.local.ts` 已 `app.set('trust proxy', true)`，所以 `req.protocol` /
`req.ip` / `req.secure` 都是读 `X-Forwarded-*` 得出的。反代必须：

| 头 | 值 | 注意 |
|---|---|---|
| `X-Forwarded-Proto` | `$scheme` | **必须覆盖**；追加语义会让客户端自带的头被采信 |
| `X-Forwarded-For` | `$remote_addr` | 同上：追加会保留客户端伪造的入口 IP |
| `Host` | `$host` | 影响 `resolveAppUrl` 生成的分享链接 |

为什么强调「覆盖」：`trust proxy=true` 采信**链左端**的值。若反代把客户端自带的
`X-Forwarded-Proto: http` 追加进去，应用就会以为自己在明文连接上；而
`local-auth.controller.ts` 的登录限流按 `req.ip` 计数，伪造 `X-Forwarded-For` 等于绕过限流。

配对与否看体检 `tls-cookie` 组的 `detail`：

```json
{ "protocol": "https", "secure": true, "forwardedProto": "https", "forwardedFor": "10.1.2.3" }
```

`protocol` 是 `http` 而 `forwardedProto` 存在 → 反代没透传或透传成 `http`；
`forwardedFor` 是一串逗号值 → 有人在追加。

### 3. MCP（SSE / Streamable HTTP）：必须关缓冲

`/mcp` 的 `initialize` 可能返回 SSE 流。反代一旦缓冲，客户端就看到「请求发出去了、迟迟没有
第一帧」然后自己超时——服务端日志里却是**正常返回**。这是最容易被误判成「MCP 坏了」的一类。

nginx：

```nginx
location /mcp {
    proxy_pass http://127.0.0.1:8080;      # 指向主 compose 的 app（宿主机端口）
    proxy_http_version 1.1;                # SSE 需要 1.1；1.0 会退化成短连接
    proxy_set_header Connection '';        # 关掉 keep-alive 里的 Connection 头改写
    proxy_buffering off;                   # 关响应缓冲（核心）
    proxy_cache off;
    proxy_read_timeout 3600s;              # 长连接；缺省 60s 会掉空闲流
    proxy_send_timeout 3600s;

    # 覆盖而不是追加（见上一节）
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Caddy（`deploy/docker/Caddyfile` 已写好这段）：

```caddyfile
reverse_proxy app:3000 {
    header_up X-Forwarded-Proto {scheme}
    # Caddy 会为下面这行打 warn: Unnecessary header_up X-Forwarded-For——
    # 那是误报：Caddy 默认是「追加」XFF，只有这行才是覆盖。删掉就等于允许
    # 客户端伪造入口 IP（登录限流按 req.ip 计数，可被绕过）。
    header_up X-Forwarded-For {remote_host}
    flush_interval -1          # 每个 chunk 立即下发；缺省会攒包
    transport http { versions 1.1 }
}
```

| 症状 | 大概率原因 |
|---|---|
| initialize 迟迟不返回、客户端超时，服务端日志正常 | 响应被缓冲（`proxy_buffering` 没关 / 没设 `flush_interval -1`） |
| 空闲一会儿流就断 | `proxy_read_timeout` 还是缺省 60s |
| 404 / 405 | 走了 HTTP/1.0，或路径少了 `/mcp`（多库）/ `/mcp/<agentId>`（单库） |
| 401 | 少了 `Authorization: Bearer <key>`；单库路径的 Key 还必须绑定该 agentId |

手工验流（不装客户端也能看）：

```bash
curl -i -N -X POST https://<host>/mcp/<agentId> \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Authorization: Bearer <key>' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

判定：响应头有 `transfer-encoding: chunked`（或无 `content-length`），且**首帧立刻出现**。
等满 60 秒才来 → 还在缓冲。

### 4. 上传 / 导入：body 上限两侧必须同时调

应用侧 `BODY_SIZE_LIMIT` 缺省 `24mb`，是为了覆盖前端「整库导入」允许的 20MB JSON。
反代有自己的上限，**不同步就会在反代先被拒**：

| 组件 | 配置 | 缺省 |
|---|---|---|
| 应用 | `BODY_SIZE_LIMIT=24mb` | 24mb |
| nginx | `client_max_body_size 24m;`（≥ 应用值） | **1m**（默认值极易踩） |
| Caddy | 默认不限制请求体 | 无需配置 |

区分是谁拒的：响应体是**nginx 的 HTML 错误页** → 反代；是**JSON 413** → 应用。

### 5. 端口与健康检查

- 对外只开 **80 / 443**；`8080` 只监听内网或不 publish。方式 A 的叠加文件用
  `ports: !reset []` 摘掉主 compose 的 8080，只留 `expose: 3000`。
- 健康检查在**容器内**直连，不要绕 TLS（证书问题不该影响存活判定）：
  `docker compose exec app curl -s localhost:3000/api/auth/me`。
- 反代到 app 的地址：方式 A 走容器网络 `app:3000`；方式 B 走宿主机 `127.0.0.1:${APP_PORT:-8080}`。
- 用 HTTP/3（UDP 443）时放通 UDP；不通不影响 HTTPS 正常工作。

### 6. 方式 A：叠加 Caddy（推荐，内置证书最省事）

```bash
cd deploy/docker

# 1) .env 改两行：COOKIE_SECURE=true、SITE_ADDRESS=memory.corp.internal
#    SITE_ADDRESS 写**裸主机名或 IP**（不带 https://），用 IP 访问时尤其重要，见下文
vi .env

# 2) 起栈（主 compose + TLS 叠加，**不替换**主 compose）
docker compose -f docker-compose.yml -f docker-compose.tls.yml \
  --env-file .env up -d --build

# 3) 看证书用的是哪套
docker compose -f docker-compose.yml -f docker-compose.tls.yml logs -f caddy
```

证书两种来源，编辑 `deploy/docker/Caddyfile` 的 `tls` 段二选一：

- **缺省 `tls internal`**：Caddy 自建内部 CA，零外部依赖，适合内网。客户端需信任其根证书：

  ```bash
  docker compose -f docker-compose.yml -f docker-compose.tls.yml \
    cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
  # 分发到客户端受信任根证书列表（Windows：certlm.msc → 受信任的根证书颁发机构）
  ```

- **企业证书**：把 `server.crt` / `server.key` 放进 `deploy/docker/certs/`（已挂到容器 `/certs:ro`），
  把 `tls internal` 换成 `tls /certs/server.crt /certs/server.key`。

环境变量（`.env`，均可缺省）：

| 变量 | 缺省 | 说明 |
|---|---|---|
| `SITE_ADDRESS` | `localhost` | **裸主机名或 IP**（不带 `https://`）：同时用作 Caddy 站点地址与 `default_sni` |
| `TLS_HTTP_PORT` | `80` | 宿主 HTTP 端口（自动 308 跳到 https） |
| `TLS_HTTPS_PORT` | `443` | 宿主 HTTPS 端口。**非 443 时 308 的 `Location` 不带端口**，见下方小节 |

#### 用 IP 访问（内网最常见）：必须兜一个 SNI

浏览器和 `curl` **对 IP 地址不发 SNI**，而 Caddy 的 `tls internal` 是按 SNI 选证书的。收不到 SNI
就选不出证书，握手直接失败——但证书其实**已签发成功**，日志里能看到
`certificate obtained successfully` / `certificate installed properly`：

```
$ curl -k https://127.0.0.1:18058/api/auth/me
* TLSv1.3 (IN), TLS alert, internal error (592)
curl: (35) OpenSSL/3.0.3: error:0A000438:SSL routines::tlsv1 alert internal error
```

`Caddyfile` 全局块已默认带 `default_sni {$SITE_ADDRESS:localhost}`（v1.78.5），因此**只写对
`SITE_ADDRESS` 就够了**，不必额外配置。两个必须遵守的点：

1. `SITE_ADDRESS` 写**裸主机名**（`10.22.100.150` / `memory.corp.internal`）——它同时喂给
   `default_sni`，带 `https://` 的值不能当 SNI，会又回到握手失败。
2. 浏览器里访问的 host **必须与 `SITE_ADDRESS` 一致**。不一致时 Caddy 可能不报 502，而是
   兜一个**空 200**（看似请求成功、响应体为空）——比 502 难查得多。

自检（两种情况都应 200）：

```bash
curl -ks -o /dev/null -w 'via 127.0.0.1 -> %{http_code}\n' https://127.0.0.1:${TLS_HTTPS_PORT:-443}/api/auth/me
curl -ks -o /dev/null -w 'via IP        -> %{http_code}\n' https://<SITE_ADDRESS>/api/auth/me
```

`-k` 只用于绕过「客户端还没信任内部 CA」这一步；浏览器里要正常打开仍需导入根证书（见上）。

#### 非 443 端口：308 的 `Location` 不带端口

Caddy 的 http→https 跳转按**站点地址**（`SITE_ADDRESS`）拼 `Location`，而容器内 Caddy 固定监听
443。所以宿主端口不是 443 时会丢端口（所有者实测）：

```
$ curl -sI http://10.22.100.150/api/auth/me | grep -i location
location: https://10.22.100.150/api/auth/me      ← 丢了 :18058
```

生产用 `TLS_HTTPS_PORT=443`（缺省）时没有这个问题，**不要为了「端口好看」改它**。

确实必须用别的端口（如测试机 18058）时：

1. **千万不要把端口写进 `SITE_ADDRESS`**（`10.22.100.150:18058`）——同一个值还要喂
   `default_sni`，而 SNI 只能是纯主机名，带上端口会让 `default_sni` 成为非法值，**又绕回握手
   失败**。两条修法不能叠加。
2. 直接访问 `https://<host>:18058/...`，把 308 当成「这个端口还有 http 入口」的提示；或
3. 让 Caddy 也以该端口监听：`Caddyfile` 全局块加 `https_port {$TLS_HTTPS_PORT}` 与
   `http_port {$TLS_HTTP_PORT}`，叠加文件的端口映射改成 `${TLS_HTTPS_PORT}:${TLS_HTTPS_PORT}`
   （两侧同号；现在是 `宿主端口:443`，Caddy 不知道外部端口就别指望它写进 `Location`）。
   **这种方式本仓未验证**（开发沙箱无 docker），改前先在灰度栈
   `curl -sI http://<host>:<port>/ | grep -i location` 看一眼确实带了端口。

两个前提：

1. `!reset` 标签需要 **Docker Compose v2.24+**（`docker compose version` 自查）。老版本会报
   unknown tag，退回方式 B，或把主 compose 的 `APP_PORT` 绑到内网：`APP_PORT=127.0.0.1:8080`。
2. 叠加文件**不写 `COOKIE_SECURE`**：compose 的 `environment` 优先级高于 `env_file`，写死会盖掉
   `.env` 与向导写入的值（v1.60.0 踩过）。配错由体检 `tls-cookie` 组拦。

### 7. 方式 B：已有 nginx

只给配置，不提供第二份 compose（避免维护两套编排）。假设 app 仍在宿主机 8080：

```nginx
# 80 → 443
server {
    listen 80;
    server_name memory.corp.internal;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;                                      # nginx ≥1.25；老版本写 listen 443 ssl http2;
    server_name memory.corp.internal;

    ssl_certificate     /etc/nginx/certs/server.crt;
    ssl_certificate_key /etc/nginx/certs/server.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    client_max_body_size 24m;                      # 与 BODY_SIZE_LIMIT 对齐

    # 前端与业务接口
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;   # 覆盖，不要追加
        proxy_set_header X-Forwarded-For $remote_addr;

        proxy_read_timeout 300s;                      # 长任务（巩固/建索引/重排）
    }

    # MCP：单独一段，关缓冲 + 长超时
    location /mcp {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;

        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

改完 `nginx -t && nginx -s reload`，再按下节清单验收。

### 8. 上线验收清单

```bash
# ① 协议与 Secure 配对（体检第 13 组必须 ok）
curl -s -b jar -c jar https://<host>/api/setup/health | grep -o '"id":"tls-cookie"[^}]*'

# ② 登录成功且刷新后仍在登录态（这一步暴露 cookie 配错）
curl -s -c jar -b jar -X POST https://<host>/api/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"<口令>"}'
curl -s -b jar https://<host>/api/auth/me      # 期望 loggedIn:true

# ③ 明文访问会被跳到 https（方式 A/B 都应如此）
curl -sI http://<host>/ | head -1              # 301
# ③ 明文访问会被跳到 https（方式 A/B 都应如此）
curl -sI http://<host>/ | head -1              # 301

# ④ 用 IP / 无 SNI 也能握手（default_sni 生效）
curl -ks -o /dev/null -w '%{http_code}\n' https://<IP>/api/auth/me          # 401/200，不能是 000
curl -ks --resolve <SITE_ADDRESS>:443:127.0.0.1 -o /dev/null \
  -w '%{http_code}\n' https://<SITE_ADDRESS>/api/auth/me                    # 带上正确 SNI
```

其余手工确认：

- [ ] 前端用 https 打开，控制台/星座图/动效开关正常，无证书告警
- [ ] 浏览器地址栏的 host 与 `SITE_ADDRESS` 一致（不一致会拿到**空 200**，看着像“接口没返回数据”）
- [ ] 整库导入一个 ~20MB 的 JSON 成功（不再 413）；反代日志里无 `client intended to send too large body`
- [ ] `/mcp` 经反代能返回 JSON-RPC（未配 Key 时 503 `mcp_disabled` 属正确行为）
- [ ] 体检 13 组全 ok（`tls-cookie` 为 ok）
- [ ] 反代挂掉时容器自身仍能自证存活（`docker compose ps` 看 healthy）
- [ ] 若保留明文入口：故意用 http 登录，确认「登录后不生效」是预期而非故障

## 两个版本怎么切换

| | 托管版 | 自部署版 |
|---|---|---|
| 服务端入口 | `server/main.ts` | `server/main.local.ts` |
| 根模块 | `server/app.module.ts` | `server/app.local.module.ts` |
| 平台适配 | — | `server/platform/adapters/local/*` |
| 前端构建 | `vite.config.ts` | `vite.config.selfhost.ts` |
| 运行形态开关 | 缺省（`PLATFORM_RUNTIME` 未设） | `PLATFORM_RUNTIME=local` |

业务代码只 import 仓库内端口：

- 服务端：`@server/platform/need-login.decorator`、`automation.decorator`、
  `capability.port`、`notifier.port`、`@server/database/database.provider`
- 前端：`@client/src/platform/{logger,http,table,resolve-app-url,app-shell,not-found}`

新增平台能力时**只加端口 + 两个适配器**，不改业务代码。

## 构建与自检

```bash
LLM_EMBED_DIMS=1024 node scripts/selfhost/verify-db-replay.mjs   # ① 建库 SQL 真实回放（部署前第一条）
node scripts/selfhost/check-portability.mjs                      # ② 可移植性静态校验（导入图 / 共享层边界 / Dockerfile COPY）
node scripts/selfhost/build.mjs                                  # ③ nest(自部署 tsconfig) + vite(自部署配置)
```

① 会先跑与 db 容器同款的 `deploy/db/render-initdb.sh`（按维度渲染列与索引），再在一次性
`pgvector/pgvector:pg16` 容器里回放并断言列维度与 `idx_*_embedding` 数量；`--dims 1024,4096`
可一次验两种维度。没有它，同一个失败只会表现为 db 容器 exit(3)、`dependency failed to start`。

`check-portability` 会沿 import 图遍历两个入口（服务端 + 前端），并断言：

- 四份 tsconfig 的**前缀映射**与 `PATH_PREFIX_ALIASES` 逐条一致；
- 两份自部署 tsconfig 的 `exclude` 覆盖 `PLATFORM_ONLY_PATHS` 全部平台专属路径；
- 保护文件直连点别名与 `PLATFORM_ENTRY_ALIASES` 一致；
- **业务代码没有绕过门面直连平台包**（托管构建能过、本地构建才失败的那类）。

清单单一事实源在 `scripts/platform-aliases.mjs`，`pack-local.mjs` 与校验脚本共同消费。
CI 或发版前跑一次即可。

## 与托管版的行为差异（如实申报）

1. **写入侧向量**：没有 `rds_ai` 触发器，新记忆向量由 `EMBED_SWEEP_MINUTES`
   周期扫描补齐。**本地形态代码缺省即 5 分钟**（此前缺省 0=关闭，只有 compose 显式给了 5，
   直接 `npm start` 时向量永不补齐且无提示）；置 `0` 可显式关闭。托管形态不受影响
   （触发器同步生成，本扫描只兜底失败行）。关键词 / 实体 / BM25 / 时间四路写入即实时。
2. **通知**：通知插件不可用，降级为日志；配置 `NOTIFY_WEBHOOK_URL` 可转发到
   企业微信/钉钉等自定义机器人（接收 `{text}`）。
3. **MCP**：平台 MCP 网关与平台装饰器版工具不加载；自部署跑**自己的** MCP server
   （`/mcp`、`/mcp/<agentId>`，见上「MCP 接入」），同时保留 `/openapi/*` 作为不支持 MCP
   的客户端的兼容通道。`MCP_ENABLED=false` 可整段关闭（`/mcp*` 返 404）。
   反代需关缓冲（SSE），见该节示例。
4. **登录**：共享口令 + 签名 cookie（`CONSOLE_USERS`）；未配置时为固定本地身份，
   仅适用于纯内网隔离环境。**配置了账号后，`/api/*` 的读接口也要求登录**
   （托管形态读接口开放是因为外围有平台登录墙，自部署没有那层墙）；
   `/api/auth/*` 永远放行，`/openapi/*` 由 Key 守卫负责。
   账号配置写坏（非法 JSON / 无有效条目 / 示例口令 / 不认识的 passwordHash）时
   **启动即报错退出**，不会静默退化成免密。
   - **口令可哈希**：`[{"name":"admin","passwordHash":"..."}]`，支持 bcrypt 与
     `scrypt$<salt>$<digest>`（生成命令见 `env.example`）；明文 `password` 仍兼容但会告警。
   - **登录限流**：同 IP + 账号 60 秒内失败 5 次锁 30 分钟（429）；日志只记 IP 与账号。
   - **强制下线**：会话签名含 `SESSION_EPOCH`（缺省 1），改这个值并重启即让全部已签发
     cookie 失效。无状态 token 无法单个吊销，这是唯一的「立即踢下线」手段。
5. **`/api` `/openapi` 未匹配路径返回 404 JSON**（v1.56.0 修）：此前会落到 SPA 兜底，
   返回 200 HTML，调用方容易把「路径写错」误判成服务异常。
6. **页面标题**：构建期注入 `APP_TITLE`，缺省「北斗」（`client/index.html` 是平台
   保护文件，不改它）。
7. **导入体积**：整库导入前端允许 20MB JSON，服务端 body 上限缺省 `24mb`
   （`BODY_SIZE_LIMIT` 可调）。此前缺省 2mb，2MB～20MB 的导出文件会在解析层被 413 拒绝。
8. **审计列**：`_created_by/_updated_by` 走列默认值 NULL（平台 GUC 注入不存在）；
   业务审计看 `retain_audit` / `belief_events`。
9. **LLM 质量**：换模型后需按项目评测纪律重新标定（`scripts/eval-*`）。
10. **调度器**：`retain_async_drain` 每轮批量由 `LOCAL_DRAIN_BATCH`（缺省 5）控制，
    积压超过一批时每分钟告警一次；技能扫描按「库内最老未处理轨迹」排序并对失败库
    退避（60s×次数，上限 30 分钟），不会让一个坏库占满名额；周任务在启动时检查
    `consolidation_runs`，超过 7 天未跑则补跑一次（容器重启跨过周一也不丢）。

## 数据迁移

- 从托管版导出：控制台「库档案 → 导出记忆」（JSON）
- 导入自部署版：控制台「库档案 → 导入记忆」（建新库、保留时间、id 重分配）
- 或整库 `pg_dump -Fc` 直搬（向量列随 dump 完整保留）

## 升级（v1.67.0 起）

第二版及以后**不再需要删库**：应用启动时按 `deploy/db/migrations/NNN-*.sql` 增量升级，
已应用的版本记在 `schema_migrations`，重启幂等。

```bash
# 1) 换镜像/换包后重启即可，升级在启动阶段完成
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build

# 2) 看升级日志（会打印基线/待应用/逐个应用/备份路径）
docker compose -f deploy/docker/docker-compose.yml logs app | grep migrate

# 3) 打开「部署体检 → 数据库升级」确认无待应用、无失败记录
```

关键行为：

| 场景 | 行为 |
|---|---|
| 空数据卷首次启动 | initdb 建完整结构 → 只写**基线**（全部版本标记已应用、`duration_ms=0`），不执行任何迁移 |
| 从旧版本升级 | 只应用 `version > 已应用` 的文件，逐文件单独事务 |
| 应用前备份 | `pg_dump -Fc` 到 `config/backups/pre-migrate-<version>-<ts>.dump`，保留最近 5 份 |
| 备份失败 | **中止升级**（`BACKUP_BEFORE_MIGRATE=off` 可关，不推荐） |
| 迁移失败 | 回滚该文件 → 写 `schema_migration_failures` → **进程退出**；修复后重启或点体检里的「重跑未应用的迁移」 |
| 迁移失败后重跑成功（v1.67.1） | 该版本的失败记录标记 `resolved_at`（**不物理删除**，保留 `attempts` 与最后一次错误作审计），体检不再红；「文件已删掉、结构已前进」的旧失败也一并 resolve |
| 同一版本反复失败（v1.67.1） | 失败表按版本聚合：`attempts` 累加、`last_attempt_at` 刷新、再次失败清掉 `resolved_at`，不会无限追加行 |
| 失败重试期间反复重启（v1.67.1） | 同一「待应用集合」在 `MIGRATE_REUSE_BACKUP_MINUTES`（缺省 10）分钟内沿用同一份 pre-migrate 备份（单文件事务回滚后库未变，备份等价），日志写「迁移前备份沿用」 |
| 多副本同时启动 | `pg_advisory_lock` 保证只有一个真正执行，其余等锁（`MIGRATE_LOCK_TIMEOUT_MS` 缺省 5 分钟） |
| 只检查不执行 | `MIGRATE_ON_BOOT=off`：打印待应用清单，不动库 |

> 镜像里的 `pg_dump` 是 PostgreSQL 17 客户端（向下兼容 16/15）。客户机无法访问
> `apt.postgresql.org` 时构建会在安装客户端那层失败，此时用
> `BACKUP_BEFORE_MIGRATE=off` + 下面 `backup.sh`（走 db 容器内的 pg_dump）。

## 备份与恢复

```bash
# 备份（默认输出到 ./backup-<时间戳>/，含 db-*.dump 与 manifest.json）
bash scripts/selfhost/backup.sh
bash scripts/selfhost/backup.sh /data/backups/beidou-20261210   # 指定目录

# 恢复（会校验 manifest 的 sha256，再 pg_restore --clean --if-exists --no-owner）
bash scripts/selfhost/restore.sh /data/backups/beidou-20261210
bash scripts/selfhost/restore.sh /data/backups/beidou-20261210/db-20261210-050000.dump
```

`manifest.json` 记录：应用版本、PG 与 pgvector 版本、每张表行数、dump 大小与 sha256、时间。
恢复后**跑一次「部署体检」并检查「数据库升级」组**；若从更旧的版本恢复，重启 app 会自动补齐迁移。

## 结构变更（维护者）

`deploy/db/*.sql` 是**空卷基线**，只服务首次建库；后续变更一律走迁移文件：

1. 新增 `deploy/db/migrations/NNN-slug.sql`（`NNN` 三位递增，`slug` 小写连字符，文件内用
   `IF NOT EXISTS` 保证幂等，禁止 `CONCURRENTLY`——迁移在事务内执行）；
2. **同时**把基线 SQL（`deploy/db/01-tables.sql` 等）与 `server/database/schema.ts` 改到同一形态
   ——新客户走基线、老客户走迁移，两边结果必须一致；
3. 已发布的迁移文件**只增不改**（checksum 会被体检比对出来）。

嵌入维度不在此列：`deploy/db/*.sql` 里的 `vector(1024)` 只是模板值，db 容器 initdb 会按
`LLM_EMBED_DIMS` 渲染；换维度不用改 SQL，改 `.env` 并用空数据卷重建即可。
