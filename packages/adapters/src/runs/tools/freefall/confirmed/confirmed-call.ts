import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorTool,
} from "@secondfire/adapter-kit";
import type { MessageBlock, OutgoingDraft } from "@secondfire/contracts";
import { isSecondfirePilot } from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { storedMessageBlocks } from "@secondfire/db";
import type { ApprovalCardOptions } from "../../../../approvals/approval-ask.js";
import { outgoingDraftForApproval } from "../../../../approvals/approval-ask.js";
import type { RunContext } from "../../../assembly/run-context.js";
import { refusal } from "../../../turn/tool-refusal.js";
import type { ToolCall } from "../../run-tool-gate.js";
import {
  CHANGED,
  NOT_REACHED,
  REFUSED,
  UNCERTAIN,
  UNSHOWABLE,
} from "../mandatory-actions.prompt.js";
import type { Action, Leaving } from "./action-fingerprint.js";
import { actionsOf, lookAt } from "./action-fingerprint.js";
import { rememberingReader } from "./attachments.js";
import type { Reply } from "./group-outcome.js";
import { outcomeOf } from "./group-outcome.js";
import type { ActionProgress } from "./group-progress.js";
import { saveProgress } from "./group-progress.js";
import { touchesHeldDraft } from "./held-drafts.js";

type Ask = Extract<MessageBlock, { kind: "ask" }>;
type Refused = { error: string };
type Gated = { card: ApprovalCardOptions; tool: ConnectorTool | undefined };

const gated = new WeakMap<ToolCall, Gated>();

/** Remembers what the gate knew of a call, for the check right before the call leaves. */
export function rememberGate(
  call: ToolCall,
  card: ApprovalCardOptions,
  tool: ConnectorTool | undefined,
) {
  gated.set(call, { card, tool });
}

async function answeredCard(ctx: RunContext, effectId: string): Promise<Ask | undefined> {
  const messages = await ctx.deps.prisma.message.findMany({
    where: { runId: ctx.runId, role: "bot" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, blocks: true },
  });
  return messages
    .flatMap((message) => storedMessageBlocks(message))
    .find((block): block is Ask => block.kind === "ask" && block.approvalEffectId === effectId);
}

/** An empty field and one left out are the same to the person. */
const filled = (values: object | undefined) =>
  stableJsonValue(Object.fromEntries(Object.entries(values ?? {}).filter(([, value]) => value)));

/** Whether an edited draft card holds the very text and recipients the call carries. */
const sameDraft = (
  ctx: RunContext,
  { name, args }: ToolCall,
  card: ApprovalCardOptions,
  { values }: OutgoingDraft,
) => filled(outgoingDraftForApproval(name, card, args, ctx.secrets)?.values) === filled(values);

/**
 * Runs a gated connector call. Each remote call is checked by the connector itself right before it
 * leaves, after everything it prepares: a mandatory action must still be, in its operation,
 * arguments, account, email and files, the one the person saw. The actions of a group leave one at
 * a time, and the first that does not succeed for sure stops the rest.
 */
