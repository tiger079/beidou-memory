#!/usr/bin/env bash
# =============================================================================
# scripts/selfhost/e2e-smoke.sh — 自部署交付门禁（一键：出包 → 建镜像 → 起栈 → 冒烟）
#
# 为什么需要：托管侧（托管平台）迭代频繁，而自部署链路只有真实构建 + 真实起库才能验证。
# v1.56–v1.57 期间连续出现过「仓库内构建通过、导出包构建失败」「initdb 回放失败」
# 「开关静默不生效」三类问题，全部是在要发包前才被发现。本脚本把这条链路固化，
# 让每次托管迭代后都能立刻知道「自部署门禁是绿还是红」。
#
# 运行环境要求：Linux + Docker 24+ + Docker Compose v2 + curl + python3
#   （托管平台沙箱没有 docker，本脚本必须在客户机/CI/自有主机上跑）
#
# 用法：
#   ./scripts/selfhost/e2e-smoke.sh                    # 默认从当前仓库出包并全量验证
#   EMBED_DIMS=1024 ./scripts/selfhost/e2e-smoke.sh    # 验证 ≤2000 维（直接用原列索引）
#   SKIP_BUILD=1 IMAGE=beidou-memory:test ./scripts/selfhost/e2e-smoke.sh   # 复用已建镜像
#   KEEP=1 ./scripts/selfhost/e2e-smoke.sh             # 失败后保留容器便于排查
#   SKIP_WIZARD=1 ./scripts/selfhost/e2e-smoke.sh      # 跳过安装向导段（第二套栈较吃资源）
#   SKIP_MOTION=1 ./scripts/selfhost/e2e-smoke.sh      # 跳过动效开关段（需本机装有 Chrome）
#
# 必填（跑冒烟需要）：LLM_BASE_URL / LLM_API_KEY / LLM_CHAT_MODEL / LLM_EMBED_MODEL
#   缺任意一个则跳过「业务冒烟」并在报告里标 SKIP（构建与起栈仍会验证）。
#
# 退出码：0 全绿；1 有 FAIL；2 环境缺失（docker/依赖命令不存在）
# =============================================================================
set -uo pipefail

SRC=${SRC:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
WORKDIR=${WORKDIR:-$HOME/hst-e2e}
PORT=${PORT:-18099}
PROJECT=${PROJECT:-hste2e-$PORT}
WIZARD_PORT=${WIZARD_PORT:-$((PORT + 1))}
# 相邻端口可能被其它测试栈占用（实测撞过一次）：显式指定优先，否则往后找可用端口
if [ -z "${WIZARD_PORT_EXPLICIT:-}" ] && (command -v ss >/dev/null && ss -ltn 2>/dev/null | grep -q ":$WIZARD_PORT "); then
  for _p in 1 2 3 4 5; do
    _cand=$((PORT + 1 + _p))
    ss -ltn 2>/dev/null | grep -q ":$_cand " || { WIZARD_PORT=$_cand; break; }
  done
fi
WIZARD_PROJECT=${WIZARD_PROJECT:-$PROJECT-wz}
SKIP_WIZARD=${SKIP_WIZARD:-0}
EMBED_DIMS=${EMBED_DIMS:-4096}
EMBED_ANN_SHADOW=${EMBED_ANN_SHADOW:-$([ "$EMBED_DIMS" -gt 2000 ] && echo on || echo off)}
NODE_IMAGE=${NODE_IMAGE:-node:22-bookworm-slim}
IMAGE=${IMAGE:-beidou-memory:$(date +%Y%m%d%H%M%S)}
SKIP_BUILD=${SKIP_BUILD:-0}
KEEP=${KEEP:-0}
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-180}

LOG="$WORKDIR/logs"
PKG="$WORKDIR/pkg"
APP="$WORKDIR/app"
REPORT="$WORKDIR/report.md"
rm -rf "$WORKDIR"; mkdir -p "$LOG" "$PKG" "$APP"
: > "$REPORT"

