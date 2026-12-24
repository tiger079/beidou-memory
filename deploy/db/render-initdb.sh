#!/usr/bin/env bash
# deploy/db/render-initdb.sh — 按目标嵌入维度现场渲染建库 SQL。
#
# 为什么需要：本目录的 SQL 是维护者仓库里由平台 DDL 快照生成的产物（列固定 vector(1024)），
# 而重生成它的导出器（scripts/export-db-assets.mjs + scripts/lib/db-export）不进导出包 ——
# 客户机拿不到命令，换嵌入维度就会被堵死（包内 vector(1024) + 启动探测不符直接退出）。
# 因此把「按维度改写」下移到 db 容器的 initdb：
#   1) embedding 列声明的 vector(N) → vector($LLM_EMBED_DIMS)
#   2) 目标维度 > pgvector 的 HNSW 上限 2000 时，把整条 CREATE INDEX ... USING hnsw
#      注释掉（建不起来会以 ON_ERROR_STOP=1 中断整个 initdb）；**影子列索引除外**：
#      `embedding_ann` 索引建在 halfvec(≤4000) 上，不受 2000 维上限约束，
#      套用这条规则会把影子索引也注释掉，而启动自检（ANN_SHADOW_STRICT）要求 3 个
#      有效索引 → 全新空卷重启死锁（v1.57.2 / v1.57.5）。
#   3) v1.57.0：EMBED_ANN_SHADOW=on 且维度 > 2000 时，追加自部署专属片段
#      local/ann-shadow.sql（halfvec 影子列 + 触发器），并替换其维度占位符
#   4) 无条件追加 local/plan-settings.sql（库级 random_page_cost / effective_cache_size）
#
# 用法：
#   render-initdb.sh [--list] [--with-rls] [outdir]
#     --list      只打印回放顺序（initdb 脚本与 verify-db-replay.mjs 共用，避免两处漂移）
#     --with-rls  追加 04-rls-policies.sql（自部署默认不加；给自证脚本/手工回放用）
#     outdir      输出目录，缺省 /tmp/beidou-db-rendered
#   维度读 $LLM_EMBED_DIMS（兼容旧名 $EMBED_DIMS），缺省 1024；
#   影子列开关读 $EMBED_ANN_SHADOW（off/on，缺省 off）。
#
# 只做文本渲染，不连数据库；不改源文件。

HNSW_MAX=2000
ANN_HNSW_MAX=4000
SRC_DIR=$(cd "$(dirname "$0")" && pwd)

LIST_ONLY=0
WITH_RLS=0
OUT_DIR=""
for arg in "$@"; do
  case $arg in
    --list) LIST_ONLY=1 ;;
    --with-rls) WITH_RLS=1 ;;
    -*) printf '[render-ddl] 未知参数：%s\n' "$arg" >&2; exit 2 ;;
    *) OUT_DIR=$arg ;;
  esac
done

# 维度必须在使用 --list 之前解析：影子列是否纳入会改变回放序列
DIMS=${LLM_EMBED_DIMS:-${EMBED_DIMS:-1024}}
case $DIMS in
  ''|*[!0-9]*)
    printf '[render-ddl] 维度非法：%s（LLM_EMBED_DIMS 期望正整数，如 1024 / 4096）\n' "$DIMS" >&2
    exit 1
    ;;
esac
if [ "$DIMS" -le 0 ]; then
  printf '[render-ddl] 维度非法：%s（必须大于 0）\n' "$DIMS" >&2
  exit 1
fi

# 影子列：只有「显式开启 + 维度超过 HNSW 上限」才生成（维度 ≤2000 直接用原列索引）
ANN_DIMS=0
SHADOW_RAW=${EMBED_ANN_SHADOW:-off}
SHADOW_ON=0
case $(printf '%s' "$SHADOW_RAW" | tr '[:upper:]' '[:lower:]') in
  on|true|1|yes) SHADOW_ON=1 ;;
  *) SHADOW_ON=0 ;;
esac
if [ "$SHADOW_ON" = 1 ]; then
  if [ "$DIMS" -gt "$HNSW_MAX" ]; then
    ANN_DIMS=$DIMS
    if [ "$ANN_DIMS" -gt "$ANN_HNSW_MAX" ]; then
      ANN_DIMS=$ANN_HNSW_MAX
    fi
  else
    printf '[render-ddl] EMBED_ANN_SHADOW=on 但维度 %s ≤ %s：不需要影子列（使用原列索引）\n' \
      "$DIMS" "$HNSW_MAX" >&2
  fi
fi

