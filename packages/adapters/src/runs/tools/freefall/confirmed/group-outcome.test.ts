import { describe, expect, it } from "vitest";
import { outcomeOf } from "./group-outcome.js";

const GROUP = "COMPOSIO_MULTI_EXECUTE_TOOL";
const session = (tool: string, answer: object) =>
  outcomeOf({ last: { type: "result", data: {} }, answered: { tool, answer } });
const mcp = (data: unknown) => outcomeOf({ last: { type: "result", data } });
const text = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const executor = (value: unknown, rest: object = {}) => ({
  status: "completed",
  execution: { ok: true, value },
  ...rest,
});

/** Every form in which the tools that run a group answer, from their public pages. */
describe("whether an action of a group succeeded for sure", () => {
  it.each([
    [
      "Composio by its counts",
      session(GROUP, {
        data: { results: [{ response: { data: {} } }], success_count: 1, error_count: 0 },
        error: null,
        resultType: "completed",
      }),
    ],
    [
      "an action Composio's session runs by its own name",
      session("DROPBOX_LIST_FILES_IN_FOLDER", {
        data: { entries: [] },
        error: null,
        resultType: "completed",
      }),
    ],
    [
      "Composio's MCP server",
      mcp(text({ successful: true, data: { results: [{ response: { successful: true } }] } })),
    ],
    ["Executor in text", mcp(text(executor([{ path: "a.b", ok: true, value: 8 }])))],
    ["Executor with one call", mcp({ structuredContent: executor({ ok: true, value: 8 }) })],
  ])("takes %s", (_, outcome) => expect(outcome).toBe("done"));

  it.each([
    ["an MCP error", mcp({ ...text("No such tool"), isError: true })],
    ["Composio's MCP server", mcp(text({ successful: false, error: "", data: {} }))],
    ["Executor", mcp(text(executor([{ ok: false, error: { response: { status: 404 } } }])))],
    [
      "a hook of Composio before the call",
      session(GROUP, {
        data: {},
        error: "Blocked",
        resultType: "blocked",
        blockReason: { type: "request_blocked" },
      }),
    ],
  ])("reads a refusal of %s", (_, outcome) => expect(outcome).toBe("refused"));

  it.each([
    ["plain text from an MCP server", mcp({ content: [{ type: "text", text: "Sent" }] })],
    ["no result at all", outcomeOf({})],
    [
      "an approval Executor still waits for",
      mcp(text({ status: "approval-required", requestId: "1" })),
    ],
    [
      "an Executor app that broke",
      mcp(text(executor([{ ok: false, error: { response: { status: 502 } } }]))),
    ],
    ["two results for one action", mcp(text(executor([{ ok: true }, { ok: true }])))],
    [
      "a hook of Composio after the call",
      session(GROUP, {
        data: {},
        error: "Blocked",
        resultType: "blocked",
        blockReason: { type: "response_blocked" },
      }),
    ],
  ])("is not sure of %s", (_, outcome) => expect(outcome).toBe("uncertain"));
});
