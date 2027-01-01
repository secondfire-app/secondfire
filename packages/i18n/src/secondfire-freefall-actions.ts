import { ph, t } from "@lingui/core/macro";
import type { SecondfireFreefallActionKind } from "@secondfire/contracts";
import { freefallLoginTitles } from "@secondfire/contracts";
import { browserQuestion, browserRule, offersBrowserWork } from "./secondfire/browser-work.js";
import { pilotCardView } from "./secondfire/pilot-card.js";
import { pilotSendSummary } from "./secondfire/pilot-send.js";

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

/** What one standing or temporary permission in the settings allows. */
export function freefallRuleLabel(rule: {
  actionKind: SecondfireFreefallActionKind;
  grantId?: string;
  browserWork?: string; // SECONDFIRE: browser-work
  login?: boolean;
}): string {
  if (rule.browserWork) return browserRule(rule.browserWork); // SECONDFIRE: browser-work
  if (rule.login)
    return t({ message: "Sign in with the saved login", context: "computer command preview" });
  return rule.grantId && rule.actionKind === "launch_app"
    ? launchBrowserLabel()
    : freefallActionLabel(rule.actionKind);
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
  actions:
    | { id: string; label: string; outcome?: "created" | "cancelled"; lasts?: true }[]
    | undefined,
  target?: string,
  browserWork?: boolean,
) {
  // SECONDFIRE: browser-work
  if (offersBrowserWork(actions, target, browserWork))
    return [actions[0], { id: "browser_work", label: t`Allow for this job` }, actions[1]];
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

type Preview = { loginUsername?: string; text: string; detail?: string; engineExpiresAt?: number };

export function loginSummary(block?: Preview) {
  if (!block?.engineExpiresAt || !block.detail) return;
  const opens = block.text === freefallLoginTitles.open;
  if (!opens && block.text !== freefallLoginTitles.signIn) return;
  const [destination, vault, placeholder, button, company, entry, extra] = block.detail.split("\n");
  if (
    !destination ||
    !vault ||
    !placeholder ||
    !button ||
    !company ||
    opens !== Boolean(entry) ||
    extra !== undefined
  )
    return;
  const rows = [
    ...(entry && entry !== destination
      ? [[t({ message: "Open page", context: "computer command preview" }), entry] as const]
      : []),
    [t({ message: "Destination", context: "computer command preview" }), destination],
    [t({ message: "Vault", context: "computer command preview" }), vault],
    [
      t({ message: "Username", context: "computer command preview" }),
      block.loginUsername ?? "••••",
    ],
    [t({ message: "Button", context: "computer command preview" }), button],
  ] as const;
  return {
    heading: t({ message: "Saved login", context: "computer command preview" }),
    title: opens
      ? t({ message: "Open the site and sign in?", context: "computer command preview" })
      : t({ message: "Sign in to the site?", context: "computer command preview" }),
    confirm: opens
      ? t({ message: "Open and sign in", context: "computer command preview" })
      : t({ message: "Sign in", context: "computer command preview" }),
    rows,
    company,
    expiresAt: new Date(block.engineExpiresAt).toISOString(),
    once: t({ message: "Once only · Expires in", context: "computer command preview" }),
  };
}

export type LoginSummary = NonNullable<ReturnType<typeof loginSummary>>;
export type { PilotSendSummary } from "./secondfire/pilot-send.js";

/** The cards that have a layout of their own: a saved login, or what Pilot is about to send. */
export const cardSummary = (block?: Preview) => loginSummary(block) ?? pilotSendSummary(block);

// Localize the view only. Keep the approved wire data unchanged.
export function freefallPreview<T extends Preview>(block: T, canAnswer = true): T {
  // SECONDFIRE: browser-consent
  if (
    block.text ===
    "Run this browser script? You can only allow it once because permanent permission would also cover other scripts."
  )
    return {
      ...block,
      text: t`Run this browser script? You can only allow it once because permanent permission would also cover other scripts.`,
    };
  // SECONDFIRE: browser-work
  const read = browserQuestion(block, canAnswer);
  if (read) return { ...block, text: read };
  const pilot = pilotCardView(block);
  if (pilot) return { ...block, ...pilot };
  if (!block.engineExpiresAt || !block.detail) return block;
  const summary = loginSummary({ ...block, loginUsername: undefined });
  if (summary)
    return {
      ...block,
      text: summary.title,
      detail: [
        summary.company,
        ...summary.rows.map(([label, value]) => `${label} · ${value}`),
      ].join("\n"),
    };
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
