import * as z from "zod";
import { visible } from "./secondfire-visible.js";

/** Sites one job may reach, each with a yes of its own. */
export const PILOT_SITES_MAX = 10;
/** Legacy report limit and the negotiated limit after hiding private values. */
export const PILOT_PAGE_TEXT_MAX = 12_000;
const PILOT_LONG_REPORT_MAX = 48_000;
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

/** A site as browsers tell one from another: scheme, host and port, without a path. */
const origin = z
  .string()
  .max(200)
  .regex(/^https?:\/\/[^\s/?#@\\]+$/);
/** What a card can show whole. A name that is longer is never pressed. */
const words = z.string().max(1000);
/** What the page helper found under a gesture. Page text is data: it is judged, never obeyed. */
const PilotFactsSchema = z.strictObject({
  role: z.string().max(24),
  /** What the control shows, and every other name it has. */
  text: words,
  words: z.array(words).max(16),
  /** More names, or longer ones, than a card can show. */
  long: z.boolean().optional(),
  /** Another control around it hears the same press. */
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
  /** Its own markup runs a script when it is pressed. */
  script: z.boolean().optional(),
  purchase: z.boolean().optional(),
  link: z
    .strictObject({
      /** `section`: a part of this page that exists. `route`: an address only a script reads. */
      to: z.enum(["page", "section", "route", "site", "download", "script"]),
      path: z.string().max(2000).optional(),
      site: z.string().max(200).optional(),
    })
    .optional(),
  /** Another site it opens, or sends its form to. "null" when the page hides which. */
  leads: z.string().max(200).optional(),
});
export type PilotFacts = z.infer<typeof PilotFactsSchema>;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.string().regex(/^[a-z0-9]{1,16}-\d{1,9}$/);
/** The longest draft a card shows, all its fields together. A longer one is left to the person. */
const DRAFT_MAX = 20_000;
/** Something one press would send with it, as the page holds it. A secret one never has its value. */
const PilotDraftFieldSchema = z.strictObject({
  kind: z.enum(["text", "file", "choice", "secret", "link"]),
  label: z.string().max(200),
  name: z.string().max(200).optional(),
  value: z.string().max(DRAFT_MAX),
  /** What the person sees for a choice, whose value may be only a code. */
  said: z.string().max(DRAFT_MAX).optional(),
  size: z.number().int().min(0).optional(),
  hash: digest.optional(),
});
/**
 * One value beside the message, as it is. `address`: where it goes. `left`: on the card, but the page
 * leaves it out. `token` and `words`: what can be read inside a value. `access`: it goes by the name of a key
 * and is not surely anything else, so the card tells only its `length`.
 */
const PilotAddSchema = z.strictObject({
  name: z.string().max(200),
  value: z.string().max(12_000),
  what: z.enum(["code", "time", "address", "left", "token", "words", "access"]).optional(),
  length: z.number().int().positive().optional(),
  /** What a moment is on the bot's computer, where sites write it in another way. */
  local: z.string().max(40).optional(),
});
export type PilotAdd = z.infer<typeof PilotAddSchema>;
/** The message of a press, whole. The yes is for exactly this, and `seal` holds every word of it. */
const PilotDraftSchema = z.strictObject({
  title: z.string().max(200),
  fields: z.array(PilotDraftFieldSchema).max(40),
  /** What the page holds without showing it and would send as well. `quiet`: nothing a person needs first. */
  unseen: z.array(PilotAddSchema.extend({ quiet: z.literal(true).optional() })).max(60),
  seal: digest,
});
type PilotDraft = z.infer<typeof PilotDraftSchema>;
/** What the page would send beside the draft. Each one is read on a card of its own first. */
const adds = z.array(PilotAddSchema).max(20);
/** The one request that waits on the computer, exactly as its page made it. Only the server knows this name. */
const hand = z.string().regex(/^[0-9a-f]{32}$/);
/** The sites a person said yes to for this job. Nothing of any other one is read or touched. */
const sites = z.array(origin).min(1).max(PILOT_SITES_MAX);
/**
 * What is of this job, so that a page that tries to pass it on is closed. `wrote`: what Pilot typed and the messages
 * it was asked about. `shown`: anything else of a card, and the name of a saved login that was used.
 */
const PilotOwnSchema = z.strictObject({
  wrote: z.array(z.string().max(DRAFT_MAX)).max(2000),
  shown: z.array(z.string().max(1000)).max(2000),
});
export type PilotOwn = z.infer<typeof PilotOwnSchema>;
/** The computer's own time at the end of the step before: nobody may have touched it since. */
const since = z.number().int().positive().optional();
const command = z.literal("freefall_pilot");
/** The confirmation that started the job. The computer holds what its pages send until this very job ends. */
const job = z.string().min(1).max(64);
/** Only an address the person can read whole, without credentials. */
const PilotStart = z
  .string()
  .max(1000)
  .refine((value) => {
    const url = URL.parse(value);
    return Boolean(
      url &&
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        origin.safeParse(url.origin).success,
    );
  });

/**
 * One cookie as a browser holds it, of exactly the site it is told with: sent only there, only with https, and never
 * shown to a script. Only the server and the computer of a job ever have one: never a model, an answer of the API, a
 * log or an error.
 */
const PilotCookieSchema = z.strictObject({
  name: z.string().min(1).max(4096),
  value: z.string().max(4096),
  path: z.string().max(1024),
  /** Without it the site meant it to end with the browser. */
  expires: z.number().positive().optional(),
  sameSite: z.enum(["Strict", "Lax", "None"]).optional(),
});
/** How a site knows that somebody signed in there. */
const PilotSignInSchema = z.strictObject({
  site: origin.startsWith("https://"),
  cookies: z.array(PilotCookieSchema).max(200),
});
export type PilotSignIn = z.infer<typeof PilotSignInSchema>;
export const PilotCookiesSchema = PilotSignInSchema.shape.cookies;
const signIns = z.array(PilotSignInSchema).max(PILOT_SITES_MAX);
/**
 * A cookie of the browser that the person had, as it goes to the site of the job. Some companies sign in once for all
 * the sites under one name: `domain` is that name then, with its dot. These go from that computer to the next one of
 * the very same job and are kept nowhere: what is kept at its end is a `PilotCookieSchema`, which none of them fits.
 */
const PilotTheirCookieSchema = PilotCookieSchema.extend({
  domain: z.string().startsWith(".").max(255).optional(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
});
const theirs = z.array(PilotTheirCookieSchema).max(200);
export type PilotTheirs = z.infer<typeof theirs>;
/** How long the person has the browser to themselves. */
export const PILOT_TURN_MS = 10 * 60_000;

export const PilotPageCommandSchema = z.discriminatedUnion("op", [
  /** Opens the page of the job in its empty browser, with the hold on before the first request. */
  z
    .strictObject({
      command,
      op: z.literal("start"),
      job,
      url: PilotStart,
      /** How the site of that address knows the saved login from a job before. */
      signIn: PilotSignInSchema.optional(),
      /** The person signed in there by themselves, in another browser that is gone: what it knew for this address. */
      theirs: theirs.optional(),
      /** Asks to be told when the page was not all there in time, apart from what was stopped. */
      slow: z.literal(true).optional(),
      expiresAt: z.number().int().positive(),
      own: PilotOwnSchema,
      sites,
    })
    .refine(
      ({ signIn, url, sites }) =>
        !signIn || (signIn.site === new URL(url).origin && sites.includes(signIn.site)),
    )
    .refine(
      ({ signIn, theirs = [], url }) =>
        !(signIn && theirs.length) &&
        theirs.every(({ domain }) => !domain || `.${new URL(url).hostname}`.endsWith(domain)),
    ),
  z.strictObject({ command, op: z.literal("capture"), edge: z.literal(1280), sites, since }),
  /** The words of the page at the end of the job, for the bot to check the result. */
  z.strictObject({
    command,
    op: z.literal("report"),
    /** Asks to be told when the text was longer than what comes of it. */
    cut: z.literal(true).optional(),
    longReport: z.literal(true).optional(),
    sites,
    since,
  }),
  z.strictObject({
    command,
    op: z.literal("check"),
    gesture: PilotGestureSchema,
    revision: revision.optional(),
    /** Also seal how the whole page looks and reads, for a gesture a person will be asked about. */
    pin: z.literal(true).optional(),
    /** The gesture is on a password field: find the button that signs in with it. */
    login: z.literal(true).optional(),
    sites,
    since,
  }),
  z
    .strictObject({
      command,
      op: z.literal("act"),
      job,
      gesture: PilotGestureSchema,
      seal: digest,
      revision: revision.optional(),
      pin: digest.optional(),
      submits: z.boolean(),
      /** The other site the card showed. The yes covers what this one gesture sends there. */
      leads: origin.optional(),
      /** The seal of the draft the card showed. */
      draft: digest.optional(),
      /** The card said that the page speaks on a connection it keeps open. */
      line: z.literal(true).optional(),
      /** Open that page again first, at the address with this seal. `pin` then seals its words. */
      reopen: digest.optional(),
      expiresAt: z.number().int().positive(),
      own: PilotOwnSchema,
      sites,
      since,
    })
    .refine((act) => Boolean(act.pin) !== Boolean(act.revision))
    .refine((act) => !(act.leads || act.draft || act.line) || act.pin)
    .refine((act) => !act.reopen || act.line),
  /** Lets out once what the card showed, and nothing else. */
  z.strictObject({
    command,
    op: z.literal("send"),
    job,
    hand,
    expiresAt: z.number().int().positive(),
    own: PilotOwnSchema,
    sites,
    since,
  }),
  /** Signs in with a saved login. The page itself only ever holds marks in place of the values. */
  z.strictObject({
    command,
    op: z.literal("login"),
    job,
    gesture: PilotGestureSchema,
    seal: digest,
    pin: digest,
    site: origin,
    values: z.strictObject({
      username: z.string().min(1).max(256),
      password: z.string().min(1).max(4096),
    }),
    /** Asks to be told when its page asks for the password again. */
    wrong: z.literal(true).optional(),
    expiresAt: z.number().int().positive(),
    own: PilotOwnSchema,
    sites,
    since,
  }),
  /** Opens the page of the job for its person, in an empty browser that Pilot does not go on with. */
  z.strictObject({
    command,
    op: z.literal("open"),
    url: PilotStart,
    /** The supervisor turns this computer off after that, also when nobody asks it to. */
    left: z.number().int().positive().max(PILOT_TURN_MS),
    sites,
    since,
  }),
  /**
   * The job is over: every page where something was stopped is closed, and then the browser is free. What a later
   * server may add is left out here, never refused: the computer has to go off.
   */
  z.object({
    command,
    op: z.literal("end"),
    job,
    /** The sites whose sign-in the server keeps for the next job. */
    keep: z.array(origin).max(PILOT_SITES_MAX).optional(),
    /** The person had this browser: say what it would send to that address, for the next one of this job alone. */
    theirs: PilotStart.optional(),
    /** Pass what the job downloaded to the bot. Only when somebody will be told of it. */
    files: z.literal(true).optional(),
  }),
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
  site: origin,
  pin: digest.optional(),
  /** `long`: more than a card can show, so nobody can say yes to it. */
  draft: z.union([PilotDraftSchema, z.strictObject({ long: z.literal(true) })]).optional(),
});
export type PilotTarget = z.infer<typeof PilotTargetSchema>;
const clock = z.number().int().positive();
const few = z.array(z.string().max(200)).max(5);
/** The most a downloaded file may have, and how many one job passes. */
export const PILOT_FILE_MAX = 25 * 1024 * 1024;
export const PILOT_FILES_MAX = 10;
/** Where they go, inside the Downloads of the bot: a place of their own, so that everybody sees they are of a site. */
export const PILOT_FILES_FOLDER = "Pilot";
/** A file of a job, by its name in that folder, or `why` it did not get there. */
const PilotFileSchema = z.strictObject({
  name: z.string().min(1).max(200),
  why: z.enum(["large", "many", "unfinished", "failed"]).optional(),
});
export type PilotFile = z.infer<typeof PilotFileSchema>;
export const PilotFilesSchema = z.array(PilotFileSchema).max(20);
const PILOT_DOUBTS = [
  "unasked",
  "line",
  "call",
  "more",
  "coming",
  "later",
  "ending",
  "working",
  "answer",
  "leaving",
  "closing",
  "silent",
  "full",
  "tab",
  "worker",
  "crowded",
  "holder",
] as const;
/** How the hold of a job ended. What the computer cannot be `sure` of is told as uncertain. */
const PilotEndedSchema = z.strictObject({
  /** Every page where something was stopped is closed, and nothing left on the way. */
  sure: z.boolean(),
  /** The sites of those pages. */
  closed: few.optional(),
  /** Sites that had asked the browser, before this job, to send something later. That went with their pages. */
  dropped: few.optional(),
  /** Why the request that waited for a yes did not leave. */
  unsent: z.enum(["expired", "moved", "refused"]).optional(),
  /** Nothing was held for this job. */
  none: z.literal(true).optional(),
  late: few.optional(),
  lateOpened: z.literal(true).optional(),
  leaked: z.literal(true).optional(),
  /** Why nobody is sure, for the log of the server: `DOUBTS` in `pilot_end.py` says what each means. A page has no
   * word in it, and an end that is sure and lost nothing has none, so a server of the version before still reads it. */
  why: z.array(z.enum(PILOT_DOUBTS)).max(PILOT_DOUBTS.length).optional(),
  /** For the server alone, and only at a sure end. A site that is missing had more than is kept. */
  kept: signIns.optional(),
  /** For the server alone, which passes it on to the next computer of the job and forgets it. */
  theirs: theirs.optional(),
  files: PilotFilesSchema.optional(),
});
export type PilotEnded = z.infer<typeof PilotEndedSchema>;
export const PilotPageReplySchema = z.union([
  z.strictObject({ ok: z.literal(true), ended: PilotEndedSchema }),
  z
    .strictObject({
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
          site: origin,
        })
        .optional(),
      target: PilotTargetSchema.optional(),
      /** The press that signs in. Missing when this is not a plain form to sign in with. */
      login: PilotGestureSchema.optional(),
      /** `held`: it reached the page, and what it then tried to send did not leave the computer.
       * `asked`: nothing was pressed, because nobody could see what the page would send. */
      done: z.enum(["done", "part", "held", "asked"]).optional(),
      /** The draft left the computer, once. */
      sent: z.literal(true).optional(),
      /** All that was held was to be said on a connection the page keeps open, or nobody could see into one. */
      line: z.literal(true).optional(),
      /** With `part`: the draft left and the site answered. Only what the page wanted to send next stayed. */
      halfway: z.literal(true).optional(),
      /** The draft, or the saved login, left the computer, and the site answered that it does not take it. */
      refused: z.literal(true).optional(),
      /** With `held`: the page had the gesture and was stopped, so the same gesture is not asked about again. */
      stays: z.literal(true).optional(),
      /** With `line`: the words of the page. */
      pin: digest.optional(),
      /** With them: the seal of its address, which is compared before the page is opened again. */
      reopen: digest.optional(),
      /** With `held`: the request that waits for a yes. None when it could not be read or shown whole: then nobody
       * can be asked. `adds` are the parts that the draft does not tell. */
      hand: z
        .strictObject({
          name: hand,
          draft: PilotDraftSchema,
          adds,
          expiresAt: z.number().int().positive(),
        })
        .optional(),
      /** Something of this site, or of the job, was stopped: nobody knows whether the action went through. */
      kept: z.literal(true).optional(),
      /** With `kept`: a plain click opened the page of its link, and only that page was stopped. */
      opened: z.literal(true).optional(),
      /** With `opened`: that left the first page of the job with nothing to read and nothing to press. */
      empty: z.literal(true).optional(),
      /** The first page of the job was not all there when the time for it was over. That says nothing of a stop. */
      slow: z.literal(true).optional(),
      /** Of a login: the site answered it, and then its page still asked for a password. */
      wrong: z.literal(true).optional(),
      /** Where something was stopped after the gesture before had ended. */
      late: few.optional(),
      /** With `late`: that gesture opened the page of a link, and only that page was stopped. */
      lateOpened: z.literal(true).optional(),
      /** Something left while no gesture had a yes. */
      leaked: z.literal(true).optional(),
      /** Where what was held back was going, or the site in front. */
      site: z.string().max(200).optional(),
      /** Sites the page tried to tell something in passing: it was stopped, and nobody is asked. */
      aside: few.optional(),
      page: z
        .strictObject({
          url: z.string().max(2000),
          title: z.string().max(200),
          text: z.string().max(PILOT_LONG_REPORT_MAX),
          /** It shows a password field: nobody is signed in there. */
          asks: z.literal(true).optional(),
          /** Some of the page text was omitted. */
          cut: z.literal(true).optional(),
        })
        .optional(),
    })
    /** An outcome with one part in doubt is in doubt. A reply that says otherwise is not believed at all. */
    .refine(({ done, halfway, refused, ...reply }) => {
      const { sent, kept, opened, empty, late, lateOpened } = reply;
      if ((opened && !kept) || (empty && !opened) || (lateOpened && !late)) return false;
      if (halfway) return done === "part";
      // What the site said for certain stays, also when something else is in doubt.
      if (refused) return !sent && (done === "done" || done === "part");
      return done !== "held" || !sent;
    }),
  z.strictObject({
    ok: z.literal(false),
    /** The browser shows a site nobody said yes to. Nothing of it was read. */
    error: z.literal("freefall_elsewhere"),
    site: origin,
    clock,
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
    error: z.enum([
      "freefall_stopped",
      "freefall_page_asks",
      "freefall_window",
      "freefall_unwatched",
      "freefall_repeats",
    ]),
  }),
]);
export type PilotPageReply = z.infer<typeof PilotPageReplySchema>;

/** Every name of a control together, as a card shows them. Past it the control is never pressed. */
export const PILOT_NAME_MAX = 1500;
/** One gesture that waits for its own yes, with everything the page must still be. */
export const PilotPart = z.enum(["message", "form", "post", "booking", "commit", "risk"]);
const PilotStepSchema = z.strictObject({
  gesture: PilotGestureSchema,
  seal: digest,
  pin: digest,
  site: origin,
  reason: z.enum(["delicate", "unsure", "engine", "sends", "line"]),
  /** Why Freefall asks: what the press may be part of, or a risk it sees. */
  part: PilotPart.optional(),
  submits: z.boolean(),
  role: z.string().max(24),
  name: z.string().max(PILOT_NAME_MAX),
  /** Another site it leads to or sends to. "null" when the page hides which. */
  leads: z.union([origin, z.literal("null")]).optional(),
  downloads: z.literal(true).optional(),
  draft: PilotDraftSchema.optional(),
  adds: adds.optional(),
  /** Its page was stopped at something it said on a connection. The yes opens the
   * address with this seal again, and presses once. */
  reopen: digest.optional(),
  /** The yes is for this one request, which waits on the computer. Nothing is pressed again. */
  hand: hand.optional(),
  /** Something sent on this site lately ended without anyone knowing whether it left. */
  doubt: z.literal(true).optional(),
  /** The saved login this one press uses, exactly as it was when the card was made. */
  login: z
    .strictObject({
      credentialId: z.string().min(1),
      savedAt: z.iso.datetime(),
      name: z.string().min(1).max(200),
      title: z.string().min(1).max(200),
      accountFingerprint: digest,
    })
    .optional(),
});
export type PilotStep = z.infer<typeof PilotStepSchema>;
export type PilotLogin = NonNullable<PilotStep["login"]>;
/**
 * The person signs in by themselves, in a browser where Pilot does nothing meanwhile. `left`: what the job still has
 * of its ten minutes, which stand still until then.
 */
const PilotTurnSchema = z.strictObject({ site: origin, left: z.number().int().positive() });
/**
 * What a card of a Pilot job stands for: the job itself, one gesture of it, one more site, or the person's own turn
 * at the browser.
 */
export const PilotPlanSchema = z
  .strictObject({
    computerId: z.string().min(1),
    boot: z.string().min(1).max(64),
    expiresAt: z.number().int().positive(),
    step: PilotStepSchema.optional(),
    /** The confirmation that started the job a gesture belongs to. */
    job: z.string().min(1).optional(),
    /** The site this yes opens to the job: its first one, or one more. */
    site: origin.optional(),
    signIn: PilotTurnSchema.optional(),
  })
  // A yes to one gesture never opens a site: going on there is another question.
  .refine(({ step, signIn, job, site }) =>
    step || signIn ? job && !site && !(step && signIn) : site,
  );
export type PilotPlan = z.infer<typeof PilotPlanSchema>;
/**
 * On a card that asks the person to sign in by themselves. `again`: the site still asks after they did, and the job is
 * over. `closed`: they did not, and their browser is surely gone.
 */
export const PilotSignInCardSchema = z.object({
  site: z.string().max(200),
  again: z.literal(true).optional(),
  closed: z.literal(true).optional(),
});

export const PILOT_TASK_MAX = 1500;
export const PilotWorkSchema = z.strictObject({
  task: z.string().trim().min(1).max(PILOT_TASK_MAX),
  url: PilotStart.optional(),
});
export type PilotWork = z.infer<typeof PilotWorkSchema>;

/** English on the wire: the apps show their own language for these exact texts. */
export const pilotCardTexts = {
  job: "Let Pilot do this in its own browser?",
  step: "Allow this one action?",
  site: "Let Pilot continue on another site?",
  same: "Same task and same ten minutes. The page led there.",
  minutes: "Normal clicks and typing for ten minutes. It asks again before anything delicate.",
  click: "Press",
  enter: "Press the Enter key",
  key: "Press the key",
  type: "Write",
  scroll: "Page scrolled",
  nameless: "Something without a readable name",
  delicate: "It may send, pay, delete, sign or sign in.",
  submits: "It sends the form.",
  unsure: "Pilot cannot tell what this does.",
  engine: "Freefall asks before this one.",
  message: "This press may be part of sending a message.",
  form: "This press may be part of sending a form.",
  post: "This press may be part of publishing something.",
  booking: "This press may be part of making a booking.",
  commit: "This press may send or pay for something.",
  risk: "Freefall's own check sees a risk here.",
  sends: "The page tried to send something. It was stopped.",
  line: "The site sends something over a connection it keeps open. Pilot cannot see what.",
  reopens:
    "If you say yes, the page opens again and Pilot presses once. What the page sends while it opens is not stopped.",
  leads: "It leads to this site:",
  hidden: "The page hides which site it leads to.",
  downloads: "It downloads a file.",
  plain: "This site is not secure: others on the network could read what you send.",
  draft: "Only this can leave, once:",
  address: "It goes to this address of the site:",
  adds: "The page also sends this without showing it:",
  quiet: "Technical values it sends along:",
  code: "A technical code",
  time: "The time of the send",
  token: "Read inside a signed code",
  words: "Read inside a longer technical value",
  access:
    "Hidden value: it looks like a key, but Pilot cannot be sure. If you did not expect it, say no.",
  length: "Number of characters:",
  left: "The page may leave this out",
  local: "On the bot's computer that is:",
  doubt: "An earlier send on this site may already have gone out. Check before you confirm.",
  login: "Sign in with the saved login",
  password: "The password goes straight to the site. The bot does not see it.",
} as const;

/** The keys Pilot may have to ask about, other than Enter. */
const pilotKeyNames: Partial<Record<z.infer<typeof PilotKey>, string>> = {
  tab: "Tab",
  "shift+tab": "Shift+Tab",
  escape: "Esc",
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
  visible(value.trim())
    .replace(/\r\n|[\r\n\u2028\u2029]/g, "↵")
    .replace(/\t/g, "⇥");

/** Words of the page, whole. Every line has a sign before it, so none can pass for one of ours. */
const quoted = (value: string, sign = "│") =>
  visible(value)
    .replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, "\n")
    .replaceAll("\t", "⇥")
    .split("\n")
    .map((text) => `${sign} ${text}`);

function draftField({ kind, value, said, size }: PilotDraft["fields"][number]) {
  switch (kind) {
    case "secret":
      return "••••";
    case "file":
      return `${value} (${size ?? 0} B)`;
    case "choice":
      return said && said !== value && value !== "on" ? `${said} (${value})` : said || value;
    default:
      return value;
  }
}

/** Values beside the message. What the server says of one has a sign of its own, `◦`. */
const addLines = (more: PilotAdd[]) =>
  more.flatMap(({ name, value, what, length, local }) => [
    ...quoted(line(name) || "—", "▸"),
    ...(value ? quoted(value) : []),
    ...(what ? [`◦ ${pilotCardTexts[what]}`] : []),
    ...(length ? [`◦ ${pilotCardTexts.length}`, ...quoted(`${length}`)] : []),
    ...(local ? [`◦ ${pilotCardTexts.local}`, ...quoted(local)] : []),
  ]);

/** The whole message, field by field, then where it goes and what goes with it without being shown. */
function draftLines({ draft, adds: more = [] }: PilotStep) {
  if (!draft) return [];
  const { title, fields, unseen } = draft;
  const placed = (list: PilotAdd[]) => list.filter(({ what }) => what === "address");
  // Where it goes for certain, once the page tried to send it, takes the place of what the form says.
  const places = placed(more).length ? placed(more) : placed(unseen);
  const loud = [...unseen.filter(({ quiet }) => !quiet), ...more].filter(
    ({ what }) => what !== "address",
  );
  const quiet = unseen.filter((one) => one.quiet);
  return [
    pilotCardTexts.draft,
    ...(title ? quoted(title, "▪") : []),
    ...fields.flatMap((field) => [
      ...quoted(line(field.label) || "—", "▸"),
      ...quoted(draftField(field)),
    ]),
    ...(places.length
      ? [pilotCardTexts.address, ...places.flatMap(({ value }) => quoted(value))]
      : []),
    ...(loud.length ? [pilotCardTexts.adds, ...addLines(loud)] : []),
    ...(quiet.length ? [pilotCardTexts.quiet, ...addLines(quiet)] : []),
  ];
}

/** A site as a person reads it. Only one without a lock shows how it is reached. */
export const pilotSite = (site: string) => site.replace(/^https:\/\//, "");
const plain = (...sites: Array<string | undefined>) =>
  sites.some((site) => site?.startsWith("http:")) ? [pilotCardTexts.plain] : [];

/**
 * What the person reads. For one gesture: the site, what it does, what it writes or the key, the
 * control, where it leads, why it is asked and the whole of what it would send.
 */
export function pilotCard(work: PilotWork, plan: PilotPlan) {
  const { step, signIn } = plan;
  if (signIn)
    return { title: `Sign in to ${pilotSite(signIn.site)}, then press “I’m done”.`, detail: "" };
  if (!step && plan.job)
    return {
      title: pilotCardTexts.site,
      detail: [pilotSite(plan.site!), ...plain(plan.site!), pilotCardTexts.same].join("\n"),
    };
  if (!step)
    return {
      title: pilotCardTexts.job,
      detail: [
        work.task,
        work.url ?? pilotSite(plan.site!),
        ...plain(plan.site!),
        pilotCardTexts.minutes,
      ].join("\n"),
    };
  const { gesture, login } = step;
  if (login)
    return {
      title: pilotCardTexts.step,
      detail: [
        line(pilotSite(step.site)),
        pilotCardTexts.login,
        line(login.title),
        pilotCardTexts.password,
      ].join("\n"),
    };
  const what =
    gesture.kind === "type"
      ? [pilotCardTexts.type, line(gesture.text)]
      : gesture.kind === "press"
        ? gesture.key === "enter"
          ? [pilotCardTexts.enter]
          : [pilotCardTexts.key, pilotKeyNames[gesture.key] ?? gesture.key]
        : [pilotCardTexts[gesture.kind]];
  return {
    title: pilotCardTexts.step,
    detail: [
      line(pilotSite(step.site)),
      ...what,
      // What happens to be under the pointer says nothing about it.
      ...(gesture.kind === "scroll" ? [] : [line(step.name) || pilotCardTexts.nameless]),
      ...(step.leads === "null"
        ? [pilotCardTexts.hidden]
        : step.leads
          ? [pilotCardTexts.leads, line(pilotSite(step.leads))]
          : []),
      ...(step.downloads ? [pilotCardTexts.downloads] : []),
      ...plain(step.site, step.leads),
      ...(step.reopen ? [pilotCardTexts.sends] : []),
      pilotCardTexts[
        step.submits && (step.reason === "unsure" || step.reason === "engine")
          ? "submits"
          : step.reason
      ],
      ...(step.part ? [pilotCardTexts[step.part]] : []),
      ...(step.reopen ? [pilotCardTexts.reopens] : []),
      ...(step.doubt ? [pilotCardTexts.doubt] : []),
      ...draftLines(step),
    ].join("\n"),
  };
}
