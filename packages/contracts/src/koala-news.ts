import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the owner asked that every update be told to
 * everyone, people and agents, like a notice board. One board for the whole installation: every
 * person reads it, with their own read and unread marks; only the operator writes it (the
 * koala-news.js command on the server, or koalaJohnny/publishNews for Johnny's account).
 */
export const KOALA_NEWS_READ_TOOL = "read_news";
/** How many days of entries every agent finds in its system context. */
export const KOALA_NEWS_AGENT_DAYS = 7;
/** At most this many entries in the agents' context, newest first. */
export const KOALA_NEWS_AGENT_MAX = 20;
/** The «Novità di oggi» card lists only entries that reached the board in these last days. */
export const KOALA_NEWS_CARD_DAYS = 7;
/** Older entries count as read, so a person who joins later does not find months of dots. */
export const KOALA_NEWS_UNREAD_DAYS = 30;

export const KOALA_NEWS_LIMITS = {
  key: 120,
  title: 120,
  summary: 240,
  text: 4_000,
  howTo: 2_000,
  images: 4,
  imageAlt: 200,
  imageSrc: 300,
} as const;

/**
 * An image of the app itself, served by the web app (`/koala-novita/…`): never an outside address,
 * so opening the board loads nothing from another site.
 */
const KoalaNewsImageSrc = z
  .string()
  .trim()
  .max(KOALA_NEWS_LIMITS.imageSrc)
  .regex(/^\/koala-novita\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:png|jpe?g|webp|svg)$/, {
    message: "An image is a file of the app under /koala-novita/ (png, jpg, webp or svg)",
  });

export const KoalaNewsImageSchema = z.object({
  src: KoalaNewsImageSrc,
  alt: z.string().trim().min(1).max(KOALA_NEWS_LIMITS.imageAlt),
});
export type KoalaNewsImage = z.infer<typeof KoalaNewsImageSchema>;

/** What the operator writes. The same key again updates the entry instead of adding another. */
export const KoalaNewsPublishInputSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(KOALA_NEWS_LIMITS.key)
    .regex(/^[a-z0-9][a-z0-9:._-]*$/, {
      message: "The key uses lowercase letters, digits and : . _ -",
    }),
  /** When the change reached the installation; now when absent. */
  publishedAt: IsoDate.optional(),
  title: z.string().trim().min(1).max(KOALA_NEWS_LIMITS.title),
  /** One short line, the one agents find in their context. */
  summary: z.string().trim().min(1).max(KOALA_NEWS_LIMITS.summary),
  /** The simple explanation: what changes for people and for agents. */
  text: z.string().trim().min(1).max(KOALA_NEWS_LIMITS.text),
  /** «Come si usa», with an example. Optional for a short fix. */
  howTo: z.string().trim().max(KOALA_NEWS_LIMITS.howTo).default(""),
  images: z.array(KoalaNewsImageSchema).max(KOALA_NEWS_LIMITS.images).default([]),
});
export type KoalaNewsPublishInput = z.input<typeof KoalaNewsPublishInputSchema>;
export type KoalaNewsPublishData = z.output<typeof KoalaNewsPublishInputSchema>;

export const KoalaNewsEntrySchema = z.object({
  id: Id,
  key: z.string(),
  publishedAt: z.string(),
  title: z.string(),
  summary: z.string(),
  text: z.string(),
  howTo: z.string(),
  images: z.array(KoalaNewsImageSchema),
  /** Whether the person reading the board opened this entry. */
  read: z.boolean(),
});
export type KoalaNewsEntry = z.infer<typeof KoalaNewsEntrySchema>;

export const KoalaNewsCardSchema = z.object({
  /** Unread entries that reached the installation since the card last showed, newest first. */
  entries: z.array(KoalaNewsEntrySchema),
});

export const koalaNewsContract = {
  /** The board, newest first, with this person's read marks and how many are unread. */
  list: oc
    .input(z.object({ limit: z.number().int().min(1).max(200).optional() }).optional())
    .output(z.object({ entries: z.array(KoalaNewsEntrySchema), unread: z.number().int() })),
  /** How many entries this person has not opened: the dot on the bell and the account. */
  unread: oc.output(z.object({ unread: z.number().int() })),
  /** One entry, in full. */
  get: oc.input(z.object({ id: Id })).output(KoalaNewsEntrySchema),
  /** Mark entries as read for this person; without ids, every entry. */
  markRead: oc
    .input(z.object({ ids: z.array(Id).min(1).max(200).optional() }))
    .output(z.object({ unread: z.number().int() })),
  /**
   * «Novità di oggi»: the entries to show once after an update. Asking for it is showing it: the
   * same entries never come back in the card, even on another device.
   */
  card: oc.output(KoalaNewsCardSchema),
};

/** Johnny's way to write the board (koalaJohnny/publishNews): an entry by its key. */
export const koalaJohnnyNewsContract = {
  publishNews: oc
    .input(KoalaNewsPublishInputSchema)
    .output(z.object({ ok: z.literal(true), id: Id, created: z.boolean() })),
};
