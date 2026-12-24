# 自部署镜像（与托管形态同源码，双入口）
#
# 构建：docker build -f deploy/docker/Dockerfile -t beidou-memory .
# 运行：见 deploy/docker/docker-compose.yml
#
# 关键点：
# - 前后端同容器：Nest 渲染 index.html + 提供 /api、/openapi
# - 构建走自部署配置（nest-cli.selfhost.json / vite.config.selfhost.ts）
# - 运行入口是 dist/server/main.local.js
# - 能力模型走 OpenAI 兼容端点（AI_PROVIDER=openai-compat）

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV TZ=Asia/Shanghai

COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

COPY tsconfig.json tsconfig.node.json tsconfig.app.json ./
COPY tsconfig.selfhost.server.json tsconfig.selfhost.client.json ./
COPY nest-cli.selfhost.json ./
COPY vite.config.selfhost.ts postcss.config.js tailwind.config.ts ./
COPY client ./client
COPY server ./server
COPY shared ./shared
COPY scripts ./scripts

RUN node scripts/selfhost/build.mjs \
  && test -f dist/server/main.local.js \
  && test -f dist/client/index.html

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    SERVER_PORT=3000 \
    PLATFORM_RUNTIME=local \
    AI_PROVIDER=openai-compat

COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

COPY --from=build /app/dist ./dist
COPY deploy/db ./deploy/db

EXPOSE 3000

# 健康检查必须用**不鉴权**的端点：配置 CONSOLE_USERS 后 /api/memory/* 读接口
# 也要求登录（401），拿它做健康检查会把正常容器判成 unhealthy。
# /api/auth/me 永远放行，且能真实反映 Nest 已就绪。
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.SERVER_PORT||3000)+'/api/auth/me').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/main.local.js"]
