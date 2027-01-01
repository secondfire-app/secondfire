import type { ConnectorEvent } from "@secondfire/adapter-kit";
import { isRecord } from "@secondfire/core";
import { COMPOSIO_MULTI_EXECUTE_TOOL } from "../../../../providers/integration/composio/composio-batch.js";
import { asRecord } from "../groups.js";

/** How far one action of a group got. Only "done" lets the next one leave. */
export type ActionStatus = "done" | "not_started" | "refused" | "uncertain";
type Answered = Exclude<ActionStatus, "not_started">;
type Fields = Record<string, unknown>;

/** What one action that left came back with. */
export interface Reply {
  /** The last result or error of the connector. */
  last?: ConnectorEvent;
  /** The whole answer of the service, from a connector whose events leave part of it out. */
  answered?: { tool: string; answer: unknown };
}

const STATUS_CODE = /^(?:http_?)?status(?:_?code)?$/i;

/** A service that failed on its side, or did not wait, may have acted before it said so. */
function mayHaveActed(value: unknown, depth = 0): boolean {
  if (depth > 6 || typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(
    ([key, item]) =>
      (STATUS_CODE.test(key) && (Number(item) === 408 || Number(item) >= 500)) ||
      mayHaveActed(item, depth + 1),
  );
}

const failure = (answer: unknown): Answered => (mayHaveActed(answer) ? "uncertain" : "refused");

/**
 * Composio's group answer, `{ results: [{ response: { successful, error }, error }] }` with the
 * counts beside it. The group had one action, so it must hold one result.
 * https://docs.composio.dev/reference/meta-tools/multi_execute_tool
 */
function composioGroup(data: unknown, failed: boolean): Answered {
  const { results, success_count, error_count } = isRecord(data) ? data : ({} as Fields);
  const own = Array.isArray(results) && results.length === 1 ? results[0] : undefined;
  if (!isRecord(own)) return failed ? failure(data) : "uncertain";
  const response = isRecord(own.response) ? own.response : own;
  const flag = response.successful ?? own.successful;
  const refused =
    flag === false || Boolean(own.error) || Boolean(response.error) || Number(error_count) > 0;
  const done =
    flag === true ||
    // The public schema has no flag on each action, only the counts.
    (flag === undefined && isRecord(own.response) && success_count === 1 && error_count === 0);
  if (done) return refused || failed ? "uncertain" : "done";
  return refused || failed ? failure(data) : "uncertain";
}

/** Composio's session: its SDK says of the whole call whether it ran and succeeded. */
function composioSession(tool: string, answer: unknown): Answered {
  if (!isRecord(answer)) return "uncertain";
  const { data, error, resultType, blockReason } = answer;
  // This hook runs after the tool did.
  if (isRecord(blockReason) && blockReason.type === "response_blocked") return "uncertain";
  const failed = Boolean(error) || resultType !== "completed";
  if (tool === COMPOSIO_MULTI_EXECUTE_TOOL) return composioGroup(data, failed);
  // The connector runs some actions of a group by their own name, whose answer is only their data.
  return failed || (isRecord(data) && data.successful === false) ? failure(answer) : "done";
}

/**
 * Executor's `call`: `{ status, execution: { ok, value: [{ ok, value | error }] } }`. Without an
 * `execution` it still waits for an approval of its own.
 * https://github.com/UsefulSoftwareCo/executor/blob/v2/apps/docs/content/mcp.md
 */
function executorCall({ status, execution }: Fields): Answered {
  if (!isRecord(execution) || execution.ok !== true || status !== "completed") return "uncertain";
  const [own, ...others] = [execution.value].flat();
  if (!isRecord(own) || others.length) return "uncertain";
  if (own.ok === false) return failure(own);
  return own.ok === true && !own.error ? "done" : "uncertain";
}

/** A group tool of an MCP server. MCP itself only says when the whole call failed. */
function mcpGroup(result: unknown): Answered {
  if (!isRecord(result)) return "uncertain";
  const texts = [result.content].flat().flatMap((part) => (isRecord(part) ? [part.text] : []));
  const answer = asRecord(result.structuredContent) ?? asRecord(texts[0]) ?? {};
  if (Object.hasOwn(answer, "execution") || Object.hasOwn(answer, "requestId"))
    return worst(executorCall(answer), result);
  const failed = Boolean(answer.error) || answer.successful === false || result.isError === true;
  return composioGroup(isRecord(answer.data) ? answer.data : answer, failed);
}

const worst = (said: Answered, { isError }: Fields): Answered =>
  said === "done" && isError === true ? "uncertain" : said;

/**
 * The one place that decides whether an action of a group succeeded for sure. A declared failure
 * is "refused"; no answer, no outcome in it or a form nobody listed here is "uncertain".
 */
export function outcomeOf({ last, answered }: Reply): Answered {
  const said = answered
    ? composioSession(answered.tool, answered.answer)
    : last?.type === "result"
      ? mcpGroup(last.data)
      : "uncertain";
  return said === "done" && last?.type !== "result" ? "uncertain" : said;
}
