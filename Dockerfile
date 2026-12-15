# Toolchain stage: pnpm + compilers for native modules (better-sqlite3, sqlite3).
FROM node:26-slim AS toolchain
RUN npm install -g pnpm@10.32.1
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./

FROM toolchain AS builder
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

# Production dependencies are compiled here, so the runtime image does not need
# python3, make, g++ or pnpm.
FROM toolchain AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM node:26-slim
# git: used by the ia-know publisher; sqlite3: CLI for inspecting the DB;
# ca-certificates: git over HTTPS.
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prompts ./prompts
EXPOSE 3000
ENV NODE_ENV=production
ENV DB_PATH=/app/data/pac-memory.db
ENV HOST=0.0.0.0
CMD ["node", "dist/cli/index.js", "start"]
