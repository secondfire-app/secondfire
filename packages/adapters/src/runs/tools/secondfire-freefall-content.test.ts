import { toolResultTaintsRun } from "@rakazo/core";
import { expect, it } from "vitest";
import { agentConnectionTools } from "../../tools/builtin.tool-definition.js";
import { BUILTIN_AGENT_TOOL_NAMES } from "./run-tool-selection.js";
import { freefallReadKind } from "./secondfire-freefall-content.js";

it("requires a review of every new built-in's result classification", () => {
  const builtins = new Set([
    ...BUILTIN_AGENT_TOOL_NAMES,
    ...agentConnectionTools.map((tool) => tool.name),
  ]);
  const classified: Record<string, string[]> = {};
  for (const name of [...builtins].sort()) {
    const kind = toolResultTaintsRun(name) ? freefallReadKind(name) : "ownState";
    classified[kind] ??= [];
    classified[kind].push(name);
  }
  expect(
    Object.fromEntries(Object.entries(classified).map(([kind, names]) => [kind, names.join(" ")])),
  ).toMatchInlineSnapshot(`
    {
      "local": "computer_act computer_observe list_files read_file shell",
      "other": "add_mcp_server archive_bot attach_file board_tickets broadcast_team_chat_reply call_user cloud_agent_cancel cloud_agent_launch cloud_agent_reply cloud_agent_status collections complete_reminder connect_agent connect_credential_proxy create_calendar_event create_child_routine create_group create_note create_reminder create_space delete_team_chat_message draft_mac_mail forget_memory forget_secret generate_image generate_video get_team_chat_message_link handoff_to_bot launch_app list_calendar_events list_calendars list_reminders message_agent message_bot open_path organize_bot paid_request phone_app_usage post_to_group purchase_status read_email read_mac_mail read_mac_messages read_meeting_transcript read_note read_phone_call read_usage remove_mcp_server request_purchase request_takeover respond_agent_connection routine_items run_subagent sandbox save_collection schedule_events search_contacts search_mac_mail search_notes secret_request send_mac_message service_call set_child_bot_model set_child_instructions spawn_bot stop_subagent suggest_approval_rule ticket_comment ticket_create ticket_get ticket_update update_bot update_group user_computer_act user_computer_list user_computer_observe user_computer_shell workspace_calendar",
      "ownState": "ask_user claim_email_address connect_app delete_email delete_shared_memory diagnose end_call feedback generate_secret get_current_location list_fleet list_secrets message_user place_call read_history recall_memory reflect_memory remember render_plot request_secret save_memory save_page schedule_cancel schedule_create schedule_list schedule_update scratchpad_add scratchpad_list scratchpad_remove scratchpad_update search_history send_email show_products skill_create skill_delete skill_read skill_update suggest_team_learning task_catalog update_preferences write_file",
      "web": "browser_act browser_navigate browser_snapshot web_fetch web_search",
    }
  `);
  expect(freefallReadKind("unknown_tool")).toBe("other");
});

it.each(["Epiphany", "Falkon", "Midori", "Konqueror", "LibreWolf", "Waterfox", "firefox-esr"])(
  "recognizes %s on launch, in a screenshot and after an action",
  (application) => {
    expect(freefallReadKind("launch_app", {}, { application })).toBe("web");
    for (const tool of ["computer_observe", "computer_act"]) {
      expect(freefallReadKind(tool, { activeWindow: { title: `Home — ${application}` } })).toBe(
        "web",
      );
    }
  },
);

it("counts a launch URI as web even when the application is unknown", () => {
  expect(
    freefallReadKind("launch_app", {}, { application: "Viewer", uri: "https://example.test" }),
  ).toBe("web");
});

it("counts a focus URI anywhere in a desktop action batch even without a screenshot", () => {
  expect(
    freefallReadKind(
      "computer_act",
      { completed: 2 },
      {
        actions: [
          { kind: "key", key: "Return" },
          { kind: "focus", application: "Viewer", uri: "https://example.test" },
        ],
        observe: false,
      },
    ),
  ).toBe("web");
});

it("keeps shell output local regardless of the command or its output", () => {
  expect(
    freefallReadKind("shell", "https://example.test", { command: "curl https://example.test" }),
  ).toBe("local");
});
