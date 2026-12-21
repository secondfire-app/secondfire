import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { MessageBlock, SecondfireFreefallActionKind } from "@rakazo/contracts";
import { ALLOW_ANY_SITE_ANSWER, FreefallPlanSchema, matchesFreefallCard } from "@rakazo/contracts";
import {
  ClientError,
  freefallCompany,
  freefallOnceOnly,
  freefallSingleUseInput,
  isApprovalAskBlock,
  isFreefallEnabled,
  isRecord,
} from "@rakazo/core";
import { saveStandingApproval } from "../../bots/approval-settings.js";
import {
  enrollment,
  isPrivateComputer,
  lockPilot,
  pilotConfirmationValid,
} from "../../computers/secondfire-freefall-access.js";
import {
  answerKind,
  rememberFreefallOrigin,
  saveFreefallAllowRule,
  validEngineAnswer,
} from "../../computers/secondfire-freefall-rules.js";
import { saveTemporaryGrant } from "../../computers/secondfire-freefall-temporary.js";
import type { Prisma } from "../../database/client.js";
import { accountPreferencesChangesScope, publishSpaceChange } from "../../spaces/space-changes.js";
import type { AnswerRunInput, PauseRunForInput } from "../thread-ask.js";

export const runFields = {
  id: true,
  spaceId: true,
  routineId: true,
  threadId: true,
  sourceMessage: { select: { role: true } },
  thread: { select: { id: true, groupId: true, externalConversationId: true } },
} as const;

type Card = Extract<MessageBlock, { kind: "ask" }>;
type Effect = Parameters<typeof saveTemporaryGrant>[3];

// A card can outlive a change of computer or company. Check again in the
// answer transaction, but always let the owner stop a stale proposal.
export function forAnswer(
  tx: Prisma.TransactionClient,
  input: AnswerRunInput,
  run: Parameters<typeof saveTemporaryGrant>[2],
  card: Card,
) {
  const { answer, answeredByUserId: userId, spaceId } = input;
  const computer = card.computerProposal && isApprovalAskBlock(card);
  const temporary = computer && answer === "ten_minutes";
  const always = computer && answer === "always";
  const owner = { spaceId, userId, botId: run.botId };
  let actionKind: SecondfireFreefallActionKind | null = null;
  const grant = {
    always,
    get standingAnswer() {
      return actionKind ? "always" : "allow";
    },
    get saved() {
      return Boolean(temporary || actionKind);
    },
    async valid(effect: Effect & { createdAt?: Date }) {
      if (answer === "deny") return true;
      // A card asked under an earlier Pilot activation grants nothing. The lock
      // keeps the activation until this answer commits.
      const sensitive = freefallOnceOnly(effect.kind);
      if (computer || sensitive) {
        if (
          !(await lockPilot(tx, owner, "answer")) ||
          !(await pilotConfirmationValid(tx, { ...owner, userId: run.userId }, effect))
        )
          return false;
      }
      if (sensitive && answer !== "allow") return false;
      const { request } = effect;
      if (temporary && (!isRecord(request) || !("freefallEngine" in request))) return false;
      if (
        (answer === "always" || answer === ALLOW_ANY_SITE_ANSWER) &&
        isFreefallEnabled() &&
        (computer || (isRecord(request) && (request.purchaseApproval || request.cardApproval))) &&
        freefallSingleUseInput(effect.kind, request)
      )
        return false;
      if (always && run.userId !== userId) return false;
      if (isRecord(request) && "freefallEngine" in request) {
        const parsed = FreefallPlanSchema.safeParse(request.freefallEngine);
        if (!parsed.success) return false;
        const plan = parsed.data;
        const target = enrollment(owner);
        if (
          !computer ||
          effect.kind !== "browser_act" ||
          !isFreefallEnabled() ||
          !validEngineAnswer(request, answer, run.userId === userId) ||
          !target ||
          target.deviceId ||
          target.site !== plan.site ||
          target.company !== plan.company ||
          !matchesFreefallCard(plan, {
            ...card,
            allowAlways: card.actions?.some((action) => action.id === "always"),
          }) ||
          !(await isPrivateComputer(tx, owner, plan.computerId))
        )
          return false;
      } else if (card.engineExpiresAt) return false;
      if (always) actionKind = await answerKind(tx, run, effect, card.site);
      return true;
    },
    async saveStanding(
      target: Parameters<typeof saveStandingApproval>[2],
      batch: Prisma.JsonValue,
    ) {
      const rule = await saveStandingApproval(tx, owner, target);
      if (!batch) await rememberFreefallOrigin(tx, run, rule);
    },
    // Only the transaction that won the answer and effect claims can grant access.
    async save(effect: Effect) {
      if (temporary && !(await saveTemporaryGrant(tx, input, run, effect, card)))
        throw new ClientError("CONFLICT", "This temporary permission is no longer available.");
      if (actionKind)
        await saveFreefallAllowRule(tx, {
          ...owner,
          actionKind,
          site: card.site,
          company: freefallCompany(effect.request),
        });
    },
  };
  return { grant, approvalAnswer: temporary ? "allow" : answer };
}

export function notify(realtime: RealtimeFanout | undefined, input: AnswerRunInput) {
  return publishSpaceChange(
    realtime,
    accountPreferencesChangesScope(input.answeredByUserId),
    "preferences",
  );
}

export function pauseResult(
  input: PauseRunForInput,
  { continuationRunId, messageId }: { continuationRunId: string | null; messageId: string },
) {
  const proposal = input.blocks.some((block) => block.kind === "ask" && block.computerProposal);
  return { continuationRunId, ...(proposal ? { messageId } : {}) };
}
