import { expect, it } from "vitest";
import { chatGptPlanRequest } from "./request.js";

it("moves tools into the input and drops those OpenAI would have to run", () => {
  const read = { type: "function", name: "read_page", parameters: {} };
  expect(
    chatGptPlanRequest({
      model: "gpt-6.2-sol",
      input: "Hello",
      tools: [read, { type: "web_search" }, { type: "tool_search" }],
      tool_choice: { type: "web_search" },
      store: true,
      service_tier: "priority",
    }),
  ).toEqual({
    model: "gpt-6.2-sol",
    input: [
      { type: "additional_tools", role: "developer", tools: [read] },
      { role: "user", content: "Hello" },
    ],
    store: false,
    stream: true,
  });
});

it("keeps instructions as a developer item and leaves out items it cannot read", () => {
  const { input } = chatGptPlanRequest({
    input: [
      { role: "system", content: "Be brief." },
      { type: "tool_search_output", tools: [] },
      { type: "additional_tools", role: "developer", tools: [{ type: "file_search" }] },
      { role: "user", content: "Hello" },
    ],
  });
  expect(input).toEqual([
    { role: "developer", content: "Be brief." },
    { role: "user", content: "Hello" },
  ]);
});
