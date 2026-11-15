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

/** Accounts need a label only when another connection uses the same provider. */
export function koalaModelGroup(
  connection: ChatModelView["connections"][number],
  connections: ChatModelView["connections"],
) {
  const provider = connection.models[0]?.provider ?? "";
  const name = names[provider] ?? provider;
  const label =
    connections.filter((item) => item.models[0]?.provider === provider).length > 1
      ? connection.label
      : undefined;
  return { name, label, accessibleName: label ? `${name} (${label})` : name };
}
