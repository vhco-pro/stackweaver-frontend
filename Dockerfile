FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder

# BUILD_ROOT controls where frontend source lives relative to the build context.
# - Distribution repo (context = frontend dir):  BUILD_ROOT=. (default)
# - Monorepo (context = repo root):              BUILD_ROOT=frontend
ARG BUILD_ROOT=.

WORKDIR /frontend

# Copy package files first for caching
COPY ${BUILD_ROOT}/package*.json ./
RUN npm ci --no-audit --no-fund

# The product image is built from the frontend alone: the public site and its docs are another
# image (#1143).
COPY ${BUILD_ROOT}/ .
# Stage nginx.conf + the security-headers snippet alongside the build output so
# the runtime stage can find them without needing the BUILD_ROOT arg (args don't
# carry across stages).
COPY ${BUILD_ROOT}/nginx.conf /frontend/nginx.conf
COPY ${BUILD_ROOT}/security-headers.conf /frontend/security-headers.conf
RUN node scripts/build-image.mjs

# Runtime stage - Chainguard nginx: zero CVEs, non-root by default
FROM cgr.dev/chainguard/nginx@sha256:97b5c79c72a8c954fae7fd2b02579cd6717d6a0e26550a7fa623cc0127c87d39

COPY --from=builder /frontend/dist /usr/share/nginx/html
COPY --from=builder /frontend/LICENSE /frontend/NOTICE /usr/share/licenses/stackweaver/
COPY --from=builder /frontend/src/assets/fonts/*-OFL.txt /usr/share/licenses/stackweaver/fonts/
# Chainguard nginx ships nginx.default.conf - overwrite it with our SPA config.
# The security-headers snippet lives OUTSIDE conf.d/ (the top-level nginx.conf
# does `include /etc/nginx/conf.d/*.conf`, so a snippet in conf.d/ would be
# double-loaded at http scope and via our explicit include). It is pulled in by
# absolute-path `include` directives in nginx.conf.
COPY --from=builder /frontend/nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=builder /frontend/security-headers.conf /etc/nginx/security-headers.conf
# The default settings (no base path) and the application's routes, from scripts/build-app-shell.mjs.
COPY --from=builder /frontend/.app-build/public-site-settings.conf /etc/nginx/public-site-settings.conf
COPY --from=builder /frontend/.app-build/app-routes.conf /etc/nginx/app-routes.conf

LABEL org.opencontainers.image.source="https://github.com/vhco-pro/stackweaver-frontend"
LABEL org.opencontainers.image.licenses="Apache-2.0"
LABEL org.opencontainers.image.description="Stackweaver Frontend - React SPA for the Stackweaver DevOps platform"

EXPOSE 8080
