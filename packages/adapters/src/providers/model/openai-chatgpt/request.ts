/** Request fields the service accepts. Everything else is dropped, whoever added it. */
const FIELDS = [
  "model",
  "input",
  "instructions",
  "include",
  "parallel_tool_calls",
  "prompt_cache_key",
  "reasoning",
  "text",
  "tool_choice",
] as const;

const REJECTED_ITEMS = new Set([
  "configuration_update",
  "item_reference",
  "tool_search_call",
  "tool_search_output",
]);
/** Tools Secondfire runs itself. OpenAI's hosted tools are not part of this access. */
const TOOLS = new Set(["function", "custom", "namespace"]);

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => Boolean(value) && typeof value === "object";
const ownTools = (tools: unknown): Item[] =>
  Array.isArray(tools)
    ? tools.filter((tool): tool is Item => isItem(tool) && TOOLS.has(String(tool.type)))
    : [];

function acceptedItem(item: Item): Item[] {
  if (REJECTED_ITEMS.has(String(item.type))) return [];
  if (item.type === "additional_tools") {
    const tools = ownTools(item.tools);
    return tools.length > 0 ? [{ ...item, tools }] : [];
  }
  return [item.role === "system" ? { ...item, role: "developer" } : item];
}

/**
 * The last word on a Responses request sent with a ChatGPT plan.
 * https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
 */
export function chatGptPlanRequest(payload: unknown): Item {
  const request = isItem(payload) ? payload : {};
  const accepted: Item = {};
  for (const field of FIELDS) if (request[field] !== undefined) accepted[field] = request[field];
  const items: unknown[] = Array.isArray(request.input)
    ? request.input
    : [{ role: "user", content: request.input ?? "" }];
  // A top-level function is refused here: tools travel as an input item instead.
  const topLevel = ownTools(request.tools);
  const input = [
    ...(topLevel.length > 0
      ? [{ type: "additional_tools", role: "developer", tools: topLevel }]
      : []),
    ...items.filter(isItem).flatMap(acceptedItem),
  ];
  const choice = request.tool_choice;
  if (isItem(choice) && !TOOLS.has(String(choice.type))) delete accepted.tool_choice;
  return { ...accepted, input, store: false, stream: true };
}
