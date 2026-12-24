import * as z from "zod";

// Private server-to-computer contract for a Pilot job, and the plan a person says yes to.
const point = { x: z.number().int().min(0).max(4095), y: z.number().int().min(0).max(4095) };
const turn = z.number().int().min(-4000).max(4000);

const PilotKey = z.enum([
  "enter",
  "space",
  "tab",
  "shift+tab",
  "escape",
  "backspace",
  "delete",
  "control+a",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
]);
export const PilotGestureSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("click"), ...point }),
  z.strictObject({ kind: z.literal("scroll"), ...point, dx: turn, dy: turn }),
  z.strictObject({ kind: z.literal("press"), key: PilotKey }),
  z.strictObject({ kind: z.literal("type"), text: z.string().min(1).max(2000) }),
]);
export type PilotGesture = z.infer<typeof PilotGestureSchema>;

const words = z.string().max(400);
/** What the page helper found under a gesture. Page text is data: it is judged, never obeyed. */
const PilotFactsSchema = z.strictObject({
  role: z.string().max(24),
  /** What the control shows, and every other name it has. */
  text: words,
  words: z.array(words).max(16),
  /** Another control around it says something else and hears the same press. */
  nested: z.boolean().optional(),
  editable: z.boolean().optional(),
  /** A field of more than one line. */
  lines: z.boolean().optional(),
  input: z.string().max(24).optional(),
  secret: z.enum(["password", "card"]).optional(),
  submits: z.boolean().optional(),
  resets: z.boolean().optional(),
  /** In a form that has its own button, so a choice alone sends nothing. */
  deferred: z.boolean().optional(),
  disabled: z.boolean().optional(),
  /** Declared by the page as something that only shows a part of it. */
  shows: z.boolean().optional(),
  purchase: z.boolean().optional(),
  link: z
    .strictObject({
      to: z.enum(["page", "section", "site", "download", "script"]),
      path: z.string().max(2000).optional(),
      site: z.string().max(200).optional(),
    })
    .optional(),
});
export type PilotFacts = z.infer<typeof PilotFactsSchema>;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.string().regex(/^[a-z0-9]{1,16}-\d{1,9}$/);
const site = z.string().max(200);
/** The computer's own time at the end of the step before: nobody may have touched it since. */
const since = z.number().int().positive().optional();
const command = z.literal("freefall_pilot");
/** Only an address the person can read whole, without credentials. */
const PilotStart = z
  .string()
  .max(1000)
  .refine((value) => {
    const url = URL.parse(value);
    return Boolean(
      url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password,
    );
  });

export const PilotPageCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ command, op: z.literal("open"), url: PilotStart, since }),
  z.strictObject({ command, op: z.literal("capture"), edge: z.literal(1280), since }),
  z.strictObject({
    command,
    op: z.literal("check"),
    gesture: PilotGestureSchema,
    revision: revision.optional(),
    /** Also seal how the whole page looks and reads, for a gesture a person will be asked about. */
    pin: z.literal(true).optional(),
    since,
  }),
  z
    .strictObject({
      command,
      op: z.literal("act"),
      gesture: PilotGestureSchema,
      seal: digest,
      revision: revision.optional(),
      pin: digest.optional(),
      submits: z.boolean(),
      expiresAt: z.number().int().positive(),
      since,
    })
    .refine((act) => Boolean(act.pin) !== Boolean(act.revision)),
]);
export type PilotPageCommand = z.infer<typeof PilotPageCommandSchema>;

const pixel = z.number().int().min(-20_000).max(20_000);
/** A control in view as Freefall's own protocol names it. */
const PilotElementSchema = z.strictObject({
  n: z.number().int().min(1).max(150),
  role: z.string().regex(/^AX[A-Za-z]{1,30}$/),
  title: z.string().max(120),
  label: z.string().max(120).optional(),
  x: pixel,
  y: pixel,
  w: pixel,
  h: pixel,
  enabled: z.literal(false).optional(),
});
const PilotTargetSchema = z.strictObject({
  facts: PilotFactsSchema,
  seal: digest,
  site,
  pin: digest.optional(),
});
export type PilotTarget = z.infer<typeof PilotTargetSchema>;
const clock = z.number().int().positive();
export const PilotPageReplySchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    clock,
    view: z
      .strictObject({
        frame: z.base64(),
        revision,
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        elements: z.array(PilotElementSchema).max(150),
        /** The control that has the keyboard. */
        focus: z.number().int().positive().optional(),
        site,
      })
      .optional(),
    target: PilotTargetSchema.optional(),
    done: z.enum(["done", "part"]).optional(),
  }),
  z.strictObject({
    ok: z.literal(false),
    /** Nothing reached the page, and the job may look again. */
    error: z.enum(["freefall_page_changed", "freefall_no_page"]),
    clock,
  }),
  z.strictObject({
    ok: z.literal(false),
    stopped: z.literal(true),
    uncertain: z.boolean(),
    error: z.enum(["freefall_stopped", "freefall_page_asks"]),
  }),
]);
export type PilotPageReply = z.infer<typeof PilotPageReplySchema>;

