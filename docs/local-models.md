# 本地模型：Ollama / vLLM 接入示例

自部署版对模型的要求只有一条：**OpenAI 兼容的 `/chat/completions` 与 `/embeddings`**。
本文给一份可直接照抄的 Ollama / vLLM 配置；全部变量说明见 [`deploy/docker/env.example`](../deploy/docker/env.example)。

## 0. 要填的五个键

| 变量 | 作用 | 示例 |
|---|---|---|
| `LLM_BASE_URL` | chat 端点（OpenAI 兼容，**末尾带 `/v1`**） | `http://host.docker.internal:11434/v1` |
| `LLM_API_KEY` | 鉴权 key；无鉴权的本地服务可留空（空 = 不发 `Authorization` 头） | 留空 或 `not-needed-for-local` |
| `LLM_CHAT_MODEL` | chat 模型名（= `/v1/models` 返回的 id） | `qwen2.5:14b-instruct` |
| `LLM_EMBED_MODEL` | 嵌入模型名 | `bge-m3` |
| `LLM_EMBED_DIMS` | 嵌入维度，**必须等于模型实际输出** | `1024` |

嵌入服务与对话服务分开部署时，另填 `LLM_EMBED_BASE_URL` / `LLM_EMBED_API_KEY`（不填则回落到上面的 `LLM_BASE_URL` / `LLM_API_KEY`）。

## 1. Ollama

```bash
ollama pull qwen2.5:14b-instruct
ollama pull bge-m3

# Ollama 默认只监听 127.0.0.1:11434，容器访问不到 → 让它监听 0.0.0.0
OLLAMA_HOST=0.0.0.0:11434 ollama serve
```

`deploy/docker/.env`（只改这几行）：

```dotenv
LLM_BASE_URL=http://host.docker.internal:11434/v1
LLM_API_KEY=
LLM_CHAT_MODEL=qwen2.5:14b-instruct
LLM_EMBED_MODEL=bge-m3
LLM_EMBED_DIMS=1024
```

**关于 `host.docker.internal`**：Docker Desktop（macOS / Windows）直接可用；Linux 上的 Docker Engine 默认没有这个名字，需要在 `deploy/docker/docker-compose.yml` 的 `app` 服务里加：

```yaml
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

或者把 `LLM_BASE_URL` 直接写成宿主机的局域网 IP（如 `http://192.168.1.10:11434/v1`）——此时用 `ss -ltn | grep 11434` 确认 Ollama 监听在 `0.0.0.0` 而不是 `127.0.0.1`。

**嵌入维度以实测为准**，常见值（Ollama 各版本可能不同）：

| 模型 | 维度 |
|---|---:|
| `bge-m3` | 1024 |
| `nomic-embed-text` | 768 |
| `mxbai-embed-large` | 1024 |
| `qwen3-embedding:0.6b` / `:4b` / `:8b` | 1024 / 2560 / 4096 |

量一下（不要凭记忆填 `LLM_EMBED_DIMS`）：

```bash
curl -s http://localhost:11434/v1/embeddings -H 'Content-Type: application/json' \
  -d '{"model":"bge-m3","input":"ping"}' \
  | python3 -c 'import sys,json;print(len(json.load(sys.stdin)["data"][0]["embedding"]))'
```

## 2. vLLM

```bash
vllm serve Qwen/Qwen2.5-32B-Instruct --port 8000
vllm serve BAAI/bge-m3 --task embed --port 8001   # 嵌入单独一个服务
```

`deploy/docker/.env`：

```dotenv
LLM_BASE_URL=http://host.docker.internal:8000/v1
LLM_API_KEY=
LLM_CHAT_MODEL=Qwen/Qwen2.5-32B-Instruct
LLM_EMBED_BASE_URL=http://host.docker.internal:8001/v1
LLM_EMBED_MODEL=BAAI/bge-m3
LLM_EMBED_DIMS=1024
```

`LLM_CHAT_MODEL` / `LLM_EMBED_MODEL` 要用 `/v1/models` 返回的 id（vLLM 默认是模型路径或 `--served-model-name` 的值）。

## 3. 怎么验证

1. 先量维度（见上，Ollama 用 11434，vLLM 用 8001 的 `/v1/embeddings`）。
2. 重启应用：`docker compose -f deploy/docker/docker-compose.yml up -d`。
3. 看日志无维度不一致报错；`curl -s http://<host>:8080/api/setup/health` 里 chat / embed 探测为 ok。
   （启动期会做一次模型探测：与列维度或模型实际输出不符会直接退出，不会带病运行。）

## 4. 常见坑

- **维度对不上 = 语义召回静默失效**：`LLM_EMBED_DIMS` 必须等于模型实际输出维度。
  换维度 = 改 `.env` 后清空数据卷重建（`docker compose ... down -v`；initdb 只在空卷执行）。
- **> 2000 维**（如 Qwen3-Embedding-8B = 4096）：pgvector 建不了 HNSW，自部署版可开影子列
  `EMBED_ANN_SHADOW=on`（4096 维 + 影子列 e2e 已通过，见 issue #2）；≤ 2000 维直接用普通 HNSW。
- **模型名写错**：必须用 `/v1/models` 里的 id；Ollama 要带 tag（`qwen2.5:14b-instruct`，不是 `qwen2.5`）。
- **`LLM_API_KEY` 留空**：本地服务没有鉴权时留空即可（空 = 不发 `Authorization` 头）；写了任意值也能用，但会被当 Bearer 发出去。
- **慢端点**：本地模型慢的话调大 `LLM_CALL_TIMEOUT_LONG_MS`（默认 300000）与 `LLM_CALL_TIMEOUT_SHORT_MS`。
- **`LLM_BASE_URL` 要带 `/v1`**：走 OpenAI 兼容路由，少了 `/v1` 会 404。
