import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../../../..");
const preset = "secondfire";
const runner = path.join(root, `apps/${preset}/renderer-build.mjs`);
const { rendererBuildEnv } = (await import(runner)) as {
  rendererBuildEnv: (preset: string, env: Record<string, string>) => Record<string, string>;
};
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

it("gives the native server's renderer the preset's image default but leaves the pilot to the server", () => {
  const env = rendererBuildEnv(read(`apps/${preset}/deployment.sh`), { PATH: "/bin" });
  expect(env).toEqual({ PATH: "/bin", VITE_DEFAULT_REMOTE_IMAGES: "off" });
});

it("builds the desktop renderer through Node, which every Windows shell can start", () => {
  const scripts = JSON.parse(read("apps/desktop/package.json")).scripts as Record<string, string>;
  expect(scripts["build:web"]).toBe(`node ../${preset}/renderer-build.mjs`);
  for (const name of ["pack", "pack:dir", "release"]) {
    expect(scripts[name]).toMatch(/^pnpm build:web && /);
  }
  expect(read(".github/workflows/release-desktop.yml")).toContain(
    `run: node apps/${preset}/renderer-build.mjs && pnpm --filter @secondfire/desktop build`,
  );
});
