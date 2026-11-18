import type { MessageBlock } from "@rakazo/contracts";
import { KoalaEmailDraftInputSchema } from "@rakazo/contracts";
import { redactSecrets } from "@rakazo/core";
import { isUniqueViolation } from "@rakazo/db";
import { koalaRedactDraftMetadata } from "./koala-access-email-redaction.js";
import { publishMessage } from "./runs/assembly/run-messages.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";

export const koalaEmailDraftTools: ToolHandlers = {
  async koala_prepare_email(ctx, call) {
    const draft = KoalaEmailDraftInputSchema.parse(call.args);
    const block: Extract<MessageBlock, { kind: "text" }> = {
      kind: "text",
      text: `${draft.subject}\n\n${draft.body}`,
      koalaEmailDraft: { ...draft, botName: ctx.bot.name },
    };
    const safe: MessageBlock = {
      kind: "text",
      text: redactSecrets(block.text, ctx.secrets),
      ...koalaRedactDraftMetadata(block, ctx.secrets),
    };
    const clientNonce = `koala-email-draft:${call.effectKey}`;
    let message: { id: string } | null;
    try {
      message = await publishMessage(ctx.deps, ctx.run, "bot", [safe], undefined, clientNonce);
    } catch (error) {
      // A resumed tool call must reuse its committed draft, even if its result was lost.
      if (!isUniqueViolation(error)) throw error;
      message = await ctx.deps.prisma.message.findFirst({
        where: { threadId: ctx.run.threadId, runId: ctx.run.id, clientNonce },
        select: { id: true },
      });
      if (!message) throw error;
    }
    return call.finish({ draft: true, sent: false, messageId: message?.id ?? null });
  },
};
