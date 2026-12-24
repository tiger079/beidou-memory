#!/usr/bin/env bash
# =============================================================================
# scripts/selfhost/backup.sh — 北斗 / BEIDOU 自部署数据库备份
#
# 用法：
#   bash scripts/selfhost/backup.sh                       # → ./backup-<yyyyMMdd-HHmmss>
#   bash scripts/selfhost/backup.sh /data/backups/latest   # → 指定输出目录
#   BACKUP_DIR=/data/backups bash scripts/selfhost/backup.sh
#
# 产出：<输出目录>/db-<yyyyMMdd-HHmmss>.dump（pg_dump 自定义格式）+ manifest.json
# 恢复：bash scripts/selfhost/restore.sh <输出目录>
#
# 通道：优先 docker 栈内的 db 容器（版本/扩展与库严格一致）；docker 不可用或栈未起时
#       退回本机 pg_dump（连接参数取 DATABASE_URL，否则由 .env 拼装）。
# 退出码：0 成功；1 失败（原因写在 stderr）
# =============================================================================
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
COMPOSE_FILE=${COMPOSE_FILE:-$ROOT/deploy/docker/docker-compose.yml}
ENV_FILE=${ENV_FILE:-$ROOT/deploy/docker/.env}
STAMP=$(date +%Y%m%d-%H%M%S)
DUMP_NAME="db-$STAMP.dump"
TAB=$'\t'

die() { printf '❌ %s\n' "$*" >&2; exit 1; }
warn() { printf '⚠️  %s\n' "$*" >&2; }
note() { printf '   %s\n' "$*"; }
# 不打印 $BASH_COMMAND：本脚本的命令行里有连接串，会把口令泄进终端
trap 'printf "❌ 备份失败（第 %s 行），原因见上方错误信息。\n" "$LINENO" >&2' ERR

