#!/usr/bin/env bash
# 前台运行：读取本地密钥后 exec node，供 systemd / launchd / 容器托管。
# 不检查端口、不后台化、不写健康日志——这些交给守护进程或 start-10231.sh。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-10231}"
DATA_DIR="${DATA_DIR:-$ROOT/runtime/data/online-intent-mvp}"
ALLOWED_HOSTS="${ALLOWED_HOSTS:-localhost:$PORT}"
SERVER="$ROOT/apps/server/intent-recognition/dist/server.js"
SECRETS="$ROOT/runtime/secrets"

if [ ! -f "$SERVER" ]; then
  echo "缺少服务端构建：${SERVER}（请先 npm run build:server）" >&2
  exit 1
fi

secret() { [ -f "$SECRETS/$1" ] && tr -d '\r\n' < "$SECRETS/$1" || true; }

JEV_FILE="$SECRETS/jev-api-key"
[ -f "$JEV_FILE" ] || { echo "提示：未找到 ${JEV_FILE}，真实识别会返回 503。" >&2; JEV_FILE=""; }
# 凭据托管主密钥：首次启动生成一次并持久化，换掉会导致已存凭据无法解密
MK_FILE="$SECRETS/credential-master-key"
if [ ! -f "$MK_FILE" ]; then
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" > "$MK_FILE"
  chmod 600 "$MK_FILE"
fi
DEEPSEEK_KEY="$(secret deepseek-api-key)"
WEKNORA_KEY="$(secret weknora-api-key)"
[ -n "$DEEPSEEK_KEY" ] || echo "提示：未找到 deepseek-api-key，DeepSeek 适配器会报凭据缺失。" >&2
[ -n "$WEKNORA_KEY" ] || echo "提示：未找到 weknora-api-key，WeKnora RAG 适配器会报凭据缺失。" >&2

mkdir -p "$DATA_DIR"
args=(--port "$PORT" --data-dir "$DATA_DIR" --allow-live)
# 透传额外的 --allow-host 参数
if [ -n "${EXTRA_ALLOW_HOSTS:-}" ]; then
  IFS=',' read -ra hosts <<< "$EXTRA_ALLOW_HOSTS"
  for host in "${hosts[@]}"; do [ -n "$host" ] && args+=(--allow-host "$host"); done
fi

exec env \
  ALLOWED_HOSTS="$ALLOWED_HOSTS" \
  ${JEV_FILE:+JEV_API_KEY_FILE="$JEV_FILE"} \
  ${DEEPSEEK_KEY:+DEEPSEEK_API_KEY="$DEEPSEEK_KEY"} \
  ${WEKNORA_KEY:+WEKNORA_API_KEY="$WEKNORA_KEY"} \
  CREDENTIAL_MASTER_KEY="$(secret credential-master-key)" \
  node "$SERVER" "${args[@]}"
