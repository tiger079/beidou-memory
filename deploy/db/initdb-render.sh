#!/usr/bin/env bash
# deploy/db/initdb-render.sh — db 容器首次初始化时按 LLM_EMBED_DIMS 渲染并回放建库 SQL。
#
# compose 把本文件挂到 /docker-entrypoint-initdb.d/000-render.sh（排在所有脚本之前），
# 并把整个 deploy/db 只读挂在 /opt/beidou-db。渲染逻辑在 render-initdb.sh，
# 与 scripts/selfhost/verify-db-replay.mjs 共用同一份，避免「验的和跑的不是一套」。
#
# 刻意不写 set -e / set -u：postgres 官方 entrypoint 对不可执行的 *.sh 用 `.`（source）
# 方式执行，改 shell 选项会污染后续流程。失败一律 exit 1，让容器 exit(3)、
# compose 明确报 dependency failed to start（而不是静默建出半个库）。

SRC=/opt/beidou-db
OUT=/tmp/beidou-initdb

if [ ! -f "$SRC/render-initdb.sh" ]; then
  echo "[initdb] 找不到 $SRC/render-initdb.sh（compose 是否把 deploy/db 挂到 /opt/beidou-db？）" >&2
  exit 1
fi

rm -rf "$OUT"
if ! bash "$SRC/render-initdb.sh" "$OUT"; then
  echo "[initdb] 渲染建库 SQL 失败，终止初始化" >&2
  exit 1
fi

PG_OPTS="-v ON_ERROR_STOP=1 -q --username $POSTGRES_USER --dbname $POSTGRES_DB"
if [ -d /var/run/postgresql ]; then
  PG_OPTS="$PG_OPTS -h /var/run/postgresql"
fi

for name in $(bash "$SRC/render-initdb.sh" --list); do
  echo "[initdb] 回放 $name"
  # shellcheck disable=SC2086
  if ! psql $PG_OPTS -f "$OUT/$name"; then
    echo "[initdb] $name 回放失败（ON_ERROR_STOP=1），终止初始化" >&2
    exit 1
  fi
done

echo "[initdb] 建库 SQL 回放完成（LLM_EMBED_DIMS=${LLM_EMBED_DIMS:-1024}）"
