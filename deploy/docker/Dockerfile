# syntax=docker/dockerfile:1.7
# 意图识别工作台：多阶段构建。
# 前端产物被内联成单个 dist/index.html，服务端零运行时依赖（只用 node 内置模块 + node:sqlite），
# 所以运行镜像里不需要 node_modules。

FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
ENV npm_config_audit=false \
    npm_config_fund=false

# 依赖层单独缓存：只有 package-lock 变化时才重新安装
COPY package.json package-lock.json ./
COPY apps/server/intent-recognition/package.json apps/server/intent-recognition/package-lock.json ./apps/server/intent-recognition/
# 服务端单独装依赖：它的 @types/node 只声明在子包里
RUN npm ci \
 && npm ci --prefix apps/server/intent-recognition

COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY scripts ./scripts
COPY apps/server/intent-recognition/tsconfig.json ./apps/server/intent-recognition/
COPY apps/server/intent-recognition/src ./apps/server/intent-recognition/src

# 前端：tsc 类型检查 -> vite 打包 -> 内联成单文件
RUN npm run build
# 服务端：直接调用本地 tsc，避开 npm --prefix 在容器里的 PATH 问题
RUN ./node_modules/.bin/tsc -p apps/server/intent-recognition/tsconfig.json \
 && test -f apps/server/intent-recognition/dist/server.js

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    LISTEN_HOST=0.0.0.0
WORKDIR /app

# 数据目录：SQLite、回执、访问日志都写在这里，compose 用卷挂载出来
RUN mkdir -p /app/runtime/data/online-intent-mvp

COPY --from=build /app/dist ./dist
COPY --from=build /app/apps/server/intent-recognition/dist ./apps/server/intent-recognition/dist
COPY --from=build /app/apps/server/intent-recognition/package.json ./apps/server/intent-recognition/package.json

EXPOSE 10231
# 健康检查走本机回环，127.0.0.1:10231 默认就在允许的 Host 里，不受 ALLOWED_HOSTS 影响
HEALTHCHECK --interval=30s --timeout=6s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:10231/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node","apps/server/intent-recognition/dist/server.js","--port","10231","--host","0.0.0.0","--data-dir","/app/runtime/data/online-intent-mvp","--allow-live"]