RESULT_NAME=(); RESULT_STATE=(); RESULT_NOTE=()
record() { RESULT_NAME+=("$1"); RESULT_STATE+=("$2"); RESULT_NOTE+=("${3:-}"); }
_show() {
  local color=$1 name=$2 note=${3:-}
  printf '  %b%s[0m  %s' "$color" "$4" "$name"
  [ -n "$note" ] && printf ' - %s' "$note"
  printf '
'
}
pass() { record "$1" PASS "${2:-}"; _show '[32m' "$1" "${2:-}" 'PASS'; }
fail() { record "$1" FAIL "${2:-}"; _show '[31m' "$1" "${2:-}" 'FAIL'; }
skip() { record "$1" SKIP "${2:-}"; _show '[33m' "$1" "${2:-}" 'SKIP'; }
info() { printf '>> %s
' "$1"; }

need() { command -v "$1" >/dev/null 2>&1 || { echo "缺少命令：$1"; exit 2; }; }
need docker; need curl; need python3
docker compose version >/dev/null 2>&1 || { echo "缺少 docker compose v2"; exit 2; }

echo "============================================================"
echo " 自部署交付门禁"
echo " 源码：$SRC"
echo " 维度：$EMBED_DIMS   影子列：$EMBED_ANN_SHADOW   端口：$PORT"
echo " 工作目录：$WORKDIR"
echo "============================================================"

# ---------------------------------------------------------------- 1. 出包
info "1/7 生成导出包（make-local-package + pack-local）"
if [ ! -f "$SRC/package.json" ] || [ ! -f "$SRC/scripts/selfhost/pack-local.mjs" ]; then
  fail "导出包" "SRC 不含 package.json 或 scripts/selfhost（当前：$SRC）"
else
  if command -v node >/dev/null 2>&1; then
    ( cd "$SRC" && node scripts/selfhost/make-local-package.mjs && node scripts/selfhost/pack-local.mjs --tar ) \
      >"$LOG/pack.log" 2>&1
    PACK_RC=$?
  else
    docker run --rm -u "$(id -u):$(id -g)" -v "$SRC:/w" -w /w "$NODE_IMAGE" \
      sh -c 'node scripts/selfhost/make-local-package.mjs && node scripts/selfhost/pack-local.mjs --tar' \
      >"$LOG/pack.log" 2>&1
    PACK_RC=$?
  fi
  if [ $PACK_RC -ne 0 ]; then
    fail "导出包" "pack 失败（见 $LOG/pack.log 尾部）"
  elif ! ls "$SRC"/tmp/selfhost/beidou-*.tar.gz >/dev/null 2>&1; then
    fail "导出包" "未产出 tmp/selfhost/beidou-<版本>.tar.gz"
  else
    PKG_TAR=$(ls -t "$SRC"/tmp/selfhost/beidou-*.tar.gz | head -1)
    tar xzf "$PKG_TAR" -C "$APP" --strip-components=1
    FILES=$(find "$APP" -type f | wc -l | tr -d ' ')
    pass "导出包" "${FILES} 个文件"
  fi
fi

# ---------------------------------------------------------------- 2. 镜像
info "2/7 构建镜像（Dockerfile.local，原样、不打补丁）"
if [ "$SKIP_BUILD" = "1" ]; then
  skip "镜像构建" "SKIP_BUILD=1，复用 $IMAGE"
elif [ ! -f "$APP/deploy/docker/Dockerfile.local" ]; then
  fail "镜像构建" "导出包缺少 deploy/docker/Dockerfile.local"
else
  docker build -f "$APP/deploy/docker/Dockerfile.local" -t "$IMAGE" "$APP" >"$LOG/build.log" 2>&1
  if [ $? -ne 0 ]; then
    fail "镜像构建" "$(grep -E '✗|ERROR' "$LOG/build.log" | head -2 | tr '\n' ' ')"
  else
    pass "镜像构建" "$(docker images "$IMAGE" --format '{{.Size}}')"
  fi
fi

# ---------------------------------------------------------------- 3. 起栈
info "3/7 起栈（空卷、独立 project）"
ENV_FILE="$APP/deploy/docker/.env"
OVR="$APP/deploy/docker/docker-compose.override.yml"
DB_PASS="e2e_pg_$(openssl rand -hex 8 2>/dev/null || date +%s)"
SESSION="$(openssl rand -hex 32 2>/dev/null || date +%s%N)"
CONSOLE_PASS="E2e-Test-$(openssl rand -hex 6 2>/dev/null || date +%s)"
# MCP 用 openapi 的 Key（多库 /mcp 接受任意有效 Key）；故意不设 MCP_ENABLED，
# 用默认值验证「默认开启」这条路径本身
MCP_KEY="e2e_mcp_$(openssl rand -hex 16 2>/dev/null || date +%s)"
umask 077
cat > "$ENV_FILE" <<EOF
DB_NAME=${PROJECT}
DB_USER=${PROJECT}
DB_PASSWORD=${DB_PASS}
APP_PORT=${PORT}
SESSION_SECRET=${SESSION}
CONSOLE_USERS=[{"name":"admin","password":"${CONSOLE_PASS}"}]
OPENAPI_API_KEYS=${MCP_KEY}
LLM_BASE_URL=${LLM_BASE_URL:-}
LLM_API_KEY=${LLM_API_KEY:-}
LLM_CHAT_MODEL=${LLM_CHAT_MODEL:-}
LLM_EMBED_MODEL=${LLM_EMBED_MODEL:-}
LLM_EMBED_DIMS=${EMBED_DIMS}
EMBED_ANN_SHADOW=${EMBED_ANN_SHADOW}
EMBED_SWEEP_MINUTES=1
EOF
printf 'services:\n  app:\n    image: %s\n' "$IMAGE" > "$OVR"

( cd "$APP/deploy/docker" && docker compose -p "$PROJECT" -f docker-compose.yml -f docker-compose.override.yml \
    --env-file .env down -v >/dev/null 2>&1
  docker compose -p "$PROJECT" -f docker-compose.yml -f docker-compose.override.yml --env-file .env up -d ) \
  >"$LOG/up.log" 2>&1
UP_RC=$?
DB_C="$(docker compose -p "$PROJECT" ps -q db 2>/dev/null)"
APP_C="$(docker compose -p "$PROJECT" ps -q app 2>/dev/null)"
if [ $UP_RC -ne 0 ] || [ -z "$DB_C" ] || [ -z "$APP_C" ]; then
  fail "起栈" "compose up 失败（见 $LOG/up.log）"
else
  echo "  等待 app healthy（最多 ${HEALTH_TIMEOUT}s）"
  for _ in $(seq 1 $((HEALTH_TIMEOUT / 5))); do
    ST=$(docker inspect "$APP_C" --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' 2>/dev/null)
    case "$ST" in
      "running healthy") break ;;
      *"unhealthy"*|*"exited"*) break ;;
    esac
    sleep 5
  done
  if [ "$ST" = "running healthy" ]; then
    pass "起栈" "app healthy"
  else
    fail "起栈" "app 状态：$ST"
  fi
