import type { AgentImportPlan } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { agentImportSelection } from "./selection.js";

it("keeps key-looking text out of an export selection even if selected again", () => {
  const marked = {
    content: "A credential was detected in this item.",
    stock: false,
    containsKey: true,
  };
  const plan: AgentImportPlan = {
    source: "rakazo",
    suggestedName: "Juniper",
    suggestedDescription: "",
    instructions: [
      {
        ...marked,
        id: "instructions:instructions",
        title: "Instructions",
        role: "working",
        mentions: [],
      },
    ],
    memory: [
      {
        ...marked,
        id: "memory:private",
        title: "Private",
        path: "private.md",
        spacePath: "private.md",
      },
      {
        id: "memory:safe",
        title: "Forecast",
        content: "Rain likely.",
        path: "forecast.md",
        spacePath: "forecast.md",
        stock: false,
      },
    ],
    skills: [],
    model: null,
    mcpServers: [],
    routines: [],
    apiKeys: [],
    leftovers: [],
    skipped: [],
  };

  const selection = agentImportSelection(plan, {
    unchecked: new Set(),
    destinations: {},
    modelUsable: false,
  });

  expect(selection.instructions).toEqual([]);
  expect(selection.memory).toEqual([{ id: "memory:safe", destination: "bot" }]);
});
