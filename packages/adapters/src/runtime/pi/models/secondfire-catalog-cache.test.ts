import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  CatalogPackageCache,
  DEFAULT_CATALOG_CACHE_LIMITS,
  defaultCatalogCacheDir,
} from "./secondfire-catalog-cache.js";
import {
  catalogProcess,
  claudeOpus6,
  createCryptoAuthority,
  grok5,
  validAnthropicCard,
} from "./secondfire-dynamic-catalog.test-support.js";

const authority = createCryptoAuthority();
const opus6 = ["anthropic", "claude-opus-6-0"] as const;
const sonnet6 = {
  "chat:claude-sonnet-6-0": validAnthropicCard("claude-sonnet-6-0", "Claude Sonnet 6.0"),
};
const release = { version: "1.12.0", anthropic: claudeOpus6, xai: grok5 };

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "secondfire-catalog-"));
  dir = path.join(root, "secondfire-model-catalog");
});
afterEach(() => rm(root, { recursive: true, force: true }));

type Releases = Parameters<typeof catalogProcess>[1];
const onDisk = (releases: Releases, limits = DEFAULT_CATALOG_CACHE_LIMITS) =>
  catalogProcess(authority, releases, { cache: () => new CatalogPackageCache(dir, limits) });
/** A restarted process that cannot reach npm. */
const offline = () =>
  catalogProcess(authority, [], {
    cache: () => new CatalogPackageCache(dir),
    fetchImpl: async () => {
      throw new Error("npm is unreachable");
    },
  }).store;
const file = (version: string) => path.join(dir, `pi-ai-${version}.json`);

it("keeps its folder beside the bot homes on the data volume", () => {
  expect(defaultCatalogCacheDir({ DATA_DIR: "/data" })).toBe("/data/secondfire-model-catalog");
});

it("keeps the models across a restart while npm is unreachable", async () => {
  await onDisk([release]).store.refresh();
  const restarted = offline();
  expect((await restarted.refresh()).status).toBe("failed");
  expect(restarted.isDynamicModel(...opus6)).toBe(true);
  expect(restarted.isDynamicModel("xai", "grok-5-0")).toBe(true);
  expect(restarted.activeVersion).toBe("1.12.0");
});

it("finds a model another process saved without asking npm", async () => {
  const worker = onDisk([]);
  expect(await worker.store.ensureModel("anthropic", "claude-unknown")).toBe(false);
  const asked = worker.requests.length;
  await onDisk([release]).store.refresh();
  expect(await worker.store.ensureModel(...opus6)).toBe(true);
  expect(worker.requests).toHaveLength(asked);
});

it("keeps a model that a later release dropped, also after a restart", async () => {
  await onDisk([release]).store.refresh();
  const later = onDisk([release, { version: "1.13.0", anthropic: sonnet6 }]).store;
  expect(await later.refresh()).toMatchObject({ status: "updated", version: "1.13.0" });
  const restarted = offline();
  await restarted.refresh();
  for (const store of [later, restarted]) {
    expect(store.isDynamicModel(...opus6)).toBe(true);
    expect(store.isDynamicModel("anthropic", "claude-sonnet-6-0")).toBe(true);
  }
});

it("writes private files and leaves no temporary one", async () => {
  await onDisk([release]).store.refresh();
  expect(await readdir(dir)).toEqual(["pi-ai-1.12.0.json"]);
  expect((await stat(dir)).mode & 0o777).toBe(0o700);
  expect((await stat(file("1.12.0"))).mode & 0o777).toBe(0o600);
});

/** Each case damages the saved release in a way a trusting reader would accept. */
const damage: Array<[string, () => Promise<unknown>]> = [
  [
    "cut short",
    async () => writeFile(file("1.12.0"), (await readFile(file("1.12.0"))).subarray(0, 900)),
  ],
  [
    "given another archive",
    async () => {
      const saved = JSON.parse(await readFile(file("1.12.0"), "utf8"));
      const forged = createCryptoAuthority();
      const other = catalogProcess(forged, [{ version: "1.12.0", anthropic: claudeOpus6 }], {
        cache: () => new CatalogPackageCache(path.join(root, "forged")),
      });
      await other.store.refresh();
      const { tarball } = JSON.parse(
        await readFile(path.join(root, "forged", "pi-ai-1.12.0.json"), "utf8"),
      );
      await writeFile(file("1.12.0"), JSON.stringify({ ...saved, tarball }));
    },
  ],
  [
    "signed by someone else",
    async () => {
      const other = catalogProcess(createCryptoAuthority(), [release], {
        cache: () => new CatalogPackageCache(dir),
      });
      await rm(file("1.12.0"));
      await other.store.refresh();
    },
  ],
  [
    "replaced by a link",
    async () => {
      await writeFile(path.join(root, "elsewhere.json"), await readFile(file("1.12.0")));
      await rm(file("1.12.0"));
      await symlink(path.join(root, "elsewhere.json"), file("1.12.0"));
    },
  ],
  [
    "padded past the size limit",
    async () => {
      const saved = await readFile(file("1.12.0"), "utf8");
      await writeFile(
        file("1.12.0"),
        saved + " ".repeat(DEFAULT_CATALOG_CACHE_LIMITS.maxFileBytes),
      );
    },
  ],
  [
    "replaced by a folder",
    async () => {
      await rm(file("1.12.0"));
      await mkdir(file("1.12.0"));
    },
  ],
  [
    "renamed to a newer version",
    async () => {
      await writeFile(file("1.99.0"), await readFile(file("1.12.0")));
      await rm(file("1.12.0"));
    },
  ],
  ["deleted", async () => rm(dir, { recursive: true })],
];

