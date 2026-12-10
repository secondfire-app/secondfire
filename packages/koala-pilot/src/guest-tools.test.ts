import { disabledBuiltinToolSet } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { guestRestrictedTools } from "./guest-tools.js";

describe("guestRestrictedTools", () => {
  it("adds the guest restrictions to the bot settings without changing them", () => {
    const disabled = ["web_search"];
    expect(guestRestrictedTools(disabled, false)).toEqual([
      "web_search",
      "remember",
      "delete_shared_memory",
      "read_memory_archive",
      "suggest_team_learning",
      "scratchpad_list",
      "scratchpad_add",
      "scratchpad_update",
      "scratchpad_complete",
      "scratchpad_remove",
      "task_catalog",
      "board_tickets",
      "ticket_get",
      "ticket_create",
      "ticket_update",
      "ticket_comment",
      "update_bot",
      "set_child_instructions",
    ]);
    expect(disabled).toEqual(["web_search"]);
  });

  it("passes the bot settings through for an internal member", () => {
    const disabled = ["web_search"];
    expect(guestRestrictedTools(disabled, true)).toBe(disabled);
    expect(guestRestrictedTools(undefined, true)).toBeUndefined();
  });

  it("keeps the guest restrictions when the bot has no settings", () => {
    expect(disabledBuiltinToolSet(guestRestrictedTools(undefined, false)).has("remember")).toBe(
      true,
    );
  });
});
