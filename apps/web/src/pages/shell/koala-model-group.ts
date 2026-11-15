import type { ChatModelView } from "@rakazo/contracts";

const names: Record<string, string> = {
  "openai-codex": "ChatGPT",
  anthropic: "Claude",
  xai: "Grok",
  openai: "OpenAI",
  google: "Gemini",
  "google-gemini-cli": "Gemini",
  "google-antigravity": "Antigravity",
  openrouter: "OpenRouter",
};

/** Accounts need a label only when another connection uses the same displayed subscription name. */
export function koalaModelGroup(
  connection: ChatModelView["connections"][number],
  connections: ChatModelView["connections"],
) {
  const displayName = (item: typeof connection) => {
    const provider = item.models[0]?.provider ?? "";
    return Object.hasOwn(names, provider) ? names[provider]! : item.label;
  };
  const name = displayName(connection);
  const label =
    connections.filter((item) => displayName(item) === name).length > 1
      ? connection.label
      : undefined;
  return { name, label, accessibleName: label ? `${name} (${label})` : name };
}
