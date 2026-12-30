import type { RealtimeFanout } from "@secondfire/adapter-kit";
import type { MessageBlock, SecondfireFreefallActionKind } from "@secondfire/contracts";
import {
  ALLOW_ANY_SITE_ANSWER,
  FreefallPlanSchema,
  matchesFreefallCard,
} from "@secondfire/contracts";
import {
  approvalCardExpires,
  ClientError,
  freefallCompany,
  freefallOnceOnly,
  freefallSingleUseInput,
  isApprovalAskBlock,
  isFreefallEnabled,
  isRecord,
  isSecondfirePilot,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  toolAllowsStandingApproval,
  toolRequiresApproval,
  unattendedApprovalExpireAfterMs,
} from "@secondfire/core";
import { browserWorkAnswer, saveBrowserWork } from "../../computers/secondfire-browser-work.js"; // SECONDFIRE: browser-work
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
import {
  pilotCardLogin,
  pilotLoginMayStand,
  savePilotLogin,
} from "../../computers/secondfire-pilot-logins.js";
import { answerPilotWork, pilotCardOpen } from "../../computers/secondfire-pilot-work.js";
import type { Prisma } from "../../database/client.js";
import { accountPreferencesChangesScope, publishSpaceChange } from "../../spaces/space-changes.js";
import { outgoingDraftAnswerWantsAlways } from "../outgoing-draft.js";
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

/**
 * When the card ends. A card of an older version does not say it: it was posted in the transaction
 * that scheduled its end, so the time of its message is where that wait began.
 */
async function deadline(
  tx: Prisma.TransactionClient,
  card: Card,
  trigger: string,
  messageId: string,
): Promise<number | undefined> {
  if (card.secondfireGate) return card.secondfireGate.expiresAt;
  if (card.engineExpiresAt) return card.engineExpiresAt;
  const wait = card.computerProposal
    ? SECONDFIRE_FREEFALL_EXPIRY_MS
    : approvalCardExpires(trigger)
      ? unattendedApprovalExpireAfterMs()
      : undefined;
  if (wait === undefined) return;
  const message = await tx.message.findUnique({
    where: { id: messageId },
    select: { createdAt: true },
  });
  return message ? message.createdAt.getTime() + wait : undefined;
}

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
  const work = answer === "browser_work" && card.browserWork && isApprovalAskBlock(card); // SECONDFIRE: browser-work
  const temporary = computer && answer === "ten_minutes";
  const always = computer && answer === "always";
  const owner = { spaceId, userId, botId: run.botId };
  let actionKind: SecondfireFreefallActionKind | null = null;
  let login: ReturnType<typeof pilotCardLogin>;
  const grant = {
    work, // SECONDFIRE: browser-work
    always,
    get standingAnswer() {
      return actionKind ? "always" : "allow";
    },
    get saved() {
      return Boolean(work || temporary || actionKind || login);
    },
    /**
     * An older card could offer a permanent yes to an app's action without knowing what it does, so
     * for an app that yes counts once. A tool of the product is judged by its name.
     */
    mayStand(tool: string | { path: string }) {
      const name = typeof tool === "string" ? tool : tool.path;
      return (
        toolAllowsStandingApproval(name) &&
        (!isSecondfirePilot() || Boolean(card.secondfireGate) || toolRequiresApproval(name, false))
      );
    },
    async valid(effect: Effect) {
      // A late no only stops what is already over.
      if (answer === "deny") return true;
      if (work && (userId !== run.userId || !browserWorkAnswer(card, effect))) return false; // SECONDFIRE: browser-work
      if (isSecondfirePilot()) {
        const ends = await deadline(tx, card, run.trigger, input.messageId);
        if (ends !== undefined && Date.now() >= ends) return false;
      }
      // A card asked under an earlier Pilot activation grants nothing. The lock
      // keeps the activation until this answer commits.
      const sensitive = freefallOnceOnly(effect.kind);
      if (computer || sensitive) {
        if (
          !(await lockPilot(tx, owner, "answer")) ||
          !(await pilotConfirmationValid(tx, { ...owner, id: run.id, userId: run.userId }, effect))
        )
          return false;
      }
      // "Send" on an editable email carries the text the person saw, and says when it is for good.
      const once = card.outgoingDraft
        ? !outgoingDraftAnswerWantsAlways(answer)
        : answer === "allow";
      if (sensitive && !once) return false;
      // Pilot works for the person who asked, so nobody else gives it the bot's screen.
      const { request } = effect;
      if (effect.kind === "pilot_work") {
        if (run.userId !== userId || !pilotCardOpen(request)) return false;
        // A yes for good exists only for a saved login, and only where the card offered it.
        if (always && card.actions?.some(({ id }) => id === "always"))
          login = pilotCardLogin(request);
        if (answer !== "allow" && !(login && (await pilotLoginMayStand(tx, run, login))))
          return false;
      }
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
    async rememberStanding(
      rule: Parameters<typeof rememberFreefallOrigin>[2],
      batch: Prisma.JsonValue,
    ) {
      if (!batch) await rememberFreefallOrigin(tx, run, rule);
    },
    // Only the transaction that won the answer and effect claims can grant access.
    async save(effect: Effect) {
      if (effect.kind === "pilot_work")
        await answerPilotWork(tx, { ...run, spaceId }, effect, {
          allowed: answer !== "deny",
          by: userId,
          expired: input.expired,
        });
      if (work) await saveBrowserWork(tx, run, effect, card); // SECONDFIRE: browser-work
      if (login) await savePilotLogin(tx, run, login, effect.id);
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
  return { grant, approvalAnswer: work || temporary ? "allow" : answer };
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
