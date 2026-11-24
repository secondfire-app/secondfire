import { describe, expect, it } from "vitest";
import { userTurnInstructions } from "./runs/assembly/run-instructions.prompt.js";

describe("Koala sign-in code boundary after upstream updates", () => {
  it.each([false, true])(
    "keeps sign-in codes on the protected path (page browser: %s)",
    (pageBrowserAllowed) => {
      const prompt = userTurnInstructions({
        botInstructions: "",
        groupContext: undefined,
        messagingContext: undefined,
        redactedMemoryContext: undefined,
        redactedScratchpadContext: undefined,
        hasHistoricalContext: false,
        computerInstruction: "",
        pageBrowserAllowed,
        workspaceInstruction: "",
        agentEnvironmentInstruction: undefined,
        botDirectory: undefined,
        pluginLine: undefined,
        agentSkillsLine: undefined,
        taughtSkillsLine: undefined,
        replyGuidance: "",
      }).join("\n");

      // Koala keeps the person's protected input instead of retrieving codes from mail.
      expect(prompt).not.toContain("inbox you can read");
      expect(prompt).toContain("otherwise request_secret oneTimeCode and fill_code, never chat");
      expect(prompt).toContain(
        "For a sign-in code, use browser_act fill_code with secret if list_secrets shows the login's authenticatorCode; otherwise request_secret oneTimeCode and fill_code, never chat.",
      );
    },
  );
});
