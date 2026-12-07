#!/usr/bin/env bash
# 意图工作台启动脚本：检查构建与端口，后台拉起 run-foreground.sh，并做健康检查。
# 用法：
#   scripts/start-10231.sh            # 启动（默认端口 10231）
#   scripts/start-10231.sh --stop     # 停止
#   PORT=10300 scripts/start-10231.sh
# 环境变量：PORT / DATA_DIR / ALLOWED_HOSTS / LOG / EXTRA_ALLOW_HOSTS
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-10231}"
DATA_DIR="${DATA_DIR:-$ROOT/runtime/data/online-intent-mvp}"
LOG="${LOG:-$ROOT/runtime/logs/server-$PORT.log}"
RUNNER="$ROOT/scripts/run-foreground.sh"
SECRETS="$ROOT/runtime/secrets"

listener() { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | head -1 || true; }

if [ "${1:-}" = "--stop" ]; then
  pid="$(listener)"
  if [ -z "$pid" ]; then echo "端口 $PORT 没有监听进程。"; exit 0; fi
  echo "停止 PID $pid …"
  kill -TERM "$pid"
  for _ in $(seq 1 40); do [ -z "$(listener)" ] && break; sleep 0.5; done
  if [ -z "$(listener)" ]; then echo "已停止。"; else echo "停止失败，请手动检查 PID $pid"; exit 1; fi
  exit 0
fi

if [ ! -x "$RUNNER" ]; then echo "缺少可执行脚本：$RUNNER"; exit 1; fi

running="$(listener)"
if [ -n "$running" ]; then
  echo "端口 $PORT 已被 PID $running 占用（可能是已在运行的服务）。"
  echo "如需重启：scripts/start-10231.sh --stop"
  exit 1
fi

[ -f "$SECRETS/jev-api-key" ] || echo "提示：未找到 runtime/secrets/jev-api-key，真实识别会返回 503。"
[ -f "$SECRETS/deepseek-api-key" ] || echo "提示：未找到 runtime/secrets/deepseek-api-key，DeepSeek 适配器会报凭据缺失。"
[ -f "$SECRETS/weknora-api-key" ] || echo "提示：未找到 runtime/secrets/weknora-api-key，WeKnora RAG 适配器会报凭据缺失。"

mkdir -p "$(dirname "$LOG")" "$DATA_DIR"

echo "启动服务：端口 ${PORT}，数据目录 ${DATA_DIR}"
echo "日志：$LOG"
PORT="$PORT" DATA_DIR="$DATA_DIR" ALLOWED_HOSTS="${ALLOWED_HOSTS:-localhost:$PORT}" \
  nohup "$RUNNER" >> "$LOG" 2>&1 &

pid=""
for _ in $(seq 1 40); do pid="$(listener)"; [ -n "$pid" ] && break; sleep 0.5; done
if [ -z "$pid" ]; then
  echo "启动失败，最近日志："; tail -20 "$LOG" || true; exit 1
fi

health=""
for _ in $(seq 1 20); do
  health="$(curl -s -m 2 "http://127.0.0.1:$PORT/api/health" || true)"
  case "$health" in *'"ok":true'*) break;; esac
  sleep 0.5
done

echo "PID：$pid"
echo "地址：http://127.0.0.1:$PORT/"
echo "健康检查：${health:-（超时，请查看日志）}"
case "$health" in
  *'"ok":true'*) exit 0;;
  *) echo "健康检查未通过。"; exit 1;;
esac