FILES="00-extensions-types.sql 01-tables.sql 02-functions.sql optional-no-rds-ai.sql 03-triggers.sql"
if [ "$WITH_RLS" = 1 ]; then
  FILES="$FILES 04-rls-policies.sql"
fi
# 影子列片段：必须先于计划参数（顺序即回放顺序）
if [ "$ANN_DIMS" -gt 0 ]; then
  FILES="$FILES local/ann-shadow.sql"
fi
# 计划参数与维度无关，始终纳入（ALTER DATABASE 对新连接生效，放最后）
FILES="$FILES local/plan-settings.sql"

if [ "$LIST_ONLY" = 1 ]; then
  for name in $FILES; do printf '%s\n' "$name"; done
  exit 0
fi

OUT_DIR=${OUT_DIR:-/tmp/beidou-db-rendered}
mkdir -p "$OUT_DIR" || exit 1

for name in $FILES; do
  src=$SRC_DIR/$name
  if [ ! -f "$src" ]; then
    printf '[render-ddl] 缺少源文件：%s\n' "$src" >&2
    exit 1
  fi
  mkdir -p "$OUT_DIR/$(dirname "$name")" || exit 1
  # 1) 维度替换（列声明；函数返回类型 RETURNS public.vector 无维度，不受影响）
  # 2) HNSW 语句按维度整条保留或注释（awk 按语句缓冲，不依赖单行）。
  #    **判定按语句、不看文件路径**：只有「引用半精度影子列 `embedding_ann`」的语句豁免，
  #    因为 halfvec 索引上限是 4000 而不是 2000。按文件名白名单判定（旧做法）在
  #    影子索引落进基础文件时会重新触发死锁，也让回归难以发现。
  # 3) 影子列占位符（仅 local/ann-shadow.sql 含，其余文件为空替换）
  sed -E \
    -e "s/vector\([0-9]+\)/vector(${DIMS})/g" \
    -e "s|__ANN_DIMS__|${ANN_DIMS}|g" \
    -e "s|__ANN_TYPE__|halfvec(${ANN_DIMS})|g" \
    -e "s|__EMBED_DIMS__|${DIMS}|g" \
    "$src" |
    awk -v dims="$DIMS" -v max="$HNSW_MAX" '
      function flush(   i, hnsw, ann) {
        hnsw = 0
        ann = 0
        for (i = 1; i <= n; i++) {
          if (toupper(l[i]) ~ /USING[[:space:]]+HNSW/) hnsw = 1
          if (tolower(l[i]) ~ /embedding_ann/) ann = 1
        }
        # 只跳过「原列 vector 上的 HNSW 索引」：影子列 halfvec 索引必须建出来
        if (hnsw == 1 && ann == 0 && dims + 0 > max + 0) {
          printf "-- [跳过] %s 维 > HNSW 上限 %s，本条索引不建（向量通道退化为顺序扫描）：\n", dims, max
          for (i = 1; i <= n; i++) print "-- " l[i]
        } else {
          for (i = 1; i <= n; i++) print l[i]
        }
        n = 0
        inblk = 0
      }
      BEGIN { n = 0; inblk = 0 }
      {
        if (inblk == 0 && toupper($0) ~ /^[[:space:]]*CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX/) {
          inblk = 1
          n = 1
          l[1] = $0
          next
        }
        if (inblk == 1) {
          n = n + 1
          l[n] = $0
          if ($0 ~ /;[[:space:]]*$/) flush()
          next
        }
        print
      }
      END { if (inblk == 1) flush() }
    ' >"$OUT_DIR/$name" || {
    printf '[render-ddl] 渲染失败：%s\n' "$name" >&2
    exit 1
  }
done

skipped=$(grep -h -c '^-- \[跳过\]' "$OUT_DIR"/*.sql 2>/dev/null | awk '{ s += $1 } END { print s + 0 }')
if [ "$DIMS" -gt "$HNSW_MAX" ]; then
  printf '[render-ddl] 维度 %s：渲染 %s 个文件到 %s（%s 维 > %s，跳过 %s 条原列 HNSW 索引，向量通道退化为顺序扫描' "$DIMS" "$(printf '%s\n' $FILES | wc -l | tr -d ' ')" "$OUT_DIR" "$DIMS" "$HNSW_MAX" "$skipped"
else
  printf '[render-ddl] 维度 %s：渲染 %s 个文件到 %s（HNSW 索引保留' "$DIMS" "$(printf '%s\n' $FILES | wc -l | tr -d ' ')" "$OUT_DIR"
fi
if [ "$ANN_DIMS" -gt 0 ]; then
  printf '； ANN 影子列 halfvec(%s) + 触发器 + 3 条 HNSW 索引' "$ANN_DIMS"
fi
printf '）\n'
