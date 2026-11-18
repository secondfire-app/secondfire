import { BOT_MEMORY_MAX_BYTES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { parametersFor } from "./runtime/pi/tools/pi-runtime-tool-parameters.js";
import { selectBuiltinToolsForRun } from "./runs/tools/run-tool-selection.js";

describe("Koala review: solo companies", () => {
  const select = (shared: boolean) =>
    selectBuiltinToolsForRun({
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
      koalaUseSharedCompany: shared,
    } as Parameters<typeof selectBuiltinToolsForRun>[0]);
  it("does not offer promotion or a publication argument to one person", () => {
    const tools = select(false);
    expect(tools.map((tool) => tool.name)).not.toContain("koala_make_common");
    expect(tools.find((tool) => tool.name === "remember")!.inputSchema).not.toHaveProperty(
      "properties.make_common",
    );
  });
  it("preserves the original remember description and parameters on both tool protocols", () => {
    const original = {
      name: "remember",
      description: `Save one short new fact to your memory, one call per fact. To change or drop a fact, pass old_text from its entry with new or empty content. Holds ${BOT_MEMORY_MAX_BYTES / 1024} KB.`,
      inputSchema: {
        type: "object",
        properties: { content: { type: "string" }, old_text: { type: "string" } },
        required: ["content"],
      },
    };
    const remember = select(false).find((tool) => tool.name === "remember")!;
    expect.soft(remember).toEqual(original);
    expect(JSON.parse(JSON.stringify(parametersFor(remember)))).toEqual(
      JSON.parse(JSON.stringify(parametersFor(original))),
    );
  });
  it("keeps shared-company definitions intact after selecting solo tools", () => {
    select(false);
    const tools = select(true);
    expect(tools.map((tool) => tool.name)).toContain("koala_make_common");
    expect(tools.find((tool) => tool.name === "remember")!.inputSchema).toHaveProperty(
      "properties.make_common",
    );
  });
});
