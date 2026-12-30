import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorTool,
} from "@secondfire/adapter-kit";
import type { MessageBlock, OutgoingDraft } from "@secondfire/contracts";
import { isRecord, isSecondfirePilot } from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { storedMessageBlocks } from "@secondfire/db";
import type { ApprovalCardOptions } from "../../../../approvals/approval-ask.js";
import { outgoingDraftForApproval } from "../../../../approvals/approval-ask.js";
import type { RunContext } from "../../../assembly/run-context.js";
import { refusal } from "../../../turn/tool-refusal.js";
import type { ToolCall } from "../../run-tool-gate.js";
import { CHANGED, NOT_REACHED, UNSHOWABLE } from "../mandatory-actions.prompt.js";
import type { Action, Leaving } from "./action-fingerprint.js";
import { actionsOf, lookAt } from "./action-fingerprint.js";
import { rememberingReader } from "./attachments.js";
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
 * a time, and the first that does not run stops the rest.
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
    if (await touchesHeldDraft(ctx, own, tool, effectId))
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

  async function* run(index: number, one: ConnectorCall): AsyncGenerator<ConnectorEvent> {
    const read = context.readComputerFile;
    const reader = read && rememberingReader(read);
    let refused: Refused | undefined;
    const events = connector.execute(one, {
      ...context,
      ...(reader ? { readComputerFile: reader.read } : {}),
      confirmCall: async (account) => {
        refused = await problemWith(index, { account, files: reader?.files ?? [] });
        if (refused) throw new Error(refused.error);
      },
    });
    for await (const event of events) if (!refused) yield event;
    if (refused) yield { type: "result", data: refused };
  }

  if (!mandatory || actions.length === 1) {
    yield* run(0, connectorCall);
    return;
  }
  yield* eachInTurn(actions, (index) =>
    run(index, {
      ...connectorCall,
      args: actions[index]!.alone,
      executionId: `${connectorCall.executionId}:${index}`,
    }),
  );
}

/** One answer for the whole group, that says of every action whether it ran. */
async function* eachInTurn(
  actions: readonly Action[],
  run: (index: number) => AsyncGenerator<ConnectorEvent>,
): AsyncGenerator<ConnectorEvent> {
  const results: ({ action: string } & ({ data: unknown } | Refused))[] = [];
  let stopped: Refused | undefined;
  for (const [index, { action }] of actions.entries()) {
    if (stopped) {
      results.push({ action, error: NOT_REACHED });
      continue;
    }
    let data: unknown;
    for await (const event of run(index)) {
      if (event.type === "result") data = event.data;
      else yield event;
      if (event.type === "error") stopped = { error: event.message };
      else if (event.type === "result") stopped = failure(event.data);
    }
    results.push(stopped ? { action, ...stopped } : { action, data });
  }
  yield { type: "result", data: stopped ? Object.assign(stopped, { results }) : { results } };
}

/** A refusal of this file, or an answer in which the app says that the action failed. */
function failure(data: unknown): Refused | undefined {
  if (!isRecord(data)) return;
  if (typeof data.error === "string" && data.error) return data as Refused;
  // A group reaches Composio as one call, whose answer says of each action how it went.
  const [own] = isRecord(data.data) && Array.isArray(data.data.results) ? data.data.results : [];
  const answer = isRecord(own) && isRecord(own.response) ? own.response : own;
  if (isRecord(answer) && typeof answer.error === "string" && answer.error)
    return { error: answer.error };
  return data.isError === true ? { error: JSON.stringify(data.content ?? "") } : undefined;
}
