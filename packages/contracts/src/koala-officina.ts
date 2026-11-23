import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, «Officina» (23/11/2026), asked by the owner: the chats Johnny follows are «tavoli»
 * and have a section of their own at the top of the sidebar. A person is told once that Johnny
 * reads every message of a table, and confirms with «Ho capito».
 */
export const KoalaOfficinaPreviewSchema = z.object({
  threadId: Id,
  /** The last thing said at the table, cut short. */
  text: z.string(),
  by: z.string(),
  at: IsoDate.nullable(),
  acknowledged: z.boolean(),
});
export type KoalaOfficinaPreview = z.infer<typeof KoalaOfficinaPreviewSchema>;

export const KoalaOfficinaOverviewSchema = z.object({
  /** Johnny is turned on here and has an account in the space: the section exists. */
  enabled: z.boolean(),
  /** One line per table this person reads; titles and unread marks come with the chat list. */
  tables: z.array(KoalaOfficinaPreviewSchema),
  /** A person of the company may make a table; a guest may not. */
  canCreate: z.boolean(),
  /** For «Nuovo tavolo»: the other people of the company. Johnny's accounts are always added. */
  people: z.array(z.object({ id: Id, name: z.string(), johnny: z.boolean() })),
});
export type KoalaOfficinaOverview = z.infer<typeof KoalaOfficinaOverviewSchema>;

export const KoalaOfficinaChatSchema = z.object({
  table: z.boolean(),
  acknowledged: z.boolean(),
});
export type KoalaOfficinaChat = z.infer<typeof KoalaOfficinaChatSchema>;

export const KOALA_OFFICINA_TITLE_MAX = 160;
export const KOALA_OFFICINA_PEOPLE_MAX = 50;

export const koalaOfficinaContract = {
  overview: oc.input(z.strictObject({})).output(KoalaOfficinaOverviewSchema),
  chat: oc.input(z.strictObject({ threadId: Id })).output(KoalaOfficinaChatSchema),
  acknowledge: oc.input(z.strictObject({ threadId: Id })).output(KoalaOfficinaChatSchema),
  create: oc
    .input(
      z.strictObject({
        title: z.string().trim().min(1).max(KOALA_OFFICINA_TITLE_MAX),
        botId: Id,
        people: z.array(Id).max(KOALA_OFFICINA_PEOPLE_MAX),
      }),
    )
    .output(z.object({ threadId: Id, botId: Id })),
};
