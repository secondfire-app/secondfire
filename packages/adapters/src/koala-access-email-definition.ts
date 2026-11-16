import type { ConnectorTool } from "@rakazo/adapter-kit";
import { KoalaEmailDraftInputSchema } from "@rakazo/contracts";
import { z } from "zod";

export const koalaEmailDraftDefinition: ConnectorTool = {
  name: "koala_prepare_email",
  description:
    "Prepare an email draft in the conversation, with Copy and Open in mail buttons. This never sends mail, changes a mailbox, or opens an app. Use it when asked to prepare an email, including when this person's access does not permit sending. Explain that boundary in one sentence first. Supply subject and body in the person's language; leave to empty if no recipient is known.",
  readOnly: true,
  inputSchema: z.toJSONSchema(KoalaEmailDraftInputSchema, { io: "input" }),
};
