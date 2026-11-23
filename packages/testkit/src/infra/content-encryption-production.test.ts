import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const apiRoot = path.join(repoRoot, "apps/api");

it("loads the source content-encryption CLI with only production workspace dependencies", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "koala-content-cli-"));
  try {
    const guard = path.join(directory, "production-workspaces.mjs");
    // A development checkout has every workspace linked. Refuse links that pnpm --prod
    // would omit, while executing the real CLI and its transitive source imports.
    writeFileSync(
      guard,
      `import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = ${JSON.stringify(repoRoot)};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@rakazo/") && context.parentURL?.startsWith("file:")) {
      const dependency = specifier.split("/").slice(0, 2).join("/");
      let directory = path.dirname(fileURLToPath(context.parentURL));
      while (directory.startsWith(root + path.sep) || directory === root) {
        const manifest = path.join(directory, "package.json");
        if (existsSync(manifest)) {
          const owner = JSON.parse(readFileSync(manifest, "utf8"));
          if (owner.name !== dependency && !owner.dependencies?.[dependency] &&
              !owner.optionalDependencies?.[dependency]) {
            throw new Error(dependency + " is not a production dependency of " + owner.name);
          }
          break;
        }
        directory = path.dirname(directory);
      }
    }
    return nextResolve(specifier, context);
  }
});
`,
    );
    const emptyEnv = path.join(directory, "empty.env");
    writeFileSync(emptyEnv, "");
    const tsx = createRequire(path.join(apiRoot, "package.json")).resolve("tsx");
    const result = spawnSync(
      process.execPath,
      ["--import", guard, "--import", tsx, path.join(apiRoot, "src/cli/content-encryption.ts")],
      {
        cwd: directory,
        env: {
          PATH: process.env.PATH,
          NODE_ENV: "production",
          RAKAZO_ENV_FILE: emptyEnv,
          DATA_DIR: directory,
          RAKAZO_LIVE_MODEL_CATALOG: "off",
          DO_NOT_TRACK: "1",
          CHECKPOINT_DISABLE: "1",
        },
        encoding: "utf8",
        timeout: 20_000,
      },
    );
    expect(result.error).toBeUndefined();
    // No command and no database: reaching argument validation proves the imports loaded,
    // without running a migration or reading any application configuration or data.
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("Usage: content-encryption <command> [--dry-run]");
    expect(result.stderr).not.toContain("ERR_MODULE_NOT_FOUND");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
