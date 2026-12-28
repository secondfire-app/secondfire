// https://developers.openai.com/api/docs/deprecations
const models = new Set([
  "gpt-4o",
  "gpt-4o-2024-08-06",
  "gpt-4o-2024-11-20",
  "gpt-4o-mini",
  "gpt-4o-mini-2024-07-18",
  "gpt-4.1",
  "gpt-4.1-2025-04-14",
  "gpt-4.1-mini",
  "gpt-4.1-mini-2025-04-14",
]);

export function retiringOpenAIModel(provider: string, model: string) {
  return provider === "openai" && models.has(model.trim());
}

export function retiredOpenAIModel(provider: string, model: string) {
  return retiringOpenAIModel(provider, model) && Date.now() >= Date.UTC(2027, 0, 14);
}
