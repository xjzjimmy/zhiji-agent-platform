# 构建上下文为 ops/rea-management。
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY index.mjs ./

ENV NODE_ENV=production
USER node
EXPOSE 18090
CMD ["node", "index.mjs"]
