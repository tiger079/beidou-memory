#!/usr/bin/env bash
# =============================================================================
# scripts/selfhost/restore.sh — 北斗 / BEIDOU 自部署数据库恢复
#
# 用法：
#   bash scripts/selfhost/restore.sh ./backup-20261210-050000        # 备份目录（读 manifest.json）
#   bash scripts/selfhost/restore.sh /data/db-20261210-050000.dump   # 单个 dump 文件
#   YES=1 bash scripts/selfhost/restore.sh <目标>                    # 免交互（无人值守）
#
# 行为：有 manifest 就强制校验 sha256（不符立即中止，不执行 pg_restore）；
#       默认要求输入 yes 确认，因为 --clean 会删除同名的现有对象。
# 退出码：0 成功；1 校验失败/恢复失败/用户取消；2 参数缺失
# =============================================================================
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
COMPOSE_FILE=${COMPOSE_FILE:-$ROOT/deploy/docker/docker-compose.yml}
ENV_FILE=${ENV_FILE:-$ROOT/deploy/docker/.env}

die() { printf '❌ %s\n' "$*" >&2; exit 1; }
warn() { printf '⚠️  %s\n' "$*" >&2; }

usage() {
  cat >&2 <<'EOF'
用法：bash scripts/selfhost/restore.sh <dump 文件 或 备份目录>

  备份目录   → 读目录里的 manifest.json，按其 dumpFile 字段恢复
  *.dump    → 同目录存在 manifest.json 就校验 sha256；没有则跳过校验并提示
  YES=1     → 跳过交互确认（无人值守/脚本场景）
EOF
}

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