/** One gesture that waits for its own yes, with everything the page must still be. */
const PilotStepSchema = z.strictObject({
  gesture: PilotGestureSchema,
  seal: digest,
  pin: digest,
  site,
  reason: z.enum(["delicate", "unsure", "engine"]),
  submits: z.boolean(),
  role: z.string().max(24),
  name: words,
});
export type PilotStep = z.infer<typeof PilotStepSchema>;
/** What a card of a Pilot job stands for: the job itself, or one gesture of it. */
export const PilotPlanSchema = z
  .strictObject({
    computerId: z.string().min(1),
    boot: z.string().min(1).max(64),
    expiresAt: z.number().int().positive(),
    step: PilotStepSchema.optional(),
    /** The confirmation that started the job a gesture belongs to. */
    job: z.string().min(1).optional(),
  })
  .refine((plan) => Boolean(plan.step) === Boolean(plan.job));
export type PilotPlan = z.infer<typeof PilotPlanSchema>;

export const PILOT_TASK_MAX = 1500;
export const PilotWorkSchema = z.strictObject({
  task: z.string().trim().min(1).max(PILOT_TASK_MAX),
  url: PilotStart.optional(),
});
export type PilotWork = z.infer<typeof PilotWorkSchema>;

/** English on the wire: the apps show their own language for these exact texts. */
export const pilotCardTexts = {
  job: "Let Pilot do this on the bot's screen?",
  step: "Allow this one action?",
  minutes: "Normal clicks and typing for ten minutes. It asks again before anything delicate.",
  click: "Press",
  enter: "Press the Enter key",
  key: "Press the key",
  type: "Write",
  nameless: "Something without a readable name",
  delicate: "It may send, pay, delete, sign or sign in.",
  submits: "It sends the form.",
  unsure: "Pilot cannot tell what this does.",
  engine: "Freefall asks before this one.",
} as const;

/** The keys Pilot may have to ask about, other than Enter. */
const pilotKeyNames: Partial<Record<z.infer<typeof PilotKey>, string>> = {
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  "control+a": "Ctrl+A",
  up: "Up arrow",
  down: "Down arrow",
  left: "Left arrow",
  right: "Right arrow",
  home: "Home",
  end: "End",
  pageup: "Page Up",
  pagedown: "Page Down",
};

/** One line of the card for each thing: words from a page can never look like another line. */
const line = (value: string) =>
  value
    .trim()
    .replace(/\r\n|[\r\n\u2028\u2029]/g, "↵")
    .replace(/\t/g, "⇥");

/**
 * What the person reads. For one gesture: the site, what it does, what it writes or the key, the
 * control, and why it is asked.
 */
export function pilotCard(work: PilotWork, plan: PilotPlan) {
  const { step } = plan;
  if (!step)
    return {
      title: pilotCardTexts.job,
      detail: [work.task, ...(work.url ? [work.url] : []), pilotCardTexts.minutes].join("\n"),
    };
  const { gesture } = step;
  const what =
    gesture.kind === "type"
      ? [pilotCardTexts.type, line(gesture.text)]
      : gesture.kind === "press"
        ? gesture.key === "enter"
          ? [pilotCardTexts.enter]
          : [pilotCardTexts.key, pilotKeyNames[gesture.key] ?? gesture.key]
        : [pilotCardTexts.click];
  return {
    title: pilotCardTexts.step,
    detail: [
      line(step.site),
      ...what,
      line(step.name) || pilotCardTexts.nameless,
      pilotCardTexts[step.reason !== "delicate" && step.submits ? "submits" : step.reason],
    ].join("\n"),
  };
}
