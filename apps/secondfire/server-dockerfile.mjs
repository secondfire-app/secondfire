import { readFile } from "node:fs/promises";

// Keep the self-hosted runtime stages and adapt their workspace and build inputs.
let dockerfile = await readFile(new URL("../../infra/compose/Dockerfile", import.meta.url), "utf8");
function replaceLine(line, replacement) {
  const [before, after, ...extra] = dockerfile.split(`\n${line}\n`);
  if (after === undefined || extra.length > 0) {
    throw new Error(`Expected one line in the upstream Dockerfile: ${line}`);
  }
  dockerfile = `${before}\n${replacement}\n${after}`;
}

// The server and web builds are separate stages, and each one needs the preset.
const serverBuild =
  "RAKAZO_ALLOW_DEV_SECRETS=1 pnpm --parallel --filter @secondfire/api --filter @secondfire/worker build";
replaceLine(
  `RUN ${serverBuild}`,
  `RUN cp -R packages/secondfire/migrations/. packages/db/prisma/migrations/\nRUN . apps/secondfire/deployment.sh && ${serverBuild}`,
);
const webBuild = "RAKAZO_ALLOW_DEV_SECRETS=1 pnpm --filter @secondfire/web build";
replaceLine(`RUN ${webBuild}`, `RUN . apps/secondfire/deployment.sh && ${webBuild}`);

// The model runs beside the server worker. Never expose its socket to the browser.
const freefall = await readFile(
  new URL("../../infra/sandboxes/computer/secondfire-freefall/worker.Dockerfile", import.meta.url),
  "utf8",
);
replaceLine(
  "USER node",
  [
    "COPY --link --from=freefall-worker / /opt/secondfire-freefall/",
    // Where the nightly update keeps newer releases; a new volume takes over this owner.
    "RUN install -d -m 755 -o node -g node /var/lib/secondfire-freefall",
    "USER node",
  ].join("\n"),
);
process.stdout.write(`${freefall}\n${dockerfile}`);
