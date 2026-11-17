import { describe, expect, it } from "vitest";
import { selectBuiltinToolsForRun } from "./run-tool-selection.js";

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
  it("keeps shared-company definitions intact after selecting solo tools", () => {
    select(false);
    const tools = select(true);
    expect(tools.map((tool) => tool.name)).toContain("koala_make_common");
    expect(tools.find((tool) => tool.name === "remember")!.inputSchema).toHaveProperty(
      "properties.make_common",
    );
  });
});
