import type { BuiltinToolName } from "@rakazo/contracts";

const GUEST_DISABLED_TOOLS: readonly BuiltinToolName[] = [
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
];

export function guestRestrictedTools(
  disabled: readonly string[] | undefined,
  spaceInsider: boolean,
) {
  return spaceInsider === false ? [...(disabled ?? []), ...GUEST_DISABLED_TOOLS] : disabled;
}
