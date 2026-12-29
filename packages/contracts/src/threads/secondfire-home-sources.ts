import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";

/** Only local connection state. No addresses, account names or records from connected apps. */
const Sources = z.object({ mail: z.boolean(), calendar: z.boolean(), invoices: z.boolean() });
export type HomeSources = z.infer<typeof Sources>;
export const homeSources = oc.input(z.object({ botId: Id })).output(Sources);
