/**
 * GPT-6.3 Astra on an OpenAI API key accepts this many input tokens.
 * The context window is 1,050,000 and the maximum output is 128,000.
 * https://developers.openai.com/api/docs/models/gpt-6.3-astra
 */
export const OPENAI_ASTRA_MAX_INPUT_TOKENS = 922_000;

/**
 * Selection reserve that keeps accepted input inside the model's published maximum.
 * A caller that already reserved more is left alone. A window already inside the
 * ceiling does not grow the reserve. The reserve is only the context budget:
 * it does not change the completion limit sent to the provider.
 */
export function inputCeilingReserve(
  model: { provider: string; id: string },
  window: number,
  reserve: number,
): number {
  if (model.provider !== "openai" || model.id !== "gpt-6.3-astra") return reserve;
  const room = window - OPENAI_ASTRA_MAX_INPUT_TOKENS;
  if (!Number.isFinite(room) || room <= 0) return reserve;
  return Math.max(reserve, room);
}
