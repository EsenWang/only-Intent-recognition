#!/usr/bin/env bash
# 打部署包：镜像 tar.gz + compose + 已初始化的数据库 + 项目现有密钥 + 说明。
# 用法：deploy/docker/pack-bundle.sh
# 注意：包里带真实密钥（Jev / WeKnora / DeepSeek），按机密文件保管。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMAGE="${IMAGE:-intent-studio:0.1.0}"
OUT="$ROOT/deploy/docker/dist"
NAME="intent-studio-docker-amd64"
STAGE="$OUT/$NAME"
IMAGE_FILE="$OUT/intent-studio-${IMAGE##*:}-amd64.tar.gz"
SEED_DB="$ROOT/runtime/data/online-intent-mvp/intent.sqlite"
SECRETS="$ROOT/runtime/secrets"

[ -f "$IMAGE_FILE" ] || { echo "缺少镜像包 ${IMAGE_FILE}，请先运行 build-image.sh"; exit 1; }

read_secret() {
  [ -f "$SECRETS/$1" ] || { echo "缺少密钥文件 runtime/secrets/$1"; exit 1; }
  tr -d '\r\n' < "$SECRETS/$1"
}

# 重新打包时沿用上一版的管理员密码与主密钥：已部署环境登录不会失效、托管凭据不会解不开。
# 想换：ADMIN_PASSWORD=xxx CREDENTIAL_MASTER_KEY=yyy deploy/docker/pack-bundle.sh
PREV_ENV="$STAGE/.env"
prev_value() { grep -m1 "^$1=" "$PREV_ENV" 2>/dev/null | cut -d= -f2- || true; }
PREV_ADMIN_PASSWORD="$(prev_value ADMIN_PASSWORD)"
PREV_MASTER_KEY="$(prev_value CREDENTIAL_MASTER_KEY)"

JEV_KEY="$(read_secret jev-api-key)"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-${PREV_ADMIN_PASSWORD:-$(node -e "process.stdout.write(require('crypto').randomBytes(9).toString('base64url'))")}}"
# 主密钥必须与种子库里凭据的加密密钥一致（就是本机 runtime/secrets/credential-master-key），
# 否则带过去的托管凭据解不开，健康检查和识别会直接报 credential_decrypt_failed。
LOCAL_MASTER_KEY="$( [ -f "$SECRETS/credential-master-key" ] && tr -d '\r\n' < "$SECRETS/credential-master-key" || true )"
MASTER_KEY="${CREDENTIAL_MASTER_KEY:-${LOCAL_MASTER_KEY:-${PREV_MASTER_KEY:-$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))")}}}"
WEKNORA_KEY="$(read_secret weknora-api-key)"
DEEPSEEK_KEY="$(read_secret deepseek-api-key)"
# 目标服务器的访问域名；换环境时用 ALLOWED_HOSTS=xxx.yyy.com deploy/docker/pack-bundle.sh 覆盖
SITE_HOST="${ALLOWED_HOSTS:-intent.example.invalid}"
[ -n "$JEV_KEY" ] || { echo "runtime/secrets/jev-api-key 是空的"; exit 1; }

rm -rf "$STAGE"
mkdir -p "$STAGE/image" "$STAGE/data/online-intent-mvp" "$STAGE/secrets"

cp "$ROOT/deploy/docker/docker-compose.yml" "$STAGE/"
cp "$ROOT/deploy/docker/.env.example" "$STAGE/.env.example"
cp "$ROOT/deploy/docker/README.md" "$STAGE/README.md"
cp "$IMAGE_FILE" "$STAGE/image/"

# 带上当前已配置好的演示数据（公司、意图、方案、适配器地址都在这份 SQLite 里）
if [ -f "$SEED_DB" ]; then
  # 用 SQLite 备份接口复制，避免直接拷贝正在写入的库
  sqlite3 "$SEED_DB" ".backup '$STAGE/data/online-intent-mvp/intent.sqlite'"
  echo "已附带初始化数据库：$(du -h "$STAGE/data/online-intent-mvp/intent.sqlite" | cut -f1)"
else
  echo "警告：没有找到 runtime/data/online-intent-mvp/intent.sqlite，部署后将是空库。"
fi

# Jev 凭据走文件挂载，不落进 .env 命令行环境
printf '%s' "$JEV_KEY" > "$STAGE/secrets/jev-api-key"
chmod 600 "$STAGE/secrets/jev-api-key"

# 其余两把密钥直接写进 .env，开箱即用；ALLOWED_HOSTS 预置目标域名
cat > "$STAGE/.env" <<EOF
# 已从项目 runtime/secrets 带入密钥，ALLOWED_HOSTS 已按目标域名预置，可直接启动。
IMAGE=$IMAGE
HOST_PORT=10231

# 浏览器地址栏里的 host:port，多个用英文逗号分隔，不要带 http://
# 已按目标服务器预置；换域名改这一行后 docker compose up -d 重建容器
ALLOWED_HOSTS=$SITE_HOST

WEKNORA_API_KEY=$WEKNORA_KEY
DEEPSEEK_API_KEY=$DEEPSEEK_KEY
TZ=Asia/Shanghai

# 首次登录账号（容器默认强制登录）。登录后建议在界面里改密码，或在此修改后重建再删掉该行。
AUTH_REQUIRED=1
ADMIN_USER=admin
ADMIN_PASSWORD=$ADMIN_PASSWORD
# 托管凭据的加密主密钥：换了它，已保存的凭据就解不开了，只能在界面里重新录入。
CREDENTIAL_MASTER_KEY=$MASTER_KEY
# 「凭据管理」下拉里额外展示的环境变量名（这些值仍在 .env 里）
CREDENTIAL_ENV_NAMES=WEKNORA_API_KEY,DEEPSEEK_API_KEY
EOF
chmod 600 "$STAGE/.env"

cat > "$STAGE/secrets/README.md" <<'EOF'
本目录的 jev-api-key 是打包时从项目 runtime/secrets 复制的真实 Jev 凭据，
compose 会把它挂成容器内 /run/secrets/jev-api-key（只读），
服务端通过 JEV_API_KEY_FILE 读取。缺失或为空时意图识别会返回 503。

升级密钥：直接覆盖此文件后 docker compose up -d 重建容器。

WeKnora 与 DeepSeek 的密钥在上一层 .env 里，同样是从项目现有配置带过来的。
整个部署包包含明文密钥，请按机密文件保管，部署完成后删除上传的压缩包。
EOF

tar czf "$OUT/$NAME.tar.gz" -C "$OUT" "$NAME"

echo "部署包：$OUT/$NAME.tar.gz（含真实密钥与管理员初始密码，注意保管）"
echo "管理员账号：admin  初始密码：$ADMIN_PASSWORD"
echo "（密码同时写在上面的 .env 里，首次登录后请修改）"
ls -lh "$OUT/$NAME.tar.gz"
