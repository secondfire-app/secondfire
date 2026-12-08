FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5

WORKDIR /opt/protected-browser
COPY infra/sandboxes/protected-browser/package.json infra/sandboxes/protected-browser/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY infra/sandboxes/protected-browser/browser.mjs infra/sandboxes/protected-browser/egress.mjs ./

USER pwuser
ENTRYPOINT ["timeout", "--signal=KILL", "65s", "node", "browser.mjs"]
