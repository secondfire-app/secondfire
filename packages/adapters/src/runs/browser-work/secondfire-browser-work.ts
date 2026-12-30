import type { BrowserRunResult } from "@secondfire/adapter-kit";
import type {
  ActionApprovalResolved,
  ApprovalMode,
  BrowserRead,
  planActionGate,
} from "@secondfire/core";
import { browserRead, isRecord, redactSecrets } from "@secondfire/core";
import { browserWorkEligible, browserWorkGrant } from "@secondfire/db";
import type { RunContext } from "../assembly/run-context.js";
import type { AppliedEffect, ToolCall } from "../tools/run-tool-gate.js";

export async function planBrowserWork(
  ctx: RunContext,
  args: ToolCall["args"],
  applied: AppliedEffect | undefined,
  mode: ApprovalMode,
  plan: ReturnType<typeof planActionGate>,
  policy: ActionApprovalResolved,
  required: boolean,
) {
  const read = browserRead("browser_run", args);
  if (!read) return;
  if (
    mode !== "ask" ||
    plan !== "ask" ||
    policy.source !== "default" ||
    policy.decision !== "allow" ||
    required ||
    redactSecrets(read.text, ctx.secrets) !== read.text ||
    !(await browserWorkEligible(ctx.deps.prisma, ctx.run))
  )
    return { title: read.title };
  const grant =
    applied?.effect.status === "intended" && !applied.duplicate
      ? await browserWorkGrant(ctx.deps.prisma, ctx.run, read, ctx)
      : undefined;
  return { title: read.text, offer: true as const, grant };
}

// Check and read in the same synchronous evaluation, even if a different tab is active after a pause.
// Only the canonical HTTPS origin and one server-owned expression cross the interpreter boundary.
function browserReadCode(read: BrowserRead) {
  const expression =
    "() => { if (location.protocol !== 'https:' || location.origin !== " +
    JSON.stringify(read.site) +
    ") throw new Error('Il sito è cambiato. Lettura annullata.'); return " +
    read.expression +
    "; }";
  return "print(page.evaluate(" + JSON.stringify(expression) + "))";
}

// The live helper reports the front tab after the read. It can already be another page.
// Never forward that tab's URL, title or error text through a scoped read.
export function scopedBrowserResult(call: ToolCall, result: BrowserRunResult): BrowserRunResult {
  const read = browserRead(call.name, call.args);
  if (!read) return result;
  if (!result.ok || URL.parse(result.url)?.origin !== read.site)
    return {
      ok: false,
      title: "",
      url: "",
      error: "Lettura interrotta. Verifica il sito prima di riprovare.",
    };
  return { ok: true, title: "", url: read.site, output: result.output };
}

export async function browserDispatch(ctx: RunContext, call: ToolCall) {
  const read = browserRead(call.name, call.args);
  const effect = call.applied?.effect;
  const first = effect && isRecord(effect.result) && effect.result.browserWork === true;
  const grant = first ? effect.id : call.browserWorkGrant;
  if (grant) {
    // Recheck after the computer has started and the effect has been claimed. A replacement
    // grant never revives a call which was waiting on an earlier one.
    if (
      !read ||
      !(await browserWorkEligible(ctx.deps.prisma, ctx.run)) ||
      (await browserWorkGrant(ctx.deps.prisma, ctx.run, read, ctx)) !== grant ||
      ctx.context.signal.aborted
    ) {
      return {
        error: "Il permesso per questo lavoro non è più valido. Chiedi una nuova conferma.",
      };
    }
  }
  return { args: read ? { ...call.args, code: browserReadCode(read) } : call.args };
}
