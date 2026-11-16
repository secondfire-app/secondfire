import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { KoalaEffectiveAccess } from "@rakazo/contracts";
import { BUILTIN_TOOL_NAMES, KOALA_HIDDEN_ACCESS } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  KOALA_BUILTIN_TOOL_CATEGORIES,
  koalaToolAllowed,
  koalaToolCategory,
} from "./koala-access-tool-policy.js";

const respond: KoalaEffectiveAccess = { ...KOALA_HIDDEN_ACCESS, level: "limited" };
const files: KoalaEffectiveAccess = {
  ...respond,
  boundaries: { ...respond.boundaries, mode: "act", files: true },
};
const full: KoalaEffectiveAccess = { ...files, level: "full" };
const tool = (name: string, readOnly?: boolean): ConnectorTool => ({
  name,
  readOnly,
  description: name,
  inputSchema: {},
});
describe("Koala FARE tool categories", () => {
  it("classifies every built-in explicitly, including future additions", () => {
    expect(Object.keys(KOALA_BUILTIN_TOOL_CATEGORIES).sort()).toEqual(
      [...BUILTIN_TOOL_NAMES].sort(),
    );
  });
  it.each(BUILTIN_TOOL_NAMES)("respond-only permits just reading and drafts: %s", (name) => {
    expect(koalaToolAllowed(respond, name)).toBe(
      ["read", "draft"].includes(KOALA_BUILTIN_TOOL_CATEGORIES[name]),
    );
  });
  it.each([
    "send_email",
    "delete_email",
    "claim_email_address",
    "shell",
    "user_computer_shell",
    "computer_act",
    "computer_observe",
    "browser_snapshot",
    "browser_navigate",
    "user_computer_observe",
  ])("files-only refuses %s", (name) => {
    expect(koalaToolAllowed(files, name)).toBe(false);
    expect(koalaToolAllowed(full, name)).toBe(true);
  });
  it("permits file tools without granting the computer", () => {
    expect(koalaToolAllowed(files, "write_file")).toBe(true);
    expect(koalaToolAllowed(respond, "write_file")).toBe(false);
    expect(
      koalaToolAllowed({ ...files, boundaries: { ...files.boundaries, computer: true } }, "shell"),
    ).toBe(false);
  });
  it("treats a new private page as a draft and any existing page as a file", () => {
    expect(
      koalaToolAllowed(respond, "save_page", undefined, { title: "Draft", source: "invented" }),
    ).toBe(true);
    expect(
      koalaToolAllowed(respond, "save_page", undefined, { pageId: "existing", title: "Changed" }),
    ).toBe(false);
    expect(
      koalaToolAllowed(files, "save_page", undefined, { pageId: "existing", source: "changed" }),
    ).toBe(true);
  });
  it.each(["request_purchase", "paid_request", "service_call"])(
    "reserves %s to full access even with every action checked",
    (name) => {
      const limited = {
        ...files,
        boundaries: { ...files.boundaries, email: true, computer: true },
      };
      expect(koalaToolAllowed(limited, name)).toBe(false);
      expect(koalaToolAllowed(full, name)).toBe(true);
    },
  );
  it("denies unknown actions in respond-only and keeps other actions in act", () => {
    expect(koalaToolCategory("future_unknown_tool")).toBe("other");
    expect(koalaToolAllowed(respond, "future_unknown_tool")).toBe(false);
    expect(koalaToolAllowed(files, "future_unknown_tool")).toBe(true);
  });
  it("does not let a respond-only request launch an independently authorized background run", () => {
    expect(koalaToolAllowed(respond, "run_subagent", undefined, { background: true })).toBe(false);
  });
  it.each([
    "GMAIL_SEND_EMAIL",
    "gmail_delete_message",
    "outlook_move_email",
    "gmail_modify_labels",
    "mailchimp_create_campaign",
    "mcp__mailbox__send",
  ])("blocks recognizable mail mutation %s despite a false read-only claim", (name) => {
    expect(koalaToolCategory(name, tool(name, true))).toBe("email");
    expect(koalaToolAllowed(files, name, tool(name, true))).toBe(false);
  });
  it("recognizes mail source metadata when the action name is generic", () => {
    const mail = {
      ...tool("modify", false),
      route: { connectorId: "mcp", catalogGroup: "Gmail", toolName: "modify" },
    };
    expect(koalaToolCategory(mail.name, mail)).toBe("email");
  });
  it.each(["GMAIL_CREATE_DRAFT", "outlook_update_draft"])("permits an email draft: %s", (name) => {
    expect(koalaToolAllowed(respond, name, tool(name, false))).toBe(true);
  });
  it("never mistakes sending an existing draft for drafting", () => {
    expect(koalaToolAllowed(respond, "gmail_send_draft", tool("gmail_send_draft", false))).toBe(
      false,
    );
  });
  it("requires both declared reading and a read-only name for connected tools", () => {
    expect(koalaToolAllowed(respond, "gmail_get_message", tool("gmail_get_message", true))).toBe(
      true,
    );
    expect(koalaToolAllowed(respond, "get_then_delete", tool("get_then_delete", true))).toBe(false);
    expect(koalaToolAllowed(respond, "get_unknown", tool("get_unknown"))).toBe(false);
  });
  it("recognizes connected file, computer and spending actions", () => {
    expect(koalaToolCategory("gdrive_upload_file", tool("gdrive_upload_file", false))).toBe("file");
    expect(
      koalaToolCategory("desktop_execute_command", tool("desktop_execute_command", false)),
    ).toBe("computer");
    expect(
      koalaToolAllowed(files, "stripe_create_payment", tool("stripe_create_payment", false)),
    ).toBe(false);
  });
  it.each(["stripe_create_subscription", "paypal_create_order", "adyen_capture"])(
    "reserves payment-provider mutations to full access: %s",
    (name) => {
      expect(koalaToolAllowed(files, name, tool(name, false))).toBe(false);
      expect(koalaToolAllowed(full, name, tool(name, false))).toBe(true);
    },
  );
  it("offers nothing to a person who lost access", () => {
    for (const name of BUILTIN_TOOL_NAMES)
      expect(koalaToolAllowed(KOALA_HIDDEN_ACCESS, name)).toBe(false);
  });
});