it.each(damage)("ignores a saved release that was %s and asks npm again", async (_case, harm) => {
  await onDisk([release]).store.refresh();
  await harm();
  const restarted = offline();
  await restarted.refresh();
  expect(restarted.isDynamicModel(...opus6)).toBe(false);
  expect(restarted.activeVersion).toBe("1.11.0");
  const online = onDisk([release]).store;
  expect((await online.refresh()).status).toBe("updated");
  expect(online.isDynamicModel(...opus6)).toBe(true);
});

it("still publishes the models when the folder cannot be written", async () => {
  await writeFile(dir, "not a folder");
  const { store } = onDisk([release]);
  expect((await store.refresh()).status).toBe("updated");
  expect(store.isDynamicModel(...opus6)).toBe(true);
});

it("ignores a saved release of another major version", async () => {
  await catalogProcess(authority, [{ ...release, version: "2.1.0" }], {
    installedVersion: "2.0.0",
    cache: () => new CatalogPackageCache(dir),
  }).store.refresh();
  expect(await readdir(dir)).toEqual(["pi-ai-2.1.0.json"]);
  const restarted = offline();
  await restarted.refresh();
  expect(restarted.isDynamicModel(...opus6)).toBe(false);
});

it("drops a release once a newer one describes all its models", async () => {
  await onDisk([release]).store.refresh();
  await onDisk([{ ...release, version: "1.13.0" }]).store.refresh();
  expect(await readdir(dir)).toEqual(["pi-ai-1.13.0.json"]);
});

/** Saves releases 1.12 to 1.15, each alone in describing one model. */
async function saveFour(limits: typeof DEFAULT_CATALOG_CACHE_LIMITS) {
  for (const minor of [12, 13, 14, 15]) {
    const id = `claude-only-in-${minor}`;
    await onDisk(
      [{ version: `1.${minor}.0`, anthropic: { [`chat:${id}`]: validAnthropicCard(id, id) } }],
      limits,
    ).store.refresh();
  }
  return (await readdir(dir)).sort();
}

it("keeps only the newest releases past the count limit", async () => {
  expect(await saveFour({ ...DEFAULT_CATALOG_CACHE_LIMITS, maxPackages: 2 })).toEqual([
    "pi-ai-1.14.0.json",
    "pi-ai-1.15.0.json",
  ]);
});

it("keeps only the newest releases past the space limit", async () => {
  await onDisk([release]).store.refresh();
  const { size } = await stat(file("1.12.0"));
  await rm(dir, { recursive: true });
  expect(
    await saveFour({ ...DEFAULT_CATALOG_CACHE_LIMITS, maxTotalBytes: Math.floor(size * 2.5) }),
  ).toEqual(["pi-ai-1.14.0.json", "pi-ai-1.15.0.json"]);
});

/** Files that only claim to be releases newer than every real one. */
async function plantFakes(count: number) {
  const names = Array.from({ length: count }, (_, index) => `pi-ai-1.${900 + index}.0.json`);
  await Promise.all(names.map((name) => writeFile(path.join(dir, name), "{}")));
}

it("finds a real release behind fake newer ones, and keeps it when another arrives", async () => {
  await onDisk([release]).store.refresh();
  await plantFakes(DEFAULT_CATALOG_CACHE_LIMITS.maxPackages + 1);
  const restarted = offline();
  await restarted.refresh();
  expect(restarted.isDynamicModel(...opus6)).toBe(true);
  expect(restarted.activeVersion).toBe("1.12.0");
  await onDisk([release, { version: "1.13.0", anthropic: sonnet6 }]).store.refresh();
  expect((await readdir(dir)).sort()).toEqual(["pi-ai-1.12.0.json", "pi-ai-1.13.0.json"]);
});

it("reads a bounded number of files at a time and never drops one it has not read", async () => {
  await onDisk([release]).store.refresh();
  await plantFakes(DEFAULT_CATALOG_CACHE_LIMITS.maxReads + 10);
  const cache = new CatalogPackageCache(dir);
  const unusable: string[] = [];
  const found: string[] = [];
  const readNew = () =>
    cache.readNew(
      () => true,
      async ({ version }) => found.push(version),
      (name) => unusable.push(name),
    );
  await readNew();
  expect(unusable).toHaveLength(DEFAULT_CATALOG_CACHE_LIMITS.maxReads);
  expect(found).toEqual([]);
  const saved = JSON.parse(await readFile(file("1.12.0"), "utf8"));
  await cache.save(
    { ...saved, version: "1.13.0", tarball: Buffer.from(saved.tarball, "base64") },
    () => false,
  );
  expect(await readdir(dir)).toHaveLength(12);
  await readNew();
  expect(found).toEqual(["1.12.0"]);
});

it("clears a temporary file left by a killed process, but not one being written", async () => {
  await mkdir(dir);
  await writeFile(path.join(dir, ".pi-ai-1.12.0-old.tmp"), "");
  await writeFile(path.join(dir, ".pi-ai-1.12.0-new.tmp"), "");
  await utimes(path.join(dir, ".pi-ai-1.12.0-old.tmp"), 0, 0);
  await onDisk([release]).store.refresh();
  expect((await readdir(dir)).sort()).toEqual([".pi-ai-1.12.0-new.tmp", "pi-ai-1.12.0.json"]);
});
