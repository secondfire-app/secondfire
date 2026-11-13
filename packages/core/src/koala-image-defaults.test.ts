import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OFFICIAL_SERVER_IMAGE, OFFICIAL_UPDATER_IMAGE } from "./compose-update.js";

describe("Koala image defaults", () => {
  it("keeps build images on the local registry namespace", () => {
    expect(OFFICIAL_SERVER_IMAGE).toBe("localhost/koala-local/app");
    expect(OFFICIAL_UPDATER_IMAGE).toBe("localhost/koala-local/updater");
  });

  it.each([
    "packages/core/src/compose-update.ts",
    "infra/compose/docker-compose.yml",
    "infra/compose/docker-compose.images.yml",
    "infra/compose/docker-compose.prod.yml",
    "infra/compose/docker-compose.prod.docker.yml",
    "infra/compose/.env.images.example",
    "packages/adapters/src/kubernetes-sandbox.ts",
    "packages/adapters/src/incus-sandbox.ts",
  ])("has no implicit public registry in %s", (file) => {
    const source = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    expect(source).not.toMatch(/(?<!localhost\/)koala-local(?:["/])/);
    const references = [
      ...source.matchAll(/(?:PUBLISHED_IMAGE_REPO|DEFAULT_COMPUTER_IMAGE)\s*=\s*["']([^"']+)/g),
      ...(file.endsWith(".yml") ? source.matchAll(/^\s*image:\s+(?!\$)(\S+)/gm) : []),
      ...source.matchAll(/^\w*IMAGE=(\S+)/gm),
    ];
    for (const [, reference] of references) expect(reference).toMatch(/^localhost\//);
    for (const [, fallback] of source.matchAll(/\$\{(?:\w*IMAGE):-([^}]+)\}/g)) {
      expect(fallback).toMatch(/^localhost\//);
    }
  });
});
