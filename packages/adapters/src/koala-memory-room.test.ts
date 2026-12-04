import { BOT_MEMORY_MAX_BYTES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  KOALA_MEMORY_ARCHIVE_PATH,
  KOALA_MEMORY_HARD_BYTES,
  koalaMemoryEdit,
} from "./koala-memory-room.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): with the memory full the save
 * failed («Memory is full (4096 bytes)»), and a slightly different old_text failed too, so the
 * agent forgot and asked again what the owner had already said.
 */
describe("koalaMemoryEdit", () => {
  it("holds 16 KB, enough for a project's decisions", () => {
    expect(BOT_MEMORY_MAX_BYTES).toBe(16 * 1024);
  });

  it("does not save again a fact an entry already states, whatever its date, quotes or case", () => {
    const existing = "# Luca\n\n2026-11-20: Il cliente «Bianchi» paga a 30 giorni.\n";
    for (const fact of [
      "il cliente Bianchi paga a 30 giorni",
      '- 2026-11-23: Il cliente "Bianchi" paga a 30 giorni.',
      "23/11/2026: Il cliente Bianchi paga a 30 giorni.",
    ])
      expect(koalaMemoryEdit(existing, fact)).toEqual({ content: existing, alreadySaved: [fact] });
    // Another value is another fact: it is saved, and the agent replaces the old one with old_text.
    expect(koalaMemoryEdit(existing, "2026-11-23: Il cliente Bianchi paga a 60 giorni.")).toEqual({
      content: `${existing}2026-11-23: Il cliente Bianchi paga a 60 giorni.\n`,
    });
    expect(
      koalaMemoryEdit(
        existing,
        "2026-11-23: Il cliente Bianchi paga a 60 giorni.",
        "Bianchi» paga a 30 giorni",
      ),
    ).toEqual({ content: "# Luca\n\n2026-11-23: Il cliente Bianchi paga a 60 giorni.\n" });
  });

  it("saves a fact past the cap and asks the agent to remove duplicates by itself", () => {
    const full = `${"- vecchio fatto\n".repeat(Math.ceil(BOT_MEMORY_MAX_BYTES / 16))}`;
    const edit = koalaMemoryEdit(full, "- Matteo vuole un livello alla Apple.");
    expect(edit).toMatchObject({ content: expect.stringContaining("livello alla Apple") });
    expect("error" in edit).toBe(false);
    if ("error" in edit) return;
    expect(edit.archive).toBeUndefined();
    // Memoria pulita: duplicates and superseded entries go, the rest becomes one dated fact a line.
    expect(edit.consolidate).toContain("togli i doppioni e le voci superate");
    expect(edit.consolidate).toContain("un fatto per riga, con la data");
    expect(edit.consolidate).not.toMatch(/chiedi|ask the/i);
  });

  it("moves the oldest entries to the archive instead of failing past the hard bound", () => {
    const line = (index: number) =>
      `- fatto numero ${String(index).padStart(5, "0")} ${"x".repeat(80)}`;
    const lines = Array.from({ length: Math.ceil(KOALA_MEMORY_HARD_BYTES / 100) + 5 }, (_, i) =>
      line(i),
    );
    const edit = koalaMemoryEdit(`${lines.join("\n")}\n`, "- fatto nuovo");
    if ("error" in edit) throw new Error(edit.error);
    expect(Buffer.byteLength(edit.content)).toBeLessThanOrEqual(BOT_MEMORY_MAX_BYTES);
    expect(edit.content).toContain("- fatto nuovo");
    expect(edit.content).toContain(line(lines.length - 1));
    expect(edit.archive?.path).toBe(KOALA_MEMORY_ARCHIVE_PATH);
    expect(edit.archive?.added).toContain(line(0));
    // Nothing is lost: every old line is either kept or archived.
    for (const old of lines)
      expect(edit.content.includes(old) || edit.archive!.added.includes(old)).toBe(true);
  });

  it("finds an entry quoted with other spaces, quotes or the Johnny note", () => {
    const memory =
      "# Memoria\n- Il brief «alla Apple» è approvato  (insegnato da Johnny il 21/11/2026)\n- Logo: koala geometrico.\n";
    const edit = koalaMemoryEdit(
      memory,
      "- Il brief alla Apple è approvato e chiuso.",
      'Il brief "alla Apple" è approvato',
    );
    expect(edit).toEqual({
      content:
        "# Memoria\n- Il brief alla Apple è approvato e chiuso.\n- Logo: koala geometrico.\n",
    });
  });

  it("still refuses an old_text that matches nothing or more than one entry", () => {
    const memory = "- uno\n- due\n";
    expect(koalaMemoryEdit(memory, "x", "tre")).toMatchObject({ error: expect.any(String) });
    expect(koalaMemoryEdit(memory, "x", "- ")).toMatchObject({ error: expect.any(String) });
  });
});

describe("remember with the memory full", () => {
  function rememberWith(content: string, args: Record<string, unknown>) {
    const commits: Array<{ path: string; content: string }> = [];
    const ctx = {
      deps: {
        koalaJohnnyEnabled: false,
        memory: {
          read: async (request: { path: string }) => ({
            documents:
              request.path === "MEMORY.md" ? [{ path: "MEMORY.md", content, revision: 3 }] : [],
          }),
          commit: async (request: { path: string; content: string }) => {
            commits.push({ path: request.path, content: request.content });
            return { path: request.path, revision: 4 };
          },
        },
      },
      runId: "run-1",
      bot: { id: "bot-1" },
      thread: { id: "thread-1" },
      run: { sourceMessageId: null },
      context: { operationId: "op-1" },
    } as unknown as RunContext;
    const call = { name: "remember", args, finish: (value: unknown) => value };
    return { commits, result: memoryTools.remember!(ctx, call as unknown as ToolCall) };
  }

  it("saves what the person said instead of failing", async () => {
    const full = `${"- decisione già presa\n".repeat(Math.ceil(BOT_MEMORY_MAX_BYTES / 22))}`;
    const { commits, result } = rememberWith(full, { content: "- Palette scelta: Salvia." });
    await expect(result).resolves.toMatchObject({ ok: true, consolidate: expect.any(String) });
    expect(commits.at(-1)?.content).toContain("Palette scelta: Salvia.");
  });
});

describe("the answer of a save past the cap", () => {
  it("stays small enough to reach the agent whole", () => {
    const full = `${"- una decisione già presa e da non perdere\n".repeat(Math.ceil(BOT_MEMORY_MAX_BYTES / 43))}`;
    const edit = koalaMemoryEdit(full, "- un fatto nuovo");
    if ("error" in edit) throw new Error(edit.error);
    expect(Buffer.byteLength(JSON.stringify(edit.entries))).toBeLessThan(4_000);
    expect(edit.entriesOmitted).toBeGreaterThan(0);
    expect(edit.entries?.[0]).toBe("- una decisione già presa e da non perdere");
  });
});