fi

# ---------------------------------------------------------------- 4. initdb
info "4/7 校验 initdb（渲染 / 影子列 / 计划参数）"
DB_LOG="$LOG/db.log"; docker logs "$DB_C" >"$DB_LOG" 2>&1 || true
grep -q "\[render-ddl\]" "$DB_LOG" && pass "initdb 渲染" "$(grep -o '维度 [0-9]*' "$DB_LOG" | head -1)" \
  || fail "initdb 渲染" "未见 [render-ddl]"
if grep -q "ERROR:" "$DB_LOG"; then
  fail "initdb 无错误" "$(grep -m1 'ERROR:' "$DB_LOG" | cut -c1-90)"
else
  pass "initdb 无错误"
fi
if [ "$EMBED_ANN_SHADOW" = "on" ] && [ "$EMBED_DIMS" -gt 2000 ]; then
  grep -q "\[ann-shadow\]" "$DB_LOG" && pass "影子列回放" || fail "影子列回放" "未见 [ann-shadow]"
else
  skip "影子列回放" "维度 ${EMBED_DIMS} / shadow=${EMBED_ANN_SHADOW}，按设计不生成"
fi
SETCFG=$(docker exec "$DB_C" psql -U "$PROJECT" -d "$PROJECT" -t -A \
  -c "select setconfig from pg_db_role_setting s join pg_database d on d.oid=s.setdatabase where d.datname=current_database()" 2>/dev/null)
case "$SETCFG" in
  *random_page_cost=1.1*) pass "计划参数固化" "$SETCFG" ;;
  *) fail "计划参数固化" "pg_db_role_setting=${SETCFG:-空}" ;;
esac

# ---------------------------------------------------------------- 5. 自检日志
info "5/7 校验应用启动自检"
APP_LOG="$LOG/app.log"; docker logs "$APP_C" >"$APP_LOG" 2>&1 || true
if [ "$EMBED_ANN_SHADOW" = "on" ] && [ "$EMBED_DIMS" -gt 2000 ]; then
  if grep -q "ANN shadow: enabled" "$APP_LOG"; then pass "影子列开关" "enabled"
  elif grep -q "ANN shadow: disabled" "$APP_LOG"; then
    fail "影子列开关" "$(grep -m1 'ANN shadow: disabled' "$APP_LOG" | cut -c1-80)"
  else fail "影子列开关" "启动日志未见 ANN shadow 行"; fi
else
  grep -q "ANN shadow: disabled" "$APP_LOG" && pass "影子列开关" "disabled（符合配置）" \
    || skip "影子列开关" "未匹配到判定行"
fi

# ---------------------------------------------------------------- 5b. MCP
# 为什么单列一段：`MCP_ENABLED` 默认 true，装配错误不是「新功能不可用」而是
# **整站起不来**——v1.64.1 实测：LocalMcpService 注入的 OpenApiAccessService
# 没从 MemoryModule 导出，容器 ExceptionHandler 直接退出，`curl /mcp` 返回 000。
# 所以这里同时断言两件事：进程日志无依赖解析失败 + 真发一次 initialize/tools-list。
info "5b/7 校验 MCP 通道（默认开启：DI 装配 + initialize + tools/list）"
MCP_BASE="http://127.0.0.1:${PORT}"
if grep -qE "Nest can't resolve dependencies|ExceptionHandler" "$APP_LOG"; then
  fail "MCP DI 装配" "$(grep -m1 -E "Nest can't resolve dependencies|ExceptionHandler" "$APP_LOG" | cut -c1-110)"
elif grep -q "MCP 就绪" "$APP_LOG"; then
  pass "MCP DI 装配" "$(grep -m1 'MCP 就绪' "$APP_LOG" | tr -d '\r' | cut -c1-60)"
else
  fail "MCP DI 装配" "启动日志未见「MCP 就绪」"
fi
INIT_BODY='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"e2e-smoke","version":"0"}}}'
INIT_CODE="$(curl -s -m 20 -D "$LOG/mcp-init.hdr" -o "$LOG/mcp-init.json" -w '%{http_code}' \
  -H "Authorization: Bearer $MCP_KEY" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d "$INIT_BODY" "$MCP_BASE/mcp" 2>/dev/null || echo 000)"
MCP_SID="$(sed -n 's/^[Mm]cp-[Ss]ession-[Ii]d:[[:space:]]*//p' "$LOG/mcp-init.hdr" 2>/dev/null | tr -d '\r' | head -1)"
if [ "$INIT_CODE" = "200" ] && [ -n "$MCP_SID" ]; then
  pass "MCP initialize" "200，session=${MCP_SID:0:8}…"
else
  fail "MCP initialize" "HTTP ${INIT_CODE}（$(head -c 120 "$LOG/mcp-init.json" 2>/dev/null | tr -d '\n')\n）"