export async function* confirmedCall(
  ctx: RunContext,
  call: ToolCall,
  connectorCall: ConnectorCall,
  context: AdapterContext,
): AsyncGenerator<ConnectorEvent> {
  const connector = ctx.deps.connector!;
  const known = gated.get(call);
  if (!isSecondfirePilot() || !known) {
    yield* connector.execute(connectorCall, context);
    return;
  }
  const { card, tool } = known;
  const effectId = call.applied?.effect.id;
  const actions = actionsOf(call, card);
  const mandatory = Boolean(card.mandatoryActions?.length);
  const shown = mandatory && effectId ? await answeredCard(ctx, effectId) : undefined;

  const problemWith = async (index: number, leaving: Leaving): Promise<Refused | undefined> => {
    const own = mandatory ? [actions[index]!] : actions;
    if (await touchesHeldDraft(ctx, own, tool, effectId, leaving.account))
      return refusal("approval_held", UNSHOWABLE.held);
    if (!mandatory) return;
    const editable = shown?.outgoingDraft;
    const expected = shown?.secondfireGate?.fingerprints?.[index];
    const now =
      expected && (!editable || sameDraft(ctx, call, card, editable))
        ? await lookAt(ctx, call, card, own[0]!, { editable, leaving })
        : undefined;
    return now && "fingerprint" in now && now.fingerprint === expected
      ? undefined
      : refusal("approval_changed", CHANGED);
  };

  async function* run(
    index: number,
    one: ConnectorCall,
    trip: Trip = {},
  ): AsyncGenerator<ConnectorEvent> {
    const read = context.readComputerFile;
    const reader = read && rememberingReader(read);
    const events = connector.execute(one, {
      ...context,
      ...(reader ? { readComputerFile: reader.read } : {}),
      confirmCall: async (account, before) => {
        trip.refused = await problemWith(index, { account, files: reader?.files ?? [] });
        if (trip.refused) throw new Error(trip.refused.error);
        trip.left = !before;
      },
      answered: (tool, answer) => {
        trip.answered = { tool, answer };
      },
    });
    for await (const event of events) if (!trip.refused) yield event;
    if (trip.refused) yield { type: "result", data: trip.refused };
  }

  if (!mandatory || actions.length === 1) {
    yield* run(0, connectorCall);
    return;
  }
  yield* eachInTurn(
    actions,
    (index, trip) =>
      run(
        index,
        {
          ...connectorCall,
          args: actions[index]!.alone,
          executionId: `${connectorCall.executionId}:${index}`,
        },
        trip,
      ),
    async (results) => {
      if (effectId) await saveProgress(ctx.deps.prisma, { id: effectId, kind: call.name }, results);
    },
  );
}

/** What is known of one action on its way: the server stopped it, it left, the service answered. */
interface Trip extends Pick<Reply, "answered"> {
  refused?: Refused;
  left?: boolean;
}

/**
 * One answer for the whole group, that says of every action how far it got. The next one leaves
 * only when the one before succeeded for sure.
 */
async function* eachInTurn(
  actions: readonly Action[],
  run: (index: number, trip: Trip) => AsyncGenerator<ConnectorEvent>,
  save: (results: readonly ActionProgress[]) => Promise<void>,
): AsyncGenerator<ConnectorEvent> {
  const results: (ActionProgress & { data?: unknown; error?: string })[] = [];
  const names = actions.map(({ action }) => action);
  const waiting = (from: number) =>
    names.slice(from).map((action) => ({ action, status: "not_started" as const }));
  let stopped: (Refused & { uncertain?: true }) | undefined;
  for (const [index, action] of names.entries()) {
    await save([
      ...results.map((one) => ({ action: one.action, status: one.status })),
      { action, status: "uncertain" },
      ...waiting(index + 1),
    ]);
    const trip: Trip = {};
    let last: ConnectorEvent | undefined;
    for await (const event of run(index, trip)) {
      if (event.type === "result" || event.type === "error") last = event;
      else yield event;
    }
    // A server that stops to ask something is checked again on its way back: part of it may be done.
    const later = trip.refused ? "uncertain" : outcomeOf({ last, ...trip });
    const status = trip.left ? later : "not_started";
    const data = last?.type === "result" && !trip.refused ? { data: last.data } : {};
    if (status === "done") {
      results.push({ action, status, ...data });
      continue;
    }
    const said = last?.type === "error" ? last.message : undefined;
    const why = { refused: REFUSED, uncertain: UNCERTAIN, not_started: undefined }[status];
    stopped = (status === "not_started" && trip.refused) || {
      error: [why, said].filter(Boolean).join(" ") || NOT_REACHED,
    };
    results.push({ action, status, error: stopped.error, ...data });
    if (status === "uncertain") stopped.uncertain = true;
    results.push(...waiting(index + 1).map((one) => ({ ...one, error: NOT_REACHED })));
    break;
  }
  yield { type: "result", data: stopped ? Object.assign(stopped, { results }) : { results } };
}
