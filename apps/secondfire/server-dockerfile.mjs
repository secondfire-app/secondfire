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

const generate = "RUN pnpm --filter @secondfire/db generate";
replaceLine(
  generate,
  `RUN cp -R packages/secondfire/migrations/. packages/db/prisma/migrations/\n${generate}`,
);
const build = "RAKAZO_ALLOW_DEV_SECRETS=1 pnpm --parallel \\";
replaceLine(`RUN ${build}`, `RUN . apps/secondfire/deployment.sh && ${build}`);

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
