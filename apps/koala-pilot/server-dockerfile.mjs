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

const generate = "RUN pnpm --filter @rakazo/db generate";
replaceLine(
  generate,
  `RUN cp -R packages/koala-pilot/migrations/. packages/db/prisma/migrations/\n${generate}`,
);
const webBuild = "RAKAZO_ALLOW_DEV_SECRETS=1 pnpm --filter @rakazo/web build";
replaceLine(`RUN ${webBuild}`, `RUN . apps/koala-pilot/deployment.sh && ${webBuild}`);

process.stdout.write(dockerfile);
