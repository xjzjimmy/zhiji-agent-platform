# 构建上下文为 ops/opencode-management。
ARG NODE_IMAGE=node:22-bookworm
FROM ${NODE_IMAGE} AS opencode

WORKDIR /build
RUN npm pack --ignore-scripts --registry=https://registry.npmjs.org/ @opencode/cli-linux-arm64@2.4.4 \
    && node -e 'const fs = require("node:fs"); const crypto = require("node:crypto"); const hash = crypto.createHash("sha512").update(fs.readFileSync("opencode-cli-linux-arm64-2.4.4.tgz")).digest("base64"); if (hash !== "gPmiO1m5jQS7efiF8x+3PfwueW6HCS94uC1cN5VLgTjH8GsQG3C5SbVdVZFFoZ704sV8Xjhj8xT3NdHeNDiPLQ==") process.exit(1)' \
    && tar -xzf opencode-cli-linux-arm64-2.4.4.tgz package/bin/opencode \
    && chmod 0755 package/bin/opencode

FROM ${NODE_IMAGE}
WORKDIR /app
COPY --from=opencode /build/package/bin/opencode /usr/local/bin/opencode
COPY opencode.json /etc/opencode/opencode.json
RUN printf '{}\n' > /etc/opencode/model-catalog.json
COPY runner.mjs ./

ENV NODE_ENV=production
USER node
EXPOSE 18300
CMD ["node", "runner.mjs"]
