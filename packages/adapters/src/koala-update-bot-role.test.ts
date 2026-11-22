import { describe, expect, it, vi } from "vitest";
import { dropUnchangedOwnBotArgs, parseUpdateBotPatch } from "./bots/update-bot-patch.js";
import { fleetTools } from "./tools/builtin-fleet.tool-definition.js";
import { updateOwnBotFromTool } from "./tools/fleet-tools.js";

/**
 * Koala fork, nome e ruolo (22/11/2026), asked by the owner: an agent changes its own name and
 * role, or another agent's, with `update_bot`, and the tool says when to use each.
 */
describe("update_bot changes the role beside the name", () => {
  const tool = fleetTools.find((entry) => entry.name === "update_bot")!;
  const fields = (tool.inputSchema as { properties: Record<string, { description?: string }> })
    .properties;

  it("says when to change the name and the role", () => {
    expect(fields.name?.description).toMatch(/person's first name/);
    expect(fields.name?.description).toMatch(/when the user asks to rename/);
    expect(fields.role?.description).toMatch(/job/);
    expect(fields.role?.description).toMatch(/when the user gives the agent another job/);
  });

  it("reads the role as one short line", () => {
    expect(parseUpdateBotPatch({ role: "  Designer " })).toEqual({
      patch: { koalaRole: "Designer" },
    });
    expect(parseUpdateBotPatch({ name: "Giulia", role: "Designer" })).toEqual({
      patch: { name: "Giulia", koalaRole: "Designer" },
    });
    expect(parseUpdateBotPatch({ role: "Uno\nDue" })).toEqual({ error: "role must be one line." });
    expect(parseUpdateBotPatch({ role: "x".repeat(61) })).toEqual({
      error: "role must be at most 60 characters.",
    });
  });

  it("takes a blank role as a field left alone", () => {
    expect(parseUpdateBotPatch({ name: "Giulia", role: "  " })).toEqual({
      patch: { name: "Giulia" },
    });
    expect(parseUpdateBotPatch({ role: "" })).toHaveProperty("error");
  });

  it("does not count a repeated role as a change", () => {
    const current = {
      name: "Giulia",
      koalaRole: "Designer",
      description: "",
      instructions: "",
      color: "#8B5CF6",
      notifyOnFinish: true,
      dailyCheckIns: true,
      thinkingLevel: null,
      autoSpeak: false,
      voiceId: null,
      replyMode: "chat",
      teamChatAmbientEnabled: false,
      teamChatRules: "",
      memoryScope: null,
      disabledBuiltinTools: [],
    };
    expect(dropUnchangedOwnBotArgs({ name: "Giulia", role: " Designer " }, current)).toEqual({});
    expect(dropUnchangedOwnBotArgs({ role: "Redattrice" }, current)).toEqual({
      role: "Redattrice",
    });
  });

  it("saves the agent's own new role and says it back", async () => {
    const update = vi.fn(async ({ data }) => ({
      id: "bot-1",
      name: "Giulia",
      koalaRole: "",
      description: "",
      color: "#8B5CF6",
      notifyOnFinish: true,
      dailyCheckIns: true,
      ...data,
    }));
    const append = vi.fn();
    const result = await updateOwnBotFromTool(
      { prisma: { bot: { update } }, events: { append } } as never,
      { id: "run-1", userId: "user-1", spaceId: "space-1", sourceMessageId: null },
      "thread-1",
      { id: "bot-1", name: "Giulia" },
      { role: "Redattrice" },
      {} as never,
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { koalaRole: "Redattrice" } }),
    );
    expect(result).toMatchObject({ ok: true, name: "Giulia", role: "Redattrice" });
    expect(append).toHaveBeenCalledOnce();
  });
});
