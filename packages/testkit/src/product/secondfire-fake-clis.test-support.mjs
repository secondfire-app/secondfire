// Stand-ins for the signed-in CLIs a bot can run on, for offline tests. They answer with the
// steps a test wrote down and record every text they were asked.
// Usage: node secondfire-fake-clis.test-support.mjs <claude or tool prefix> <steps file> <record file> ...
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [kind, stepsFile, recordFile, ...args] = process.argv.slice(2);
/** What this CLI calls the tool that writes. */
const TOOL = `${kind === "claude" ? "mcp__rakazo__" : kind}destination_write`;
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const record = (value) => appendFileSync(recordFile, `${JSON.stringify(value)}\n`);
const steps = () => JSON.parse(readFileSync(stepsFile, "utf8"));
const lines = createInterface({ input: process.stdin });

/** `claude` answers one model request per process, inside Secondfire's own loop. */
async function claude() {
  if (args[0] === "--version") return process.stdout.write("2.1.311 (Claude Code)\n");
  if (args[0] === "auth") return out({ loggedIn: true });
  out({
    type: "system",
    subtype: "init",
    tools: [],
    mcp_servers: [{ name: "rakazo", status: "connected" }],
  });
  const asked = [];
  for await (const line of lines) {
    const frame = JSON.parse(line);
    for (const block of frame.message.content) {
      const parts = block.type === "tool_result" ? (block.content ?? []) : [block];
      asked.push(...parts.map((part) => part.text ?? ""));
    }
    if (frame.shouldQuery === false)
      out({ type: "result", subtype: "success", is_error: false, num_turns: 0 });
  }
  const answered = existsSync(recordFile)
    ? readFileSync(recordFile, "utf8").trim().split("\n").length
    : 0;
  record({ asked });
  const step = steps()[answered];
  const event = (value) => out({ type: "stream_event", event: value });
  event({ type: "message_start", message: { id: `msg_${answered}`, usage: {} } });
  event({
    type: "content_block_start",
    index: 0,
    content_block: step?.write
      ? { type: "tool_use", id: `t${answered}`, name: TOOL, input: {} }
      : { type: "text", text: "" },
  });
  event({
    type: "content_block_delta",
    index: 0,
    delta: step?.write
      ? { type: "input_json_delta", partial_json: JSON.stringify(step.write) }
      : { type: "text_delta", text: "Done." },
  });
  event({ type: "content_block_stop", index: 0 });
  event({
    type: "message_delta",
    delta: { stop_reason: step?.write ? "tool_use" : "end_turn" },
    usage: {},
  });
  event({ type: "message_stop" });
  out({
    type: "result",
    subtype: step?.write ? "error_max_turns" : "success",
    is_error: Boolean(step?.write),
    num_turns: 1,
  });
}

/** An agent CLI runs the whole turn itself and calls Secondfire's tools over MCP. */
async function acp() {
  let server;
  let nextId = 1;
  const mcp = async (method, params) => {
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    for (const { name, value } of server.headers) headers[name] = value;
    const body = JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params });
    return (await (await fetch(server.url, { method: "POST", headers, body })).json()).result;
  };
  const update = (sessionId, value) =>
    out({
      jsonrpc: "2.0",
      method: "session/update",
      params: { sessionId, update: value },
    });
  const handle = async ({ method, params }) => {
    if (method === "initialize")
      return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: {} } };
    if (method === "session/new") {
      [server] = params.mcpServers;
      const model = { id: "model", category: "model", type: "select", currentValue: "fake/large" };
      return {
        sessionId: `ses-${randomUUID()}`,
        configOptions: [{ ...model, options: [{ value: "fake/large", name: "Large" }] }],
      };
    }
    if (method !== "session/prompt") return {};
    record({ asked: params.prompt.map((block) => block.text ?? "") });
    for (const [index, step] of steps().entries()) {
      if (step.fail) throw new Error("Model is overloaded");
      if (!step.write) break;
      update(params.sessionId, {
        sessionUpdate: "tool_call",
        toolCallId: `call-${index}`,
        name: TOOL,
        title: TOOL,
        status: "pending",
      });
      const result = await mcp("tools/call", { name: "destination_write", arguments: step.write });
      record({ result });
    }
    update(params.sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Done." },
    });
    return { stopReason: "end_turn" };
  };
  for await (const line of lines) {
    const message = JSON.parse(line);
    if (message.id === undefined || !message.method) continue;
    handle(message).then(
      (result) => out({ jsonrpc: "2.0", id: message.id, result }),
      (error) =>
        out({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: error.message } }),
    );
  }
}

await (kind === "claude" ? claude() : acp());