fi
if [ -n "$MCP_SID" ]; then
  curl -s -m 20 -o /dev/null \
    -H "Authorization: Bearer $MCP_KEY" -H "Mcp-Session-Id: $MCP_SID" \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","method":"notifications/initialized"}' "$MCP_BASE/mcp" 2>/dev/null || true
  TOOLS_CODE="$(curl -s -m 20 -o "$LOG/mcp-tools.json" -w '%{http_code}' \
    -H "Authorization: Bearer $MCP_KEY" -H "Mcp-Session-Id: $MCP_SID" \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' "$MCP_BASE/mcp" 2>/dev/null || echo 000)"
  TOOL_HITS="$(grep -o '"name":"memory_[a-z_]*"' "$LOG/mcp-tools.json" 2>/dev/null | sort -u | wc -l | tr -d ' ')"
  if [ "$TOOLS_CODE" = "200" ] && [ "${TOOL_HITS:-0}" -ge 6 ]; then
    pass "MCP tools/list" "${TOOL_HITS} 个 memory_* 工具"
  else
    fail "MCP tools/list" "HTTP ${TOOLS_CODE}，命中 ${TOOL_HITS:-0} 个工具"
  fi
else
  skip "MCP tools/list" "initialize 未拿到 session"
fi

# ---------------------------------------------------------------- 6. 向导
# 为什么单独起第二套栈：向导只对「未初始化」部署可见，而主栈的 .env 带了
# CONSOLE_USERS + LLM_*（状态直接算 initialized），不可能走完向导。
# 模型端点是本脚本自带的 stub（sidecar 容器），不依赖任何真实 LLM：
# 它能活过 app 重启，所以「重启后体检全绿」里的模型探测也是真的通。
info "6/8 安装向导（空卷 → token → 走完向导 → 重启 → 体检全绿）"
if [ "$SKIP_WIZARD" = "1" ]; then
  skip "安装向导" "SKIP_WIZARD=1"
elif [ ! -f "$APP/deploy/docker/docker-compose.yml" ]; then
  fail "安装向导" "导出包缺少 deploy/docker/docker-compose.yml"
else
  ENV_MAIN="$LOG/env.main"; cp "$ENV_FILE" "$ENV_MAIN"
  W_CFG="$WORKDIR/wizard-config"; rm -rf "$W_CFG"; mkdir -p "$W_CFG"
  W_OVR="$APP/deploy/docker/docker-compose.override.yml"
  W_DB_PASS="wz_pg_$(openssl rand -hex 8 2>/dev/null || date +%s)"
  W_SECRET="$(openssl rand -hex 32 2>/dev/null || date +%s%N)"
  W_PASS="Wz-Adm-$(openssl rand -hex 6 2>/dev/null || date +%s)"
  STUB_NAME="hstwz-stub-$WIZARD_PORT"
  BASE_W="http://127.0.0.1:${WIZARD_PORT}"

  # 向导栈：独立 .env（**没有** CONSOLE_USERS / LLM_*）+ 独立 config 目录
  cat > "$ENV_FILE" <<EOF
DB_NAME=${WIZARD_PROJECT}
DB_USER=${WIZARD_PROJECT}
DB_PASSWORD=${W_DB_PASS}
APP_PORT=${WIZARD_PORT}
SESSION_SECRET=${W_SECRET}
LLM_EMBED_DIMS=${EMBED_DIMS}
EMBED_ANN_SHADOW=${EMBED_ANN_SHADOW}
EMBED_SWEEP_MINUTES=0
EOF
  printf 'services:\n  app:\n    image: %s\n    volumes:\n      - %s:/app/config\n' "$IMAGE" "$W_CFG" > "$W_OVR"

  W_RC=0
  ( cd "$APP/deploy/docker" && docker compose -p "$WIZARD_PROJECT" \
      -f docker-compose.yml -f docker-compose.override.yml --env-file .env down -v >/dev/null 2>&1
    docker compose -p "$WIZARD_PROJECT" \
      -f docker-compose.yml -f docker-compose.override.yml --env-file .env up -d ) >"$LOG/wizard-up.log" 2>&1 || W_RC=1
  W_APP_C="$(docker compose -p "$WIZARD_PROJECT" ps -q app 2>/dev/null)"
  if [ $W_RC -ne 0 ] || [ -z "$W_APP_C" ]; then
    fail "向导栈" "compose up 失败（见 $LOG/wizard-up.log）"
    W_STACK_OK=0
  else
    W_ST=unknown
    for _ in $(seq 1 $((HEALTH_TIMEOUT / 5))); do
      W_ST=$(docker inspect "$W_APP_C" --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' 2>/dev/null)
      case "$W_ST" in
        "running healthy") break ;;
        *"unhealthy"*|*"exited"*) break ;;
      esac
      sleep 5
    done
    if [ "$W_ST" = "running healthy" ]; then W_STACK_OK=1; else fail "向导栈" "app 状态：$W_ST"; W_STACK_OK=0; fi
  fi

  if [ "$W_STACK_OK" = "1" ]; then
    # 未初始化态：状态接口应回 uninitialized，且 token 已落盘
    curl -s "$BASE_W/api/setup/status" -o "$LOG/wizard-status0.json" 2>/dev/null
    W_STATE0=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("state",""))' "$LOG/wizard-status0.json" 2>/dev/null)
    if [ "$W_STATE0" = "uninitialized" ]; then pass "向导未初始化" "state=uninitialized"
    else fail "向导未初始化" "state=${W_STATE0:-无响应}"; fi

    W_TOKEN=$(docker exec "$W_APP_C" cat /app/config/setup-token 2>/dev/null | tr -d '\r\n')
    if [ -n "$W_TOKEN" ]; then pass "向导 token" "容器内 0600 文件可读";
    else fail "向导 token" "docker exec cat /app/config/setup-token 为空"; fi

    # 假模型端点（sidecar）：chat/embeddings 按 $EMBED_DIMS 返回，/models 故意 404
    cat > "$LOG/stub.js" <<'STUB'
