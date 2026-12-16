import { expect, it } from "vitest";
import { AUTOMATED_MESSAGE_LABEL } from "../../messaging/automated-messages.prompt.js";
import { formatCompactedSummary } from "../../runtime/context/history-compaction.prompt.js";
import { fallbackSystemPrompt } from "../../runtime/runtime.prompt.js";
import { BUILTIN_AGENT_SKILLS } from "../../tools/builtin-skills.prompt.js";
import { promptVersionParts } from "./prompt-version.js";
import {
  currentTurnDataPrompt,
  organizationMemoryConsentPrompt,
} from "./run-instructions.prompt.js";

it("identifies Secondfire in every model instruction set, including fallback runs", () => {
  const parts = promptVersionParts();
  const fallback = [fallbackSystemPrompt(true), fallbackSystemPrompt(false)];
  for (const prompt of [...parts.instructions.map((lines) => lines.join("\n")), ...fallback]) {
    expect(prompt).toContain("Secondfire");
  }
  expect(BUILTIN_AGENT_SKILLS.some((skill) => skill.name === "Secondfire")).toBe(true);
  const modelInput = [
    parts,
    fallback,
    BUILTIN_AGENT_SKILLS,
    AUTOMATED_MESSAGE_LABEL,
    currentTurnDataPrompt("notes"),
    organizationMemoryConsentPrompt,
    formatCompactedSummary("summary", 1),
  ];
  const text = JSON.stringify(modelInput);
  expect(text).not.toMatch(/\b(?:rakazo|koala(?: team)?|orca)\b/i);
  // Lowercase "pixel" describes screen coordinates in the browser tools.
  expect(text).not.toMatch(/\bPixel\b/);
});
