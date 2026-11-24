import { describe, expect, it } from "vitest";
import { userTurnInstructions } from "./runs/assembly/run-instructions.prompt.js";
import { selectBuiltinToolsForRun } from "./runs/tools/run-tool-selection.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026). With the space's switch off an
 * agent is offered exactly the tools it had and reads exactly the instructions it read: nothing of
 * the writer reaches a turn.
 */
type Options = Parameters<typeof selectBuiltinToolsForRun>[0];
const TURNS: Array<Partial<Options>> = [
  { trigger: "user", groupId: null },
  { trigger: "user", groupId: "group", koalaUseSharedCompany: true },
  { trigger: "routine", groupId: null, semanticMemoryEnabled: true },
  { trigger: "webhook", groupId: null, messagingChannelRun: true },
  { trigger: "user", groupId: null, koalaUseSharedCompany: true, semanticMemoryEnabled: true },
];
const options = (turn: Partial<Options>, more: Partial<Options> = {}) =>
  ({
    graphicalToolsAllowed: false,
    semanticMemoryEnabled: false,
    messagingChannelRun: false,
    ...turn,
    ...more,
  }) as Options;
const instructions = (koalaMemoryWriter?: boolean) =>
  userTurnInstructions({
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
    ...(koalaMemoryWriter === undefined ? {} : { koalaMemoryWriter }),
  });

describe("Koala memory writer off", () => {
  it.each(TURNS)("offers a turn the tools it had before (%o)", (turn) => {
    const before = selectBuiltinToolsForRun(options(turn));
    const off = selectBuiltinToolsForRun(options(turn, { koalaMemoryWriter: false }));
    expect(off).toEqual(before);
    expect(before.map((tool) => tool.name)).not.toContain("nota_per_la_memoria");
  });

  it("tells a turn what it told before", () => {
    expect(instructions(false)).toEqual(instructions());
    expect(instructions().join("\n")).not.toContain("nota_per_la_memoria");
  });

  it.each(TURNS)("with the switch on changes the memory tools and nothing else (%o)", (turn) => {
    const before = selectBuiltinToolsForRun(options(turn)).map((tool) => tool.name);
    const on = selectBuiltinToolsForRun(options(turn, { koalaMemoryWriter: true })).map(
      (tool) => tool.name,
    );
    const gone = before.filter((name) => !on.includes(name));
    const added = on.filter((name) => !before.includes(name));
    for (const name of gone)
      expect(["remember", "save_shared_memory", "save_memory", "forget_memory"]).toContain(name);
    // A turn that was never offered the memory tools (a messaging channel) gets no note either.
    expect(added).toEqual(before.includes("remember") ? ["nota_per_la_memoria"] : []);
    for (const name of ["remember", "save_shared_memory", "save_memory", "forget_memory"])
      expect(on).not.toContain(name);
  });
});