const http = require('http');
const DIMS = Number(process.env.STUB_DIMS || 1024);
const vec = new Array(DIMS).fill(0.01);
const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
http.createServer((req, res) => {
  let buf = '';
  req.on('data', (chunk) => { buf += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      send(res, 200, { id: 'e2e', choices: [{ index: 0, message: { role: 'assistant', content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/embeddings') {
      send(res, 200, { model: 'e2e-embed', data: [{ index: 0, embedding: vec }] });
      return;
    }
    send(res, 404, { error: { message: 'not implemented' } });
  });
}).listen(19999, '0.0.0.0');
STUB
    docker rm -f "$STUB_NAME" >/dev/null 2>&1 || true
    docker run -d --name "$STUB_NAME" --network "${WIZARD_PROJECT}_default" \
      -e "STUB_DIMS=${EMBED_DIMS}" -v "$LOG/stub.js:/stub.js:ro" "$NODE_IMAGE" node /stub.js >/dev/null 2>&1
    STUB_OK=0
    for _ in $(seq 1 20); do
      if docker exec "$STUB_NAME" node -e "require('http').get('http://127.0.0.1:19999/v1/models',r=>process.exit(0)).on('error',()=>process.exit(1))" >/dev/null 2>&1; then
        STUB_OK=1; break
      fi
      sleep 1
    done
    [ "$STUB_OK" = "1" ] && pass "向导模型端点" "stub 容器就绪（${EMBED_DIMS} 维）" || fail "向导模型端点" "stub 未就绪"

    if [ "$STUB_OK" = "1" ] && [ -n "$W_TOKEN" ]; then
      STUB_URL="http://${STUB_NAME}:19999/v1"
      W_VALUES=$(python3 - "$STUB_URL" "$W_PASS" <<'PY'
import json, sys
base, pw = sys.argv[1], sys.argv[2]
print(json.dumps({
    'baseUrl': base, 'apiKey': 'sk-e2e-stub-key',
    'chatModel': 'e2e-chat', 'embedModel': 'e2e-embed',
    'consoleUsers': json.dumps([{'name': 'admin', 'password': pw}]),
}))
PY
)
      W_PROBE=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d.pop("consoleUsers",None);print(json.dumps(d))' "$W_VALUES")
      H_TOKEN="X-Setup-Token: ${W_TOKEN}"

      curl -s -X POST "$BASE_W/api/setup/wizard/probe-model" -H 'Content-Type: application/json' \
        -H "$H_TOKEN" -d "$W_PROBE" -o "$LOG/wizard-probe.json" 2>/dev/null
      W_PROBE_NOTE=$(python3 - "$LOG/wizard-probe.json" "$EMBED_DIMS" <<'PY'
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception as exc:
    print('响应非 JSON: %s' % exc); raise SystemExit(1)
dims = int(sys.argv[2])
chat, embed = d.get('chat') or {}, d.get('embed') or {}
if chat.get('ok') is not True:
    print('chat.ok=false: %s' % chat.get('error')); raise SystemExit(1)
if embed.get('ok') is not True:
    print('embed.ok=false: %s' % embed.get('error')); raise SystemExit(1)
if embed.get('dims') != dims:
    print('embed.dims=%s != %s' % (embed.get('dims'), dims)); raise SystemExit(1)
print('chat %sms · embed %s 维' % (chat.get('latencyMs'), embed.get('dims')))
PY
)
      if [ $? -eq 0 ]; then pass "向导探测" "$W_PROBE_NOTE"; else fail "向导探测" "$W_PROBE_NOTE"; fi
      grep -q 'sk-e2e-stub-key' "$LOG/wizard-probe.json" && fail "向导不回显密钥" "探测响应出现 apiKey" \
        || pass "向导不回显密钥" "probe 响应无 apiKey"

      W_VALIDATE=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["modelDims"]=int(sys.argv[2]);print(json.dumps(d))' "$W_VALUES" "$EMBED_DIMS")
      curl -s -X POST "$BASE_W/api/setup/wizard/validate" -H 'Content-Type: application/json' \
        -H "$H_TOKEN" -d "$W_VALIDATE" -o "$LOG/wizard-validate.json" 2>/dev/null
      W_VALIDATE_NOTE=$(python3 - "$LOG/wizard-validate.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
if d.get('ok') is not True:
    print('ok=false: %s' % (d.get('issues') or '')); raise SystemExit(1)
dims = d.get('dims') or {}
if dims.get('match') is not True:
    print('dims.match=%s guidance=%s' % (dims.get('match'), d.get('dimsGuidance'))); raise SystemExit(1)
print('dims 一致（库 %s / 模型 %s）· banksCount=%s' % (dims.get('db'), dims.get('model'), (d.get('facts') or {}).get('banksCount')))
PY
)
      if [ $? -eq 0 ]; then pass "向导校验" "$W_VALIDATE_NOTE"; else fail "向导校验" "$W_VALIDATE_NOTE"; fi

      curl -s -X POST "$BASE_W/api/setup/wizard/apply" -H 'Content-Type: application/json' \
        -H "$H_TOKEN" -d "$W_VALIDATE" -o "$LOG/wizard-apply.json" 2>/dev/null
      W_APPLY_NOTE=$(python3 - "$LOG/wizard-apply.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
keys = d.get('savedKeys') or []
if len(keys) != 5:
    print('savedKeys=%s（期望 5 个）' % keys); raise SystemExit(1)
if d.get('restartRequired') is not True:
    print('restartRequired 不是 true'); raise SystemExit(1)
if d.get('autoRestart') is not True:
    print('autoRestart=%s（容器内应默认 true，否则向导页会回退到手工重启）' % d.get('autoRestart')); raise SystemExit(1)
print('写入 %d 键 · configRev=%s · 自动重启=on' % (len(keys), d.get('configRev')))
PY
)
      if [ $? -eq 0 ]; then pass "向导 apply" "$W_APPLY_NOTE"; else fail "向导 apply" "$W_APPLY_NOTE"; fi

      # apply 成功后应用会自己退出（v1.91.0 自动重启），这里的显式 restart 只是让后续断言
      # 不等自动重启的时序；两种路径都会重新拉起容器。
      ( cd "$APP/deploy/docker" && docker compose -p "$WIZARD_PROJECT" \
          -f docker-compose.yml -f docker-compose.override.yml --env-file .env restart app ) >"$LOG/wizard-restart.log" 2>&1
      W_ST2=unknown
      for _ in $(seq 1 $((HEALTH_TIMEOUT / 5))); do
        W_ST2=$(docker inspect "$W_APP_C" --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' 2>/dev/null)
        case "$W_ST2" in "running healthy") break ;; *"unhealthy"*|*"exited"*) break ;; esac
        sleep 5
      done
      curl -s "$BASE_W/api/setup/status" -o "$LOG/wizard-status1.json" 2>/dev/null
      W_AFTER=$(python3 - "$LOG/wizard-status1.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
missing = d.get('missing') or []
if d.get('state') != 'initialized':
    print('state=%s' % d.get('state')); raise SystemExit(1)
if missing:
    print('missing=%s' % missing); raise SystemExit(1)
print('state=initialized · missing=[] · rev 一致=%s' % (d.get('loadedRev') == d.get('configRev')))
PY
)
      if [ $? -eq 0 ]; then pass "向导重启后状态" "$W_AFTER"; else fail "向导重启后状态" "$W_AFTER（容器 $W_ST2）"; fi

      # 体检要登录（向导刚配的账号）
      WJAR="$WORKDIR/wizard-jar.txt"
      curl -s -c "$WJAR" -o /dev/null "$BASE_W/api/auth/me" || true
      curl -s -c "$WJAR" -b "$WJAR" -X POST "$BASE_W/api/auth/login" -H 'Content-Type: application/json' \
        -d "{\"username\":\"admin\",\"password\":\"${W_PASS}\"}" -o "$LOG/wizard-login.json" 2>/dev/null
      grep -q '"loggedIn":true' "$LOG/wizard-login.json" && pass "向导账号可登录" "admin" \
        || fail "向导账号可登录" "$(cut -c1-80 "$LOG/wizard-login.json" 2>/dev/null)"
      curl -s -m 240 -b "$WJAR" "$BASE_W/api/setup/health" -o "$LOG/wizard-health.json" 2>/dev/null
      W_HEALTH=$(python3 - "$LOG/wizard-health.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
groups = d.get('groups') or []
summary = d.get('summary') or {}
bad = [g.get('id') for g in groups if g.get('status') != 'ok']
model = next((g for g in groups if g.get('id') == 'model-connectivity'), None)
tls = next((g for g in groups if g.get('id') == 'tls-cookie'), None)
if len(groups) < 13:
    print('组数 %d < 13' % len(groups)); raise SystemExit(1)
if bad:
    print('非 ok 组：%s' % ', '.join(bad)); raise SystemExit(1)
if tls is None:
    print('缺 tls-cookie 组（v1.78.4 新增，未注册？）'); raise SystemExit(1)
if tls.get('status') != 'ok':
    print('tls-cookie=%s（本栈走明文 http + COOKIE_SECURE=false，应为 ok）' % tls.get('status')); raise SystemExit(1)
if (tls.get('detail') or {}).get('cookieSecure') is not False:
    print('tls-cookie.detail.cookieSecure=%s（期望 False）' % (tls.get('detail') or {}).get('cookieSecure')); raise SystemExit(1)
detail = (model or {}).get('detail') or {}
chat = detail.get('chat') or {}
if chat.get('ok') is not True:
    print('model-connectivity chat.ok=%s' % chat.get('ok')); raise SystemExit(1)
if detail.get('timeoutMs') != 30000:
    print('探测缺省超时=%s（期望 30000）' % detail.get('timeoutMs')); raise SystemExit(1)
print('%d 组全 ok · chat.ok=true · timeoutMs=30000' % len(groups))
PY
)
      if [ $? -eq 0 ]; then pass "向导重启后体检" "$W_HEALTH"; else fail "向导重启后体检" "$W_HEALTH"; fi
    fi
  fi

  # 清理（无论成败）：先灭向导栈与 stub，再恢复主栈 .env
  docker rm -f "$STUB_NAME" >/dev/null 2>&1 || true
  ( cd "$APP/deploy/docker" && docker compose -p "$WIZARD_PROJECT" \
      -f docker-compose.yml -f docker-compose.override.yml --env-file .env down -v ) >/dev/null 2>&1 || true
  cp "$ENV_MAIN" "$ENV_FILE"
  printf 'services:\n  app:\n    image: %s\n' "$IMAGE" > "$W_OVR"
fi

# ---------------------------------------------------------------- 7. 冒烟
info "7/8 业务冒烟（登录 → 建库 → retain → 召回）"
BASE="http://127.0.0.1:${PORT}"; JAR="$WORKDIR/jar.txt"
if [ -z "${LLM_BASE_URL:-}" ] || [ -z "${LLM_API_KEY:-}" ] || [ -z "${LLM_CHAT_MODEL:-}" ] || [ -z "${LLM_EMBED_MODEL:-}" ]; then
  skip "业务冒烟" "未提供 LLM_* 配置"
else
  curl -s -c "$JAR" -o /dev/null "$BASE/api/auth/me" || true
  CSRF=$(awk '/hm-csrf/{print $7}' "$JAR" | head -1)
  LOGIN=$(curl -s -c "$JAR" -b "$JAR" -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"admin\",\"password\":\"${CONSOLE_PASS}\"}")
  if echo "$LOGIN" | grep -q '"loggedIn":true'; then pass "登录" ; else fail "登录" "$(echo "$LOGIN" | cut -c1-80)"; fi

  BANK=$(curl -s -c "$JAR" -b "$JAR" -X POST "$BASE/api/memory/banks" -H 'Content-Type: application/json' \
    -H "x-hm-csrf-token: $CSRF" -d '{"name":"e2e 冒烟库"}')
  BID=$(echo "$BANK" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("id",""))' 2>/dev/null)
  if [ -n "$BID" ]; then pass "建库" "$BID"; else fail "建库" "$(echo "$BANK" | cut -c1-80)"; fi

  if [ -n "$BID" ]; then
    curl -s -m 180 -c "$JAR" -b "$JAR" -X POST "$BASE/api/memory/retain" -H 'Content-Type: application/json' \
      -H "x-hm-csrf-token: $CSRF" \
      -d "{\"bankId\":\"$BID\",\"content\":\"e2e 门禁：边界防火墙封禁流程为核对通报编号后在出口设备封禁源IP并回填结论。\",\"source\":\"e2e\"}" \
      >"$LOG/retain.json" 2>&1
    grep -q '"auditId"' "$LOG/retain.json" && pass "retain" || fail "retain" "$(cut -c1-80 "$LOG/retain.json")"

    # 维度 ≤2000 时 initdb 不建影子列 embedding_ann，不能一起查（否则 psql 报错 → 永远 0）
    HAS_ANN=0
    if [ "$EMBED_ANN_SHADOW" = "on" ] && [ "$EMBED_DIMS" -gt 2000 ]; then HAS_ANN=1; fi
    ROWS=""; for _ in $(seq 1 24); do
      if [ "$HAS_ANN" = "1" ]; then
        ROWS=$(docker exec "$DB_C" psql -U "$PROJECT" -d "$PROJECT" -t -A -F'|' -c \
          "select count(*) filter (where embedding is not null), count(*) filter (where embedding_ann is not null) from world_facts" 2>/dev/null)
      else
        ROWS=$(docker exec "$DB_C" psql -U "$PROJECT" -d "$PROJECT" -t -A -F'|' -c \
          "select count(*) filter (where embedding is not null) from world_facts" 2>/dev/null)
      fi
      case "$ROWS" in ''|0|0\|*) sleep 5 ;; *) break ;; esac
    done
    EMB=$(echo "$ROWS" | cut -d'|' -f1); ANN=$(echo "$ROWS" | cut -d'|' -f2)
    if [ "${EMB:-0}" -gt 0 ]; then pass "向量生成" "embedding=${EMB}"; else fail "向量生成" "60s 内未补齐"; fi
    if [ "$EMBED_ANN_SHADOW" = "on" ] && [ "$EMBED_DIMS" -gt 2000 ]; then
      if [ "${ANN:-0}" -ge "${EMB:-1}" ]; then pass "影子列写入" "ann=${ANN}"; else fail "影子列写入" "embedding=${EMB} 但 ann=${ANN}"; fi
      MIS=$(docker exec "$DB_C" psql -U "$PROJECT" -d "$PROJECT" -t -A -c \
        "select count(*) from world_facts where embedding is not null and embedding_ann is distinct from fn_memory_ann_shadow(embedding)" 2>/dev/null)
      [ "${MIS:-1}" = "0" ] && pass "影子列一致性" "0 不一致" || fail "影子列一致性" "不一致 ${MIS} 行"
      IDX=$(docker exec "$DB_C" psql -U "$PROJECT" -d "$PROJECT" -t -A -c         "select count(*) from pg_indexes where schemaname='public' and indexname in ('idx_world_facts_embedding_ann','idx_experiences_embedding_ann','idx_observations_embedding_ann')" 2>/dev/null)
      [ "${IDX:-0}" = "3" ] && pass "影子索引" "3/3" || fail "影子索引" "存在 ${IDX:-0}/3"
    fi

    REC=$(curl -s -m 120 -b "$JAR" -X POST "$BASE/api/memory/recall" -H 'Content-Type: application/json' \
      -H "x-hm-csrf-token: $CSRF" -d "{\"bankId\":\"$BID\",\"query\":\"封禁流程\"}")
    VHITS=$(echo "$REC" | python3 -c '
import sys,json
try:
    d=json.load(sys.stdin)
    for c in (d.get("trace") or {}).get("channels",[]):
        if c.get("channel")=="vector": print(len(c.get("hits") or [])); break
    else: print(0)
except Exception: print(-1)' 2>/dev/null)
    if [ "${VHITS:-0}" -gt 0 ]; then pass "召回归一" "vector 命中 ${VHITS}"; else fail "召回" "vector 通道命中 ${VHITS}"; fi
  fi
fi

# ---------------------------------------------------------------- 7b. 动效开关
info "7b 动效开关：canvas 必须服从 beidou-motion"
if [ "${SKIP_MOTION:-0}" = "1" ]; then
  skip "动效开关（引擎）" "SKIP_MOTION=1"
  skip "动效开关（真实页面）" "SKIP_MOTION=1"
else
  # 引擎契约：纯 Node（桩 canvas + 可控 rAF），不需要 Chrome → 无浏览器环境也必须真跑
  if command -v node >/dev/null 2>&1; then
    node "$SRC/scripts/selfhost/check-ui-motion.mjs" >"$LOG/ui-motion-engine.log" 2>&1
    ENGINE_RC=$?
  else
    # 宿主没有 node：用与镜像一致的 Node 22（类型剥离需要 >=22.18）
    docker run --rm -v "$SRC:/w" -w /w "$NODE_IMAGE"       node scripts/selfhost/check-ui-motion.mjs >"$LOG/ui-motion-engine.log" 2>&1
    ENGINE_RC=$?
  fi
  if [ "$ENGINE_RC" = "0" ]; then
    pass "动效开关（引擎）" "disabled 不排帧 / 关闭后锁帧 / resize 重建不启帧"
  elif [ "$ENGINE_RC" = "3" ]; then
    fail "动效开关（引擎）" "环境无法加载引擎（需 Node>=22.18 或仓库内 typescript）"
  else
    fail "动效开关（引擎）" "$(grep -E '^  FAIL' "$LOG/ui-motion-engine.log" | head -3 | tr '\n' ' ')"
  fi

  # 真实页面：有 Chrome 才跑；无 Chrome 只 SKIP 这一条，引擎契约结论不受影响
  if [ -n "${CHROME_PATH:-}" ] || command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1; then
    node "$SRC/scripts/selfhost/check-ui-motion.mjs" --url "$BASE/" >"$LOG/ui-motion-page.log" 2>&1
    PAGE_RC=$?
    if [ "$PAGE_RC" = "0" ]; then
      pass "动效开关（真实页面）" "motion=off 逐帧静止 / motion=on 帧有变化"
    elif [ "$PAGE_RC" = "2" ]; then
      skip "动效开关（真实页面）" "$(tail -n 1 "$LOG/ui-motion-page.log")"
    else
      fail "动效开关（真实页面）" "$(tail -n 2 "$LOG/ui-motion-page.log" | tr '\n' ' ')"
    fi
  else
    skip "动效开关（真实页面）" "未找到 Chrome（CHROME_PATH 可指定）"
  fi
fi

# ---------------------------------------------------------------- 7. 收尾
info "8/8 收尾"
if [ "$KEEP" = "1" ]; then
  skip "清理" "KEEP=1，容器保留（project=$PROJECT，端口 $PORT）"
else
  ( cd "$APP/deploy/docker" && docker compose -p "$PROJECT" -f docker-compose.yml -f docker-compose.override.yml \
      --env-file .env down -v >/dev/null 2>&1 )
  pass "清理"
fi

# ---------------------------------------------------------------- 报告
{
  echo "# 自部署门禁报告"
  echo
  echo "- 时间：$(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo "- 源码：$SRC"
  echo "- 维度：$EMBED_DIMS / 影子列：$EMBED_ANN_SHADOW / 镜像：$IMAGE"
  echo
  echo "| 检查项 | 结果 | 说明 |"
  echo "|---|---|---|"
  for i in "${!RESULT_NAME[@]}"; do
    echo "| ${RESULT_NAME[$i]} | ${RESULT_STATE[$i]} | ${RESULT_NOTE[$i]} |"
  done
} > "$REPORT"

FAILS=0; for s in "${RESULT_STATE[@]}"; do [ "$s" = "FAIL" ] && FAILS=$((FAILS + 1)); done
echo
echo "============================================================"
if [ "$FAILS" -eq 0 ]; then
  echo " 门禁通过（无 FAIL）  报告：$REPORT"
  exit 0
else
  echo " 门禁失败：${FAILS} 项 FAIL  报告：$REPORT"
  echo " 日志目录：$LOG"
  [ "$KEEP" != "1" ] && [ -n "${APP_C:-}" ] && echo " 排查建议：KEEP=1 重跑可保留容器"
  exit 1
fi
