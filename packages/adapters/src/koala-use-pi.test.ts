import { expect, it } from "vitest";
import { builtinAgentTools } from "./builtin.tool-definition.js";
import { parametersFor } from "./pi-runtime-tool-parameters.js";
import { toAgentTools } from "./pi-runtime-tools.js";

it("keeps the explicit publication request through Pi's schema and argument preparation", () => {
  const definition = builtinAgentTools.find((tool) => tool.name === "remember")!;
  const schema = JSON.parse(JSON.stringify(parametersFor(definition)));
  expect(schema.properties.make_common).toMatchObject({ type: "boolean" });
  const [tool] = toAgentTools([definition], {
    request: { runId: "invented", tools: [definition] },
  } as never);
  expect(
    tool!.prepareArguments!({ content: "Invented private fact", make_common: true }),
  ).toMatchObject({ make_common: true });
});
