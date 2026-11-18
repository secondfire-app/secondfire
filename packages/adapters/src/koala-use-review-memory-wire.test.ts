import { expect, it } from "vitest";
import { koalaUseCompanyDefinitions } from "./koala-use-definition.js";
import { parametersFor } from "./runtime/pi/tools/pi-runtime-tool-parameters.js";
import type { ToolHost } from "./runtime/pi/tools/pi-runtime-tools.js";
import { toAgentTools } from "./runtime/pi/tools/pi-runtime-tools.js";
import { builtinAgentTools } from "./tools/builtin.tool-definition.js";

const remember = builtinAgentTools.find((tool) => tool.name === "remember")!;
it("preserves the displayed memory handle, scope and read flag through Pi preparation", () => {
  const tool = toAgentTools([remember], {} as ToolHost)[0]!;
  const args = { path: "@chats/private/memory.md", scope: "user", read_only: true, content: "" };
  expect(tool.prepareArguments!(args)).toEqual(args);
  expect(JSON.parse(JSON.stringify(tool.parameters)).properties).toMatchObject({
    path: { type: "string" },
    scope: { enum: ["bot", "user"] },
    read_only: { type: "boolean" },
  });
});
it("does not reintroduce make_common into the single-person wire schema", () => {
  const single = koalaUseCompanyDefinitions([remember], false)[0]!;
  expect(JSON.parse(JSON.stringify(parametersFor(single))).properties).not.toHaveProperty(
    "make_common",
  );
});
