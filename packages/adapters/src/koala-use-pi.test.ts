import { expect, it } from "vitest";
import { parametersFor } from "./runtime/pi/tools/pi-runtime-tool-parameters.js";
import { toAgentTools } from "./runtime/pi/tools/pi-runtime-tools.js";
import { builtinAgentTools } from "./tools/builtin.tool-definition.js";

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