# 只按 key 取 .env 的值：密码含 $ / 引号时 `source` 会把它吃掉
env_get() {
  local file=$1 key=$2 line v
  [ -f "$file" ] || return 0
  line=$(grep -E "^[[:space:]]*${key}[[:space:]]*=" "$file" | tail -n 1 || true)
  [ -n "$line" ] || return 0
  v=${line#*=}
  v=${v%$'\r'}
  case $v in
  \"*\")
    v=${v#\"}
    v=${v%\"}
    ;;
  \'*\')
    v=${v#\'}
    v=${v%\'}
    ;;
  esac
  printf '%s' "$v"
}

json_esc() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\t'/\\t}
  s=${s//$'\r'/\\r}
  s=${s//$'\n'/\\n}
  printf '%s' "$s"
}

json_or_null() {
  if [ -n "$1" ]; then printf '"%s"' "$(json_esc "$1")"; else printf 'null'; fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  else
    return 127
  fi
}

# 路径含空格时加引号，保证打印出的恢复命令可直接复制执行
quote_path() {
  case $1 in
  *[[:space:]]*) printf "'%s'" "$1" ;;
  *) printf '%s' "$1" ;;
  esac
}

# ---------------------------------------------------------------- 参数与配置
if [ ! -f "$ENV_FILE" ]; then
  warn "找不到 $ENV_FILE，改用环境变量与缺省值（docker 通道可能不可用）"
fi

DB_NAME=${DB_NAME:-$(env_get "$ENV_FILE" DB_NAME)}
DB_NAME=${DB_NAME:-beidou}
DB_USER=${DB_USER:-$(env_get "$ENV_FILE" DB_USER)}
DB_USER=${DB_USER:-beidou}
DB_PASSWORD=${DB_PASSWORD:-$(env_get "$ENV_FILE" DB_PASSWORD)}
APP_VERSION=${APP_VERSION:-unknown}

if [ -n "${DATABASE_URL:-}" ]; then
  LOCAL_DSN=$DATABASE_URL
else
  LOCAL_DSN="postgres://${DB_USER}:${DB_PASSWORD}@${PGHOST:-localhost}:${PGPORT:-5432}/${DB_NAME}"
fi
TARGET_HOST="${PGHOST:-localhost}:${PGPORT:-5432}/$DB_NAME"

OUT_DIR=${1:-${BACKUP_DIR:-./backup-$STAMP}}
mkdir -p "$OUT_DIR" || die "无法创建输出目录：$OUT_DIR"
OUT_DIR=$(cd "$OUT_DIR" && pwd)
DUMP_PATH="$OUT_DIR/$DUMP_NAME"

# ---------------------------------------------------------------- 通道选择
COMPOSE_BIN=""
CHANNEL=local

detect_compose() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    COMPOSE_BIN="docker compose"
    return 0
  fi
  if command -v docker-compose >/dev/null 2>&1; then
    COMPOSE_BIN="docker-compose"
    return 0
  fi
  return 1
}

dc() { $COMPOSE_BIN -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T db "$@"; }

# 优先走容器：客户机的 db 容器就是真正的库，版本/扩展/权限不会与本机客户端不一致
if detect_compose &&
  dc psql -X -q -t -A -U "$DB_USER" -d "$DB_NAME" -c 'SELECT 1' >/dev/null 2>&1; then
  CHANNEL=docker
fi

require_local_client() {
  command -v pg_dump >/dev/null 2>&1 ||
    die "既没有可用的 docker 栈（db 容器），本机也没有 pg_dump。请先起栈：docker compose -f deploy/docker/docker-compose.yml up -d，或安装 postgresql-client-17（apt install postgresql-client-17）后重试。"
  command -v psql >/dev/null 2>&1 ||
    die "本机没有 psql（随 postgresql-client 提供），无法读取版本与表行数。"
}

if [ "$CHANNEL" = local ]; then
  require_local_client
  if [ -z "${DATABASE_URL:-}" ] && [ -z "$DB_PASSWORD" ]; then
    die "连不上 docker 栈里的 db 容器，也没有可用的本机连接参数：请设置 DATABASE_URL，或在 $ENV_FILE 中填写 DB_PASSWORD。"
  fi
fi

# ---------------------------------------------------------------- 导出 dump
run_dump() {
  if [ "$CHANNEL" = docker ]; then
    # exec -T 必须保留：不加就是交互模式，stdout 二进制会被破坏
    dc pg_dump -Fc -U "$DB_USER" -d "$DB_NAME" >"$DUMP_PATH"
  else
    pg_dump -Fc -d "$LOCAL_DSN" -f "$DUMP_PATH"
  fi
}

if [ "$CHANNEL" = docker ]; then
  if ! run_dump; then
    rm -f "$DUMP_PATH"
    note "db 容器导出失败，改用本机 pg_dump（$TARGET_HOST）"
    CHANNEL=local
  fi
fi

if [ "$CHANNEL" = local ]; then
  require_local_client
  run_dump || {
    rm -f "$DUMP_PATH"
    die "本机 pg_dump 导出失败（目标 $TARGET_HOST）。请确认库可达、$DB_USER 有读权限、$DB_NAME 存在。"
  }
fi

[ -s "$DUMP_PATH" ] || die "导出文件为空或不存在：$DUMP_PATH"
note "dump：$DUMP_NAME（通道：$CHANNEL）"

# ---------------------------------------------------------------- 版本与表行数
db_psql() {
  if [ "$CHANNEL" = docker ]; then
    dc psql -X -q -t -A -F "$TAB" -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" -f -
  else
    psql "$LOCAL_DSN" -X -q -t -A -F "$TAB" -v ON_ERROR_STOP=1 -f -
  fi
}

PG_VERSION="unknown"
if V=$(printf 'SHOW server_version;\n' | db_psql); then
  V=$(printf '%s\n' "$V" | head -n 1 | tr -d '\r')
  PG_VERSION=${V%%[[:space:]]*}
  [ -n "$PG_VERSION" ] || PG_VERSION="unknown"
else
  warn "读取 server_version 失败，manifest 里记 unknown"
fi

PGVECTOR_VERSION=""
if V=$(printf "SELECT extversion FROM pg_extension WHERE extname = 'vector';\n" | db_psql); then
  PGVECTOR_VERSION=$(printf '%s\n' "$V" | head -n 1 | tr -d '\r' | sed 's/[[:space:]]*$//')
else
  warn "读取 pgvector 版本失败，manifest 里记 null"
fi

TABLE_SQL="SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE 'pg\\_%'
ORDER BY c.relname;"

TABLES_JSON="[]"
if TABLES=$(printf '%s\n' "$TABLE_SQL" | db_psql); then
  COUNT_SQL=""
  N_TABLES=0
  while IFS= read -r t; do
    [ -n "$t" ] || continue
    ident="\"$(printf '%s' "$t" | sed 's/"/""/g')\""
    lit="'$(printf '%s' "$t" | sed "s/'/''/g")'"
    sel="SELECT $lit AS name, count(*) AS n FROM public.$ident"
    if [ "$N_TABLES" -eq 0 ]; then
      COUNT_SQL=$sel
    else
      COUNT_SQL="$COUNT_SQL UNION ALL $sel"
    fi
    N_TABLES=$((N_TABLES + 1))
  done <<<"$TABLES"

  if [ "$N_TABLES" -gt 0 ]; then
    # 一条 UNION ALL 拿全部计数，避免逐表往返
    if COUNTS=$(printf '%s ORDER BY name;\n' "$COUNT_SQL" | db_psql); then
      TABLES_JSON=""
      while IFS=$TAB read -r tname trows; do
        [ -n "${tname:-}" ] || continue
        item="{\"name\": \"$(json_esc "$tname")\", \"rows\": ${trows:-0}}"
        if [ -z "$TABLES_JSON" ]; then
          TABLES_JSON=$item
        else
          TABLES_JSON="$TABLES_JSON, $item"
        fi
      done <<<"$COUNTS"
      TABLES_JSON="[$TABLES_JSON]"
    else
      warn "统计表行数失败，manifest 的 tables 记空数组"
    fi
  fi
else
  warn "读取 public 表清单失败，manifest 的 tables 记空数组"
fi

# ---------------------------------------------------------------- manifest
DUMP_SHA=$(sha256_of "$DUMP_PATH") || die "缺少 sha256sum（或 shasum），无法生成校验值"
DUMP_BYTES=$(wc -c <"$DUMP_PATH" | tr -d ' ')
CREATED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
MANIFEST="$OUT_DIR/manifest.json"

{
  printf '{\n'
  printf '  "createdAt": "%s",\n' "$CREATED_AT"
  printf '  "appVersion": "%s",\n' "$(json_esc "$APP_VERSION")"
  printf '  "database": "%s",\n' "$(json_esc "$DB_NAME")"
  printf '  "pgVersion": "%s",\n' "$(json_esc "$PG_VERSION")"
  printf '  "pgvectorVersion": %s,\n' "$(json_or_null "$PGVECTOR_VERSION")"
  printf '  "dumpFile": "%s",\n' "$(json_esc "$DUMP_NAME")"
  printf '  "dumpBytes": %s,\n' "$DUMP_BYTES"
  printf '  "dumpSha256": "%s",\n' "$DUMP_SHA"
  printf '  "tables": %s\n' "$TABLES_JSON"
  printf '}\n'
} >"$MANIFEST"

[ -s "$MANIFEST" ] || die "manifest.json 写入失败：$MANIFEST"

printf '✅ 备份完成：%s\n' "$OUT_DIR"
printf '   manifest：%s/manifest.json\n' "$OUT_DIR"
printf '   恢复命令：bash scripts/selfhost/restore.sh %s\n' "$(quote_path "$OUT_DIR")"
