import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

function expectCurrentBrand(text: string, context: string) {
  // The browser tool uses "pixel clicks" for screen coordinates.
  expect(text.replaceAll("pixel clicks", ""), context).not.toMatch(
    /\b(?:rakazo|koala(?: team)?|orca|pixel)\b/i,
  );
}

it("checks authored prompts and tool definitions even when a run omits them", () => {
  const root = new URL("../../../../../", import.meta.url);
  // Exact also has prompt files under logic/, outside the server's src/ trees.
  const files = globSync("{apps,packages}/**/*.{prompt,tool-definition}.ts", {
    cwd: fileURLToPath(root),
    exclude: ["**/{node_modules,dist,.exact,build}/**"],
  });
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    // Keep source markers, imports, the page kit module and the bundled skill URI protocol.
    const source = readFileSync(new URL(file, root), "utf8")
      .replaceAll("// KOALA:", "")
      .replaceAll("./koala-", "./")
      .replaceAll('from "@rakazo/koala-pilot/', 'from "')
      .replaceAll("@rakazo/", "")
      .replaceAll("rakazo/page", "")
      .replaceAll("rakazo://skills/", "")
      .replaceAll(String.raw`rakazo:\/\/skills\/`, "");
    expectCurrentBrand(source, file);
  }
});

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
  expectCurrentBrand(JSON.stringify(modelInput), "assembled model input");
});
