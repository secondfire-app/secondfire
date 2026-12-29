import { jobRequest } from "@secondfire/core/secondfire-home";
import { expect, it } from "vitest";
import { proactivePrompt } from "./proactive.prompt.js";
import { initiativePrompt } from "./strategic-initiative.prompt.js";

// Once a person answers a daily check-in the job counts as theirs, but its text stays this one.
it("keeps what the product asks in a daily check-in off Home", () => {
  for (const prompt of [proactivePrompt, initiativePrompt({ scratchpadItems: [] })]) {
    // The server sends only the beginning of it.
    const promptSnippet = `${prompt.replace(/\s+/g, " ").slice(0, 119)}…`;
    expect(jobRequest({ trigger: "user", promptSnippet })).toEqual({ kind: "own" });
  }
});
