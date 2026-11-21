import { describe, expect, it, vi } from "vitest";
import {
  koalaNewsInstruction,
  koalaNewsReadDefinition,
  koalaNewsTools,
} from "./koala-news-tool.js";
import { userTurnInstructions } from "./runs/assembly/run-instructions.prompt.js";
import type { ToolHandler } from "./runs/tools/run-tool-gate.js";
import { ScriptedAgentRuntime } from "./runtime/scripted-runtime.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): every agent knows what changed in Koala. Its context
 * lists the entries of the last 7 days, title and short line; read_news gives the full text.
 */
const entries = [
  {
    id: "n-2",
    publishedAt: new Date("2026-11-21T10:00:00Z"),
    title: "Team di agenti",
    summary: "Un reparto di agenti con un capo",
  },
  {
    id: "n-1",
    publishedAt: new Date("2026-11-20T09:00:00Z"),
    title: "Chat condivisa",
    summary: "Una chat che vedono anche i colleghi",
  },
];

const parts = {
  botInstructions: "Assistente",
  groupContext: undefined,
  messagingContext: undefined,
  redactedMemoryContext: undefined,
  redactedScratchpadContext: undefined,
  hasHistoricalContext: false,
  computerInstruction: "",
  pageBrowserAllowed: false,
  workspaceInstruction: "",
  agentEnvironmentInstruction: undefined,
  botDirectory: undefined,
  pluginLine: undefined,
  agentSkillsLine: undefined,
  taughtSkillsLine: undefined,
  replyGuidance: "",
};

describe("the news in every agent's context", () => {
  it("lists the recent entries one per line, with where the full text is", () => {
    const block = koalaNewsInstruction(entries, true) ?? "";
    expect(block).toContain("Novità di Koala degli ultimi 7 giorni");
    expect(block).toContain("- 21/11 · Team di agenti: Un reparto di agenti con un capo (id n-2)");
    expect(block).toContain(
      "- 20/11 · Chat condivisa: Una chat che vedono anche i colleghi (id n-1)",
    );
    expect(block).toContain("chiama read_news");
    // Only titles and short lines: never the full text.
    expect(block.split("\n")).toHaveLength(4);
  });

  it("says nothing when the board has nothing recent, and no tool when read_news is off", () => {
    expect(koalaNewsInstruction([], true)).toBeUndefined();
    const block = koalaNewsInstruction(entries, false) ?? "";
    expect(block).not.toContain("read_news");
    expect(block).toContain("pagina «Novità»");
  });

  it("reaches the system instructions of the turn", () => {
    const block = koalaNewsInstruction(entries, true);
    const instructions = userTurnInstructions({ ...parts, koalaNewsContext: block }).join("\n\n");
    expect(instructions).toContain("Team di agenti: Un reparto di agenti con un capo");
    expect(userTurnInstructions(parts).join("\n\n")).not.toContain("Novità di Koala");
  });
});

describe("read_news", () => {
  const rows = [
    {
      id: "n-2",
      key: "prova:team",
      publishedAt: new Date("2026-11-21T10:00:00Z"),
      title: "Team di agenti",
      summary: "Un reparto di agenti con un capo",
      text: "Per le persone e per gli agenti.",
      howTo: "«Crea un team Sito web».",
      images: [{ src: "/koala-novita/team.png", alt: "La sezione Team" }],
      read: false,
    },
  ];
  const run = async (args: Record<string, unknown>, found = rows) => {
    const queryRaw = vi.fn().mockResolvedValue(found);
    const finish = vi.fn((value: unknown) => value);
    const handler = koalaNewsTools.read_news as ToolHandler;
    const result = await handler(
      { deps: { prisma: { $queryRaw: queryRaw } } } as never,
      { args, finish } as never,
    );
    return { result, queryRaw };
  };

  it("is read only and gives the full text with «Come si usa»", async () => {
    expect(koalaNewsReadDefinition.readOnly).toBe(true);
    const { result } = await run({});
    expect(result).toEqual({
      entries: [
        {
          id: "n-2",
          date: "21/11",
          title: "Team di agenti",
          summary: "Un reparto di agenti con un capo",
          text: "Per le persone e per gli agenti.",
          howTo: "«Crea un team Sito web».",
          images: ["La sezione Team"],
        },
      ],
      note: undefined,
    });
  });

  it("says so when an id is unknown or nothing is recent", async () => {
    expect((await run({ id: "manca" }, [])).result).toEqual({
      error: "Nessuna voce con questo id.",
    });
    expect((await run({ days: 3 }, [])).result).toMatchObject({
      entries: [],
      note: "Nessuna novità negli ultimi 3 giorni.",
    });
  });
});

describe("the scripted runtime of the tests", () => {
  it("answers «che cosa c'è di nuovo in Koala» from its context, then reads the board", async () => {
    const runtime = new ScriptedAgentRuntime();
    const events = [];
    for await (const event of runtime.run({
      runId: "run-1",
      prompt: "Che cosa c'è di nuovo in Koala?",
      instructions: koalaNewsInstruction(entries, true) ?? "",
    } as never))
      events.push(event);
    expect(events).toContainEqual({
      type: "text",
      text: [
        "- 21/11 · Team di agenti: Un reparto di agenti con un capo (id n-2)",
        "- 20/11 · Chat condivisa: Una chat che vedono anche i colleghi (id n-1)",
      ].join("\n"),
    });
    expect(events).toContainEqual(expect.objectContaining({ type: "tool", name: "read_news" }));
  });
});
