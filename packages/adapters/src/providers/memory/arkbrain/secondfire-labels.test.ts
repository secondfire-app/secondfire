import { expect, it, vi } from "vitest";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { listDocuments } from "./arkbrain-documents.js";
import { startOrganizationMemorySync } from "./organization-memory-sync.js";
import { currentLabels, readBoth } from "./secondfire-labels.js";

it("reads every page of both indexes with the same scope and state", async () => {
  const client = (async (_method: string, path: string) => {
    const params = new URL(path, "https://example.test").searchParams;
    expect(params.get("scope_id")).toBe("office");
    expect(params.get("state")).toBe("review");
    const offset = Number(params.get("offset"));
    const start = params.get("labels") === "koala-entry" ? 0 : 50;
    return Array.from({ length: 51 }, (_, i) => ({ id: String(start + i) })).slice(
      offset,
      offset + 50,
    );
  }) as ArkbrainClient;
  const rows = await listDocuments(
    client,
    {
      scope_id: "office",
      state: "review",
      label: "secondfire-entry",
    },
    async (rows) => expect(rows).toHaveLength(102),
  );
  expect(rows).toHaveLength(101);
  expect(new Set(rows.map((row) => row.id)).size).toBe(101);
});

it("ranks across generations, keeping the best match per id before trimming", async () => {
  const labels = ["secondfire-note-bot:bot", "secondfire-note-scope:bot"];
  const previous = ["koala-note-bot:bot", "koala-note-scope:bot"];
  const hits = await readBoth(
    labels,
    async (names) => {
      if (names[0] === labels[0]) {
        expect(names).toEqual(labels);
        return [
          { id: "a", score: 3 },
          { id: "b", score: 2 },
        ];
      }
      expect(names).toEqual(previous);
      return [
        { id: "b", score: 5 },
        { id: "c", score: 1 },
      ];
    },
    async (rows) => expect(rows).toHaveLength(4),
    { score: (row) => row.score, limit: 2 },
  );
  expect(hits).toEqual([
    { id: "b", score: 5 },
    { id: "a", score: 3 },
  ]);
  expect(currentLabels([...previous, ...labels, "koala-notebook"])).toEqual([
    ...labels,
    "koala-notebook",
  ]);
});

it("resumes pending memory work on either sync topic", async () => {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  const realtime = new InMemoryRealtimeFanout();
  const query = vi.fn(async () => []);
  try {
    await startOrganizationMemorySync({ prisma: { $queryRaw: query } } as never, realtime);
    const previousTopic = "koala.memory.sync";
    await realtime.publish(previousTopic, "");
    await realtime.publish("secondfire.memory.sync", "");
    expect(query).toHaveBeenCalledTimes(2);
    query.mockClear();
    await Promise.all([
      realtime.publish("secondfire.memory.sync", "demo"),
      realtime.publish(previousTopic, "demo"),
    ]);
    // One lease attempt for the pair, even when another process holds it.
    expect(query).toHaveBeenCalledTimes(1);
  } finally {
    await realtime.close();
    vi.unstubAllEnvs();
  }
});
