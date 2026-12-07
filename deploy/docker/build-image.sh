#!/usr/bin/env bash
# 构建 linux/amd64 镜像并导出为可直接 docker load 的压缩包。
# 用法：deploy/docker/build-image.sh
#   IMAGE=intent-studio:0.1.0 PLATFORM=linux/amd64 deploy/docker/build-image.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMAGE="${IMAGE:-intent-studio:0.1.0}"
PLATFORM="${PLATFORM:-linux/amd64}"
OUT="${OUT:-$ROOT/deploy/docker/dist}"
ARCH="${PLATFORM#linux/}"
FILE="$OUT/intent-studio-${IMAGE##*:}-${ARCH}.tar.gz"

mkdir -p "$OUT"

echo "构建 ${IMAGE}（${PLATFORM}）…"
docker buildx build \
  --platform "$PLATFORM" \
  -f "$ROOT/deploy/docker/Dockerfile" \
  -t "$IMAGE" \
  --load \
  "$ROOT"

echo "导出镜像：$FILE"
docker save "$IMAGE" | gzip -9 > "$FILE"
ls -lh "$FILE"
