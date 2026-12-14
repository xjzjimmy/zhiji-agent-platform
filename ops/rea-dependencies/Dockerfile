# The existing REA image supplies the audited SDK and REA executable only.
ARG REA_IMAGE=zhiji/rea-bridge:local
FROM ${REA_IMAGE}
USER root
# REA validates child process ownership with procps before starting the JVM.
RUN --mount=type=bind,target=/build set -eu; \
    if [ -f /build/procps.deb ]; then \
      cd /build; \
      sha256sum -c bookworm-arm64.sha256; \
      dpkg -i libncursesw6.deb libproc2-0.deb procps.deb; \
    else \
      apt-get update; \
      apt-get install -y --no-install-recommends procps; \
      rm -rf /var/lib/apt/lists/*; \
    fi; \
    ps --version
RUN mkdir -p /opt/reader /run/rea-deps && chown 1001:1001 /opt/reader /run/rea-deps && chmod 700 /opt/reader /run/rea-deps
WORKDIR /app
COPY reader.mjs releases.json ./
USER 1001:1001
ENV HOME=/tmp NODE_NO_WARNINGS=1
CMD ["node","reader.mjs"]
