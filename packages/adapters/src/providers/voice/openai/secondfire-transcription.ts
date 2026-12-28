// https://developers.openai.com/api/docs/models/gpt-transcribe — $0.0045 per minute.
export const transcriptionRate = {
  model: "gpt-transcribe",
  unit: "seconds",
  microsPerUnit: 4500 / 60,
  source: "https://developers.openai.com/api/docs/models/gpt-transcribe",
  version: "2026-12-28",
} as const;

const legacy = new Set([
  "whisper-1",
  "gpt-4o-transcribe",
  "gpt-4o-mini-transcribe",
  "gpt-4o-mini-transcribe-2025-03-20",
  "gpt-4o-mini-transcribe-2025-12-15",
]);

export function transcriptionModel(model?: string) {
  return !model || legacy.has(model) ? transcriptionRate.model : model;
}

export function transcriptionPrice(model: string) {
  return transcriptionModel(model) === transcriptionRate.model ? transcriptionRate : undefined;
}
