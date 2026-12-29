# Build from the repository root. Only the verified runtime leaves this stage.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS freefall-build
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates
WORKDIR /build
COPY --chmod=644 apps/desktop/freefall/desktop.py apps/desktop/freefall/
COPY --chmod=644 infra/sandboxes/computer/secondfire-freefall/bridge.py \
    infra/sandboxes/computer/secondfire-freefall/continuous.py \
    infra/sandboxes/computer/secondfire-freefall/pilot_work.py \
    infra/sandboxes/computer/secondfire-freefall/stage.py \
    infra/sandboxes/computer/secondfire-freefall/release.py infra/sandboxes/computer/secondfire-freefall/
COPY --chmod=644 infra/sandboxes/computer/secondfire-freefall/tests/test_bridge.py \
    infra/sandboxes/computer/secondfire-freefall/tests/test_continuous.py \
    infra/sandboxes/computer/secondfire-freefall/tests/
ARG TARGETARCH
RUN case "$TARGETARCH" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) exit 1 ;; esac && \
    python3 -I -B apps/desktop/freefall/desktop.py /bundle "linux-$arch" --worker && \
    chmod -R a+rX /bundle

FROM scratch AS freefall-worker
COPY --from=freefall-build /bundle/ /
