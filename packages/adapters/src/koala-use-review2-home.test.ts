import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { AgentHomeRecords, StoredHome } from "./storage/home-object-store.js";
import { ObjectAgentHomeStore } from "./storage/home-object-store.js";
import { MemoryObjectStorage } from "./storage/object-storage.test-support.js";

it("does not upload an unchanged home when the private folder never existed", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "koala-use-noop-home-"));
  const storage = new MemoryObjectStorage();
  let stored: StoredHome | undefined;
  const records: AgentHomeRecords = {
    load: async () => stored,
    create: async () =>
      (stored ??= {
        storageId: "invented",
        revision: null,
        key: { id: "invented", spaceId: "invented", version: 1, key: new Uint8Array(32) },
      }),
    advance: async (_home, storageId, from, to) => {
      if (!stored || stored.storageId !== storageId || stored.revision !== from) return false;
      stored.revision = to;
      return true;
    },
    revisions: async () =>
      new Map(
        stored ? [[stored.storageId, new Set(stored.revision ? [stored.revision] : [])]] : [],
      ),
    prune: async () => [],
    versions: async () => undefined,
    restore: async () => {
      throw new Error("This fixture has no earlier version");
    },
    kinds: async () => new Map([["home", "fake"]]),
  };
  const context = {
    spaceId: "invented",
    userId: "invented",
    operationId: "invented",
    traceId: "invented",
    signal: AbortSignal.timeout(30_000),
  };
  const home = new ObjectAgentHomeStore(directory, storage, records);
  try {
    await home.writeFile("home", "kept.txt", "common bytes", context);
    const previous = stored!.revision;
    const put = vi.spyOn(storage, "put");
    await home.koalaRemoveFiles("home", [".koala-use/chats/never-created"], context);
    expect.soft(put).not.toHaveBeenCalled();
    expect.soft(stored!.revision).toBe(previous);
    await home.writeFile("home", ".koala-use/chats/private/file.txt", "private", context);
    put.mockClear();
    await home.koalaRemoveFiles("home", [".koala-use/chats/private"], context);
    expect(put).toHaveBeenCalledOnce();
    expect(await home.readFile("home", "kept.txt", context)).toBe("common bytes");
    await expect(
      home.readFile("home", ".koala-use/chats/private/file.txt", context),
    ).rejects.toThrow();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
