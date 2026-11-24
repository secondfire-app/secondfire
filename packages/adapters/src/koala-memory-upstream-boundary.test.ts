import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { koalaRuleFact } from "./koala-check-rule.js";
import { editMemory } from "./memory/memory-tools.js";
import { userTurnInstructions } from "./runs/assembly/run-instructions.prompt.js";
import { selectBuiltinToolsForRun } from "./runs/tools/run-tool-selection.js";
import { parametersFor } from "./runtime/pi/tools/pi-runtime-tool-parameters.js";

describe("Koala memory boundary after upstream updates", () => {
  it.each([false, true])("offers only single-fact memory edits (shared: %s)", (shared) => {
    const tools = selectBuiltinToolsForRun({
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
      koalaUseSharedCompany: shared,
    } as Parameters<typeof selectBuiltinToolsForRun>[0]);
    const remember = tools.find((tool) => tool.name === "remember")!;
    for (const schema of [remember.inputSchema, parametersFor(remember)]) {
      const json = JSON.stringify(schema);
      expect(json).not.toMatch(/"(?:operations|until)"\s*:/);
      expect(schema).toHaveProperty("properties.content.type", "string");
      expect(schema).toHaveProperty("properties.old_text.type", "string");
    }
  });

  it("does not tell the model to save incidental facts on its own", () => {
    const prompt = userTurnInstructions({
      botInstructions: "",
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
    }).join("\n");
    // Review any new memory directive instead of inheriting upstream's proactive saves.
    expect(prompt.match(/[^.\n]*\bremember\b[^.\n]*\./g)?.map((line) => line.trim())).toEqual([
      "Use remember for durable facts: one short dated line each, and when a saved fact changes replace its entry with old_text instead of adding another.",
    ]);
  });

  // Koala fork, memoria: lo scrittore unico (24/11/2026): where the memory has its writer the
  // agent is told not to save anything by itself; the one sentence above is not there at all.
  it("tells the model to leave the memory to its writer where the space has one", () => {
    const tools = (koalaMemoryWriter: boolean) =>
      selectBuiltinToolsForRun({
        graphicalToolsAllowed: false,
        groupId: null,
        trigger: "user",
        semanticMemoryEnabled: false,
        messagingChannelRun: false,
        koalaMemoryWriter,
      } as Parameters<typeof selectBuiltinToolsForRun>[0]).map((tool) => tool.name);
    expect(tools(true)).not.toContain("remember");
    expect(tools(true)).not.toContain("save_shared_memory");
    expect(tools(true)).toContain("nota_per_la_memoria");
    expect(tools(false)).toContain("remember");
    expect(tools(false)).not.toContain("nota_per_la_memoria");
    const prompt = userTurnInstructions({
      botInstructions: "",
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
      koalaMemoryWriter: true,
    }).join("\n");
    expect(prompt.match(/[^.\n]*\bremember\b[^.\n]*\./g)).toBeNull();
    expect(prompt).toContain("leave one line with nota_per_la_memoria");
  });

  it("keeps every Koala editMemory caller on the string overload", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const found: Record<string, string[]> = {};
    for (const file of globSync("{packages,apps}/*/src/**/*.{ts,tsx}", { cwd: root })) {
      if (/\.(test|spec|test-support)\./.test(file)) continue;
      // The shared implementation retains upstream's overload; product callers must not use it.
      if (file === "packages/adapters/src/memory/memory-tools.ts") continue;
      const code = readFileSync(join(root, file), "utf8");
      if (!code.includes("editMemory")) continue;
      expect(code, file).toMatch(/import \{ editMemory \} from/);
      const calls = [...code.matchAll(/\beditMemory\s*\(/g)];
      // Any extra reference (including an alias) must be reviewed with its calling path.
      expect(code.match(/\beditMemory\b/g)?.length, file).toBe(calls.length + 1);
      const checked = [
        ...code.matchAll(
          /\beditMemory\s*\(\s*[^,]+,\s*(String\(args\.content \?\? ""\)|fact)\s*[,)]/g,
        ),
      ];
      expect(checked.length, file).toBe(calls.length);
      found[file] = checked.map((match) => match[1]!);
      if (found[file].includes("fact")) {
        // A variable cannot silently change into an operations array either.
        expect(code).toMatch(/fact: string|const fact = next === null \? "" : koalaRuleFact\(/);
      }
    }
    expect(found).toEqual({
      "packages/adapters/src/koala-check-rule.ts": ["fact"],
      "packages/adapters/src/koala-check-trial.ts": ["fact"],
      "packages/adapters/src/koala-memory-room.ts": ["fact"],
      "packages/adapters/src/koala-use-memory-edit.ts": ['String(args.content ?? "")'],
      "packages/adapters/src/koala-use-publication.ts": ['String(args.content ?? "")'],
    });
    expect(typeof koalaRuleFact("Regola", "Persona", new Date("2026-11-24"), "UTC")).toBe("string");
    // Unlike upstream's operations overload, an ambiguous replacement is refused.
    expect(editMemory("Fatto\nFatto\n", "Nuovo", "Fatto")).toHaveProperty("error");
  });
});
