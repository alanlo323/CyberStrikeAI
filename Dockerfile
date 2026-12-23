# syntax=docker/dockerfile:1.7

# ==============================================================================
# CyberStrikeAI Multi-Stage Dockerfile
#
# Targets:
#   - slim (default): Lightweight Debian Bookworm runtime with Go server,
#                     Node.js 22 (Pi 1.10.0 worker), Python venv & core net tools.
#   - kali:           Full security assessment image based on Kali Linux with
#                     pre-installed offensive CLI tools (nmap, sqlmap, nuclei,
#                     ffuf, gobuster, subfinder, httpx-toolkit, hydra, etc.).
#
# Examples:
#   docker build -t cyberstrike-ai:slim .
#   docker build --target kali -t cyberstrike-ai:kali .
# ==============================================================================

ARG NODE_IMAGE=node:22-bookworm-slim
ARG GO_IMAGE=golang:1.26-bookworm
ARG SLIM_BASE_IMAGE=debian:bookworm-slim
ARG KALI_BASE_IMAGE=kalilinux/kali-rolling
ARG DOCKER_CLI_VERSION=29.9.3

# ------------------------------------------------------------------------------
# Stage 0: Docker CLI (static binary) for the optional task-container backend.
#
# The sandbox backend shells out to `docker` to create and exec into task
# containers. Shipping the CLI lets a deployment opt into that by mounting the
# daemon socket; without the socket the CLI is inert and nothing changes.
# ------------------------------------------------------------------------------
FROM ${SLIM_BASE_IMAGE} AS docker-cli

ARG DOCKER_CLI_VERSION
ARG TARGETARCH

# Download directory names differ from Docker's architecture names:
# x86_64 and aarch64 are the archive paths, not amd64/arm64.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && arch="$(uname -m)" \
    && case "${arch}" in \
         x86_64|amd64) arch=x86_64 ;; \
         aarch64|arm64) arch=aarch64 ;; \
         armv7l) arch=armhf ;; \
         ppc64le|s390x) ;; \
         *) echo "[docker-cli] unsupported machine '${arch}', defaulting to x86_64"; arch=x86_64 ;; \
       esac \
    && echo "[docker-cli] downloading ${arch} ${DOCKER_CLI_VERSION}" \
    && curl -fsSL "https://download.docker.com/linux/static/stable/${arch}/docker-${DOCKER_CLI_VERSION}.tgz" \
        -o /tmp/docker.tgz \
    && tar -xzf /tmp/docker.tgz -C /tmp \
    && install -m 0755 /tmp/docker/docker /usr/local/bin/docker \
    && rm -rf /tmp/docker /tmp/docker.tgz \
    && /usr/local/bin/docker --version

# ------------------------------------------------------------------------------
# Stage 1: Node.js 22 runtime provider (>= 22.19 required by Pi 1.10.0)
# ------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS node-runtime

# ------------------------------------------------------------------------------
# Stage 2: Frontend static assets (uses prebuilt web/static by default;
#          set --build-arg BUILD_FRONTEND=true to recompile from web/frontend)
# ------------------------------------------------------------------------------
FROM node-runtime AS frontend-builder
ARG BUILD_FRONTEND=false
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /src

COPY web/static ./web/static
COPY web/frontend/package.json web/frontend/package-lock.json ./web/frontend/
COPY web/frontend ./web/frontend

RUN if [ "${BUILD_FRONTEND}" = "true" ]; then \
        npm --prefix web/frontend ci --registry="${NPM_REGISTRY}" --no-audit --no-fund && \
        npm --prefix web/frontend run build; \
    fi && \
    test -f web/static/app/index.html

# ------------------------------------------------------------------------------
# Stage 3: Go server (CGO + SQLite) & immutable Pi runtime bundle builder
# ------------------------------------------------------------------------------
FROM ${GO_IMAGE} AS go-builder
ARG GOPROXY=https://proxy.golang.org,direct
ARG NPM_REGISTRY=https://registry.npmjs.org
ARG VCS_REF=""

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx && \
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)'

WORKDIR /src
ENV GOPROXY=${GOPROXY} \
    CGO_ENABLED=1

COPY go.mod go.sum ./
RUN go mod download

COPY cmd ./cmd
COPY internal ./internal
COPY runtime/pi ./runtime/pi

