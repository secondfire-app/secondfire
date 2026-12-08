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

const dbManifest = "COPY --chmod=755 packages/db/package.json packages/db/";
replaceLine(
  dbManifest,
  [
    dbManifest,
    ...["apps/koala-pilot", "packages/koala-brand", "packages/koala-pilot"].map(
      (dir) => `COPY --chmod=755 ${dir}/package.json ${dir}/`,
    ),
  ].join("\n"),
);
const generate = "RUN pnpm --filter @rakazo/db generate";
replaceLine(
  generate,
  `RUN cp -R packages/koala-pilot/migrations/. packages/db/prisma/migrations/\n${generate}`,
);
const webBuild = "RAKAZO_ALLOW_DEV_SECRETS=1 pnpm --filter @rakazo/web build";
replaceLine(`RUN ${webBuild}`, `RUN . apps/koala-pilot/deployment.sh && ${webBuild}`);

process.stdout.write(dockerfile);
