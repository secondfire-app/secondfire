import { afterEach, expect, it, vi } from "vitest";
import { searchMemoryNotes } from "./memory-query.js";

afterEach(() => vi.unstubAllEnvs());

it.each(["local", "enclave", undefined] as const)(
  "keeps %s memory on keyword search even with a deployment embedding service",
  async (modelLocation) => {
    vi.stubEnv("RAKAZO_EMBEDDING_MODEL", "vector");
    vi.stubEnv("RAKAZO_EMBEDDING_BASE_URL", "http://localhost:11434/v1");
    const send = vi.fn(async () => Response.json({ data: [] }));
    const hits = await searchMemoryNotes(
      [{ scope: "member", path: "MEMORY.md", revision: 1, content: "Project A7\nOther note" }],
      "A7",
      (text) => text,
      { spaceId: "space", userId: "user", signal: new AbortController().signal, modelLocation },
      send,
    );
    expect(send).not.toHaveBeenCalled();
    expect(hits).toMatchObject([{ memory: "Project A7" }]);
  },
);