RUN if [ "${NPM_REGISTRY}" != "https://registry.npmjs.org" ]; then \
        npm config set registry "${NPM_REGISTRY}"; \
    fi && \
    go run ./cmd/build-runtime -root runtime/pi && \
    for bundle in runtime/pi/.builds/*; do \
        if [ -d "${bundle}/node_modules" ]; then \
            (cd "${bundle}" && npm prune --omit=dev --no-audit --no-fund); \
        fi; \
        if [ -d "${bundle}/dist" ] && [ ! -e runtime/pi/dist ]; then \
            ln -s "${bundle#runtime/pi/}/dist" runtime/pi/dist; \
        fi; \
    done && \
    go build -trimpath \
        -ldflags="-s -w -X cyberstrike-ai/internal/handler.defaultBuildRevision=${VCS_REF}" \
        -o /out/cyberstrike-ai ./cmd/server

# ------------------------------------------------------------------------------
# Stage 4: Lightweight standard runtime target ("slim")
# ------------------------------------------------------------------------------
FROM ${SLIM_BASE_IMAGE} AS slim
ARG PIP_INDEX_URL=https://pypi.org/simple
ARG VCS_REF=""

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Shanghai \
    GIN_MODE=release \
    CYBERSTRIKE_CONTAINER=docker \
    CYBERSTRIKE_BUILD_REVISION=${VCS_REF} \
    CYBERSTRIKE_ROOT=/app \
    VIRTUAL_ENV=/opt/cyberstrike/venv \
    PATH="/opt/cyberstrike/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

RUN apt-get update && apt-get install -y --no-install-recommends \
        bash \
        ca-certificates \
        curl \
        dnsutils \
        file \
        git \
        ripgrep \
        iputils-ping \
        jq \
        libsqlite3-0 \
        libstdc++6 \
        netcat-openbsd \
        nmap \
        openssh-client \
        openssl \
        procps \
        python3 \
        python3-pip \
        python3-venv \
        sqlite3 \
        tini \
        tzdata \
        unzip \
        wget \
        whois \
    && rm -rf /var/lib/apt/lists/*

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx && \
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)'

# Docker CLI for the optional task-container backend (needs a mounted socket).
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker

COPY requirements.txt /tmp/requirements.txt
RUN python3 -m venv "${VIRTUAL_ENV}" && \
    "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir --index-url "${PIP_INDEX_URL}" --upgrade pip && \
    "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir --index-url "${PIP_INDEX_URL}" -r /tmp/requirements.txt && \
    rm -f /tmp/requirements.txt

WORKDIR /app

COPY --from=go-builder /out/cyberstrike-ai /usr/local/bin/cyberstrike-ai
COPY --from=go-builder /src/runtime/pi /app/runtime/pi
COPY --from=frontend-builder /src/web/static /app/web/static
COPY config.example.yaml LICENSE SECURITY.md /app/
COPY mcp-servers /app/mcp-servers
COPY roles /opt/cyberstrike/seed/roles
COPY skills /opt/cyberstrike/seed/skills
COPY tools /opt/cyberstrike/seed/tools
COPY agents /opt/cyberstrike/seed/agents
COPY knowledge_base /opt/cyberstrike/seed/knowledge_base
COPY docker/entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY docker/healthcheck.sh /usr/local/bin/docker-healthcheck.sh

RUN chmod +x /usr/local/bin/cyberstrike-ai /usr/local/bin/docker-entrypoint.sh /usr/local/bin/docker-healthcheck.sh && \
    ln -sfn /usr/local/bin/cyberstrike-ai /app/cyberstrike-ai && \
    mkdir -p /app/config /app/data /app/chat_uploads /app/log /app/tmp \
             /app/roles /app/skills /app/tools /app/agents /app/knowledge_base && \
    cp -a /opt/cyberstrike/seed/. /app/

EXPOSE 8080 8081
VOLUME ["/app/config", "/app/data", "/app/chat_uploads", "/app/log", "/app/tmp"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD ["/usr/local/bin/docker-healthcheck.sh"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD []

# ------------------------------------------------------------------------------
# Stage 5: Full offensive-tooling runtime target ("kali")
# ------------------------------------------------------------------------------
FROM ${KALI_BASE_IMAGE} AS kali
ARG PIP_INDEX_URL=https://pypi.org/simple
ARG KALI_EXTRA_PACKAGES=""
ARG VCS_REF=""
# Kali's default mirror list includes regional mirrors that are intermittently
# unreachable from some networks, which aborts the whole apt install. Pinning a
# mirror keeps the build reproducible; override with --build-arg when needed.
ARG KALI_MIRROR=http://kali.download/kali

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Shanghai \
    GIN_MODE=release \
    CYBERSTRIKE_CONTAINER=docker \
    CYBERSTRIKE_BUILD_REVISION=${VCS_REF} \
    CYBERSTRIKE_ROOT=/app \
    VIRTUAL_ENV=/opt/cyberstrike/venv \
    PATH="/opt/cyberstrike/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

RUN printf 'deb %s kali-rolling main contrib non-free non-free-firmware\n' "${KALI_MIRROR}" > /etc/apt/sources.list && \
    apt-get update && apt-get install -y --no-install-recommends \
        bash \
        binutils \
        ca-certificates \
        curl \
        dnsutils \
        file \
        git \
        ripgrep \
        iputils-ping \
        jq \
        libsqlite3-0 \
        libstdc++6 \
        netcat-traditional \
        nmap \
        openssh-client \
        openssl \
        procps \
        python3 \
        python3-pip \
        python3-venv \
        socat \
        sqlite3 \
        tini \
        tzdata \
        unzip \
        wget \
        whois && \
    AVAIL_PKGS="" && \
    for pkg in \
        binwalk \
        dirb \
        dnsenum \
        enum4linux \
        exiftool \
        ffuf \
        fierce \
        foremost \
        gdb \
        gobuster \
        hashcat \
        httpx-toolkit \
        hydra \
        john \
        masscan \
        nikto \
        nuclei \
        radare2 \
        responder \
        smbclient \
        sqlmap \
        subfinder \
        wafw00f \
        wfuzz \
        whatweb \
        ${KALI_EXTRA_PACKAGES}; do \
        if apt-cache show "${pkg}" >/dev/null 2>&1; then \
            AVAIL_PKGS="${AVAIL_PKGS} ${pkg}"; \
        else \
            echo "[kali-build] Package ${pkg} unavailable on this architecture, skipping"; \
        fi; \
    done && \
    if [ -n "${AVAIL_PKGS}" ]; then \
        apt-get install -y --no-install-recommends ${AVAIL_PKGS}; \
    fi && \
    rm -rf /var/lib/apt/lists/*

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && \
    ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx && \
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)'

# Docker CLI for the optional task-container backend (needs a mounted socket).
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker

COPY requirements.txt /tmp/requirements.txt
RUN python3 -m venv "${VIRTUAL_ENV}" && \
    "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir --index-url "${PIP_INDEX_URL}" --upgrade pip && \
    "${VIRTUAL_ENV}/bin/pip" install --no-cache-dir --index-url "${PIP_INDEX_URL}" -r /tmp/requirements.txt && \
    rm -f /tmp/requirements.txt

WORKDIR /app

COPY --from=go-builder /out/cyberstrike-ai /usr/local/bin/cyberstrike-ai
COPY --from=go-builder /src/runtime/pi /app/runtime/pi
COPY --from=frontend-builder /src/web/static /app/web/static
COPY config.example.yaml LICENSE SECURITY.md /app/
COPY mcp-servers /app/mcp-servers
COPY roles /opt/cyberstrike/seed/roles
COPY skills /opt/cyberstrike/seed/skills
COPY tools /opt/cyberstrike/seed/tools
COPY agents /opt/cyberstrike/seed/agents
COPY knowledge_base /opt/cyberstrike/seed/knowledge_base
COPY docker/entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY docker/healthcheck.sh /usr/local/bin/docker-healthcheck.sh

RUN chmod +x /usr/local/bin/cyberstrike-ai /usr/local/bin/docker-entrypoint.sh /usr/local/bin/docker-healthcheck.sh && \
    ln -sfn /usr/local/bin/cyberstrike-ai /app/cyberstrike-ai && \
    mkdir -p /app/config /app/data /app/chat_uploads /app/log /app/tmp \
             /app/roles /app/skills /app/tools /app/agents /app/knowledge_base && \
    cp -a /opt/cyberstrike/seed/. /app/

EXPOSE 8080 8081
VOLUME ["/app/config", "/app/data", "/app/chat_uploads", "/app/log", "/app/tmp"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD ["/usr/local/bin/docker-healthcheck.sh"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD []

# ------------------------------------------------------------------------------
# Default target -> slim
# ------------------------------------------------------------------------------
FROM slim AS release
