import type { BuiltinToolName } from "@rakazo/contracts";

// A retired name that still guards past memory notes.
const GUEST_DISABLED_TOOLS: readonly (BuiltinToolName | "read_memory_archive")[] = [
  "remember",
  "recall_memory",
  "reflect_memory",
  "delete_shared_memory",
  "read_memory_archive",
  "suggest_team_learning",
  "save_memory",
  "forget_memory",
  "scratchpad_list",
  "scratchpad_add",
  "scratchpad_update",
  "scratchpad_remove",
  "skill_manage",
  "skill_delete",
  "task_catalog",
  "board_tickets",
  "ticket_get",
  "ticket_create",
  "ticket_update",
  "ticket_comment",
  "sandbox",
  "update_bot",
  "set_child_instructions",
  // It starts routines of the other bots of the same owner.
  "emit_event",
];

export function guestRestrictedTools(
  disabled: readonly string[] | undefined,
  spaceInsider: boolean,
) {
  return spaceInsider === false ? [...(disabled ?? []), ...GUEST_DISABLED_TOOLS] : disabled;
}
