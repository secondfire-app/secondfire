import { ph, t } from "@lingui/core/macro";
import type { SecondfireFreefallActionKind } from "@rakazo/contracts";
import { freefallLoginTitles } from "@rakazo/contracts";

/** Human-readable label for each Freefall standing-approval action kind. */
export function freefallActionLabel(actionKind: SecondfireFreefallActionKind): string {
  switch (actionKind) {
    case "shell":
      return t({ message: "Run commands", context: "computer command preview" });
    case "write_file":
      return t({ message: "Write files", context: "computer command preview" });
    case "computer_act":
      return t({ message: "Control the screen", context: "computer command preview" });
    case "open_path":
      return t({ message: "Open files and links", context: "computer command preview" });
    case "launch_app":
      return t({ message: "Open apps", context: "computer command preview" });
    case "browser_navigate":
      return t({ message: "Open web pages", context: "computer command preview" });
    case "browser_act":
      return t({ message: "Use the browser", context: "computer command preview" });
    case "render_plot":
      return t({ message: "Create charts", context: "computer command preview" });
  }
}

export function freefallAlwaysLabel(site?: string): string {
  return site
    ? t({ message: "Always allow on this site", context: "computer command preview" })
    : t({ message: "Always allow", context: "computer command preview" });
}

export function temporaryLabel(target: string) {
  return target === "browser"
    ? t({ message: "Allow browser launch for 10 minutes", context: "computer command preview" })
    : t({ message: "Allow clicks here for 10 minutes", context: "computer command preview" });
}

// Keep the wire list compatible with clients that only know allow/always/deny.
export function temporaryActions(
  actions: { id: string; label: string; outcome?: "created" | "cancelled" }[] | undefined,
  target?: string,
) {
  if (!target || !actions) return actions;
  return actions.flatMap((a) =>
    a.id === "always" ? [{ id: "ten_minutes", label: temporaryLabel(target) }, a] : [a],
  );
}

export function remainingTime(expiresAt: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function stopPermissionLabel() {
  return t({ message: "Stop permission", context: "computer command preview" });
}

export const freefallMessages = {
  private_required: () =>
    t({
      message: "Freefall is off on this computer. Choose “Private per bot” for this bot.",
      context: "computer command preview",
    }),
  invalid_assignment: () =>
    t({
      message: "Freefall is off. Ask the administrator to check the bot, user and company.",
      context: "computer command preview",
    }),
  stopping: () => t({ message: "Sending Stop…", context: "computer command preview" }),
  confirming: () => t({ message: "Sending confirmation…", context: "computer command preview" }),
  cancelled: () => t({ message: "Proposal cancelled.", context: "computer command preview" }),
  sent: () =>
    t({ message: "Confirmation sent. Checking the result…", context: "computer command preview" }),
  lost: () =>
    t({
      message: "Reply unverified. Check the chat before continuing.",
      context: "computer command preview",
    }),
  expired: () => t({ message: "Proposal expired.", context: "computer command preview" }),
  verified: (record: string, company: string) =>
    t`Record ${ph({ record })} for ${ph({ company })} opened and verified.`,
  stopped: (record: string, company: string) =>
    t`Record ${ph({ record })} for ${ph({ company })}. Action stopped.`,
  checking: (record: string, company: string) =>
    t`Record ${ph({ record })} for ${ph({ company })}. Checking the result…`,
  uncertain: (record: string, company: string) =>
    t`Record ${ph({ record })} for ${ph({ company })}. Result uncertain. Check before trying again.`,
  title: () => t({ message: "Open this document?", context: "computer command preview" }),
  document: (record: string) => t`Document ${ph({ record })}`,
  button: (label: string) => t`Button “${ph({ label })}”`,
};

// The server signs off on the four data fields. Translate only the view, so
// changing language never changes the stored card or the answer to its effect.
export function freefallPreview<
  T extends { text: string; detail?: string; engineExpiresAt?: number },
>(block: T): T {
  if (!block.engineExpiresAt || !block.detail) return block;
  if (block.text === freefallLoginTitles.username)
    return {
      ...block,
      text: t({ message: "Allow the saved username?", context: "computer command preview" }),
    };
  if (block.text === freefallLoginTitles.password)
    return {
      ...block,
      text: t({ message: "Allow the saved password?", context: "computer command preview" }),
    };
  if (block.text === freefallLoginTitles.submit) {
    const [account, site, button] = block.detail.split("\n");
    if (!account || !site || !button) return block;
    return {
      ...block,
      text: t({ message: "Fill both fields and sign in?", context: "computer command preview" }),
      detail: [account, site, freefallMessages.button(button)].join("\n"),
    };
  }
  const [company, record, site, label, extra] = block.detail.split("\n");
  if (!company || !record || !site || !label || extra !== undefined) return block;
  return {
    ...block,
    text: freefallMessages.title(),
    detail: [company, freefallMessages.document(record), site, freefallMessages.button(label)].join(
      "\n",
    ),
  };
}

export function launchBrowserLabel() {
  return t({ message: "Launch browser", context: "computer command preview" });
}
