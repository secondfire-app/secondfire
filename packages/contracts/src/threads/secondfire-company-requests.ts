import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "../ids.js";
import { HomeRequestPage } from "./secondfire-home-requests.js";

const Cursor = z.object({
  scope: Id,
  spaceId: Id,
  before: HomeRequestPage.shape.before,
  // Only Spaces that already returned links need to be checked again.
  sources: z.array(Id).optional(),
});

const Link = z.discriminatedUnion("kind", [
  // A link opens the original request in its own Space. Never carry the full block, an
  // attachment, a decision, or the permission to answer it into a different Space.
  z.object({
    kind: z.literal("card"),
    botId: Id,
    id: Id,
    createdAt: IsoDate,
    title: z.string().optional(),
    connect: z.literal(true).optional(),
    marked: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal("screen"),
    botId: Id,
    groupId: Id.nullable(),
    threadId: Id,
  }),
]);

const Source = z.object({ spaceId: Id, name: z.string(), requests: z.array(Link) });
const Page = z.object({ sources: z.array(Source), next: Cursor.optional() });

export type CompanyRequestCursor = z.infer<typeof Cursor>;
export type CompanyRequestsPage = z.infer<typeof Page>;
export type CompanyRequestLink = z.infer<typeof Link>;

/** Other Spaces of the current company. The open Space already has its own queue. */
export const companyRequests = oc
  .input(z.object({ cursor: Cursor.optional() }))
  .output(Page.nullable());