# manifest 由 backup.sh 生成，值里没有需要反转义的字符，按行提取即可
json_string() {
  grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$1" 2>/dev/null |
    head -n 1 |
    sed 's/^[^:]*:[[:space:]]*"//; s/"$//' || true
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

# ---------------------------------------------------------------- 参数解析
if [ $# -lt 1 ] || [ -z "${1:-}" ]; then
  usage
  exit 2
fi

TARGET=$1
[ -e "$TARGET" ] || die "路径不存在：$TARGET"

MANIFEST=""
if [ -d "$TARGET" ]; then
  DIR=$(cd "$TARGET" && pwd)
  MANIFEST="$DIR/manifest.json"
  [ -f "$MANIFEST" ] || die "备份目录里没有 manifest.json：$MANIFEST"
  DUMP_NAME=$(json_string "$MANIFEST" dumpFile)
  [ -n "$DUMP_NAME" ] || die "manifest.json 缺少 dumpFile 字段，无法确定要恢复的 dump"
  DUMP="$DIR/$DUMP_NAME"
  [ -f "$DUMP" ] || die "manifest 指向的 dump 不存在：$DUMP"
else
  DUMP=$(cd "$(dirname "$TARGET")" && pwd)/$(basename "$TARGET")
  [ -f "$DUMP" ] || die "不是文件：$DUMP"
  DIR=$(dirname "$DUMP")
  if [ -f "$DIR/manifest.json" ]; then
    MANIFEST="$DIR/manifest.json"
  fi
fi

# ---------------------------------------------------------------- sha256 校验
if [ -n "$MANIFEST" ]; then
  EXPECT=$(json_string "$MANIFEST" dumpSha256)
  [ -n "$EXPECT" ] || die "manifest.json 缺少 dumpSha256 字段，拒绝在无校验的情况下恢复"
  ACTUAL=$(sha256_of "$DUMP") || die "缺少 sha256sum（或 shasum），无法校验 dump 完整性"
  if [ "$EXPECT" != "$ACTUAL" ]; then
    printf '❌ sha256 校验失败，已中止（未执行 pg_restore）\n' >&2
    printf '   manifest：%s\n' "$EXPECT" >&2
    printf '   实际值：  %s\n' "$ACTUAL" >&2
    exit 1
  fi
  printf '>> sha256 校验通过（%s）\n' "$MANIFEST"
else
  printf '>> 无 manifest，跳过 sha256 校验：%s\n' "$DUMP"
fi

# ---------------------------------------------------------------- 连接参数与通道
DB_NAME=${DB_NAME:-$(env_get "$ENV_FILE" DB_NAME)}
DB_NAME=${DB_NAME:-beidou}
DB_USER=${DB_USER:-$(env_get "$ENV_FILE" DB_USER)}
DB_USER=${DB_USER:-beidou}
DB_PASSWORD=${DB_PASSWORD:-$(env_get "$ENV_FILE" DB_PASSWORD)}

if [ -n "${DATABASE_URL:-}" ]; then
  LOCAL_DSN=$DATABASE_URL
else
  LOCAL_DSN="postgres://${DB_USER}:${DB_PASSWORD}@${PGHOST:-localhost}:${PGPORT:-5432}/${DB_NAME}"
fi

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

if detect_compose &&
  dc psql -X -q -t -A -U "$DB_USER" -d "$DB_NAME" -c 'SELECT 1' >/dev/null 2>&1; then
  CHANNEL=docker
fi

if [ "$CHANNEL" = local ]; then
  command -v pg_restore >/dev/null 2>&1 ||
    die "既没有可用的 docker 栈（db 容器），本机也没有 pg_restore。请先起栈：docker compose -f deploy/docker/docker-compose.yml up -d，或安装 postgresql-client-17（apt install postgresql-client-17）后重试。"
  if [ -z "${DATABASE_URL:-}" ] && [ -z "$DB_PASSWORD" ]; then
    die "连不上 docker 栈里的 db 容器，也没有本机连接参数：请设置 DATABASE_URL，或在 $ENV_FILE 中填写 DB_PASSWORD。"
  fi
fi

# ---------------------------------------------------------------- 确认
if [ "${YES:-0}" = "1" ]; then
  printf '>> YES=1，跳过确认，直接恢复\n'
else
  printf '将用 --clean 覆盖数据库 %s（同名对象先删除再重建）。\n' "$DB_NAME"
  if ! read -r -p "输入 yes 继续：" REPLY; then
    # 无 TTY / 读到 EOF 时 read 返回非 0，set -e 下不能让它静默继续
    printf '\n❌ 读取不到确认输入（当前没有 TTY？）。非交互场景请用 YES=1 重跑。\n' >&2
    exit 1
  fi
  if [ "$REPLY" != "yes" ]; then
    printf '❌ 未输入 yes，已取消（未执行 pg_restore）。\n' >&2
    exit 1
  fi
fi

# ---------------------------------------------------------------- 执行恢复
ERRLOG=$(mktemp "${TMPDIR:-/tmp}/beidou-restore-XXXXXX.err") || die "无法创建临时文件"
KEEP_ERRLOG=0
cleanup() { [ "$KEEP_ERRLOG" = "1" ] || rm -f "$ERRLOG"; }
trap cleanup EXIT

RC=0
if [ "$CHANNEL" = docker ]; then
  # exec -T + stdin 重定向：dump 是二进制，必须走管道而不是文件参数
  dc pg_restore --clean --if-exists --no-owner -U "$DB_USER" -d "$DB_NAME" \
    <"$DUMP" 2>"$ERRLOG" || RC=$?
else
  pg_restore --clean --if-exists --no-owner -d "$LOCAL_DSN" \
    <"$DUMP" 2>"$ERRLOG" || RC=$?
fi

# --clean 下对象不存在是常态，pg_restore 仍会返回 1 并打印 warning，不算失败
BENIGN=$(grep -icE 'does not exist, skipping|warning:|errors ignored on restore' "$ERRLOG" || true)
BENIGN=${BENIGN:-0}
REMAIN=$(grep -viE 'does not exist, skipping|warning:|errors ignored on restore' "$ERRLOG" || true)

if [ -n "$REMAIN" ]; then
  KEEP_ERRLOG=1
  printf '❌ 恢复失败（pg_restore 退出码 %s）\n' "$RC" >&2
  printf '%s\n' "$REMAIN" | tail -n 20 >&2
  printf '   完整日志：%s\n' "$ERRLOG" >&2
  printf '   排查建议：确认数据库可按 %s 身份连接、目标不是被其它会话长期占用。\n' "$DB_USER" >&2
  exit 1
fi

if [ "$RC" -ne 0 ] && [ "$BENIGN" -eq 0 ]; then
  KEEP_ERRLOG=1
  printf '❌ 恢复失败（pg_restore 退出码 %s，且没有可识别的跳过告警）\n' "$RC" >&2
  printf '   完整日志：%s\n' "$ERRLOG" >&2
  exit 1
fi

if [ "$BENIGN" -gt 0 ]; then
  printf '  已忽略 %s 条跳过告警（--clean 下对象不存在属正常）\n' "$BENIGN"
fi

printf '✅ 恢复完成\n'
printf '   下一步：启动应用 → 打开「部署体检」→ 检查 db-migrations 组（应显示已应用版本与无待应用）\n'
printf '   若从旧版本恢复，重启 app 会自动补齐迁移：docker compose -f deploy/docker/docker-compose.yml restart app\n'
