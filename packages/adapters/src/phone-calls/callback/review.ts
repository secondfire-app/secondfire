import { withAbort } from "@rakazo/core";
export type Review = {
  kind: "consent" | "withdrawal" | "suppression" | "outcome";
  question?: string;
  spoken?: string;
  answer?: string;
  status?: string;
  start?: string;
};
export type Judge = (input: Review, signal: AbortSignal) => Promise<string>;
export type Reviewer = (
  owner: { userId: string; spaceId: string; botId: string; threadId: string },
  input: Review,
  signal: AbortSignal,
) => Promise<string>;

export async function review(judge: Judge | undefined, input: Review, stop?: AbortSignal) {
  if (!judge || stop?.aborted) return "";
  const controller = new AbortController();
  const signal = stop ? AbortSignal.any([controller.signal, stop]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), input.kind === "consent" ? 900 : 2000);
  try {
    return await withAbort(judge(input, signal), signal);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

// Check incoming G.711 frames before provider captions arrive. Ignore isolated clicks.
export function voiced(payload: string) {
  const frame = Buffer.from(payload, "base64");
  let loud = 0;
  for (const byte of frame)
    if ((byte & 127) < 64 && ++loud >= Math.max(8, frame.length / 10)) return true;
  return false;
}

export async function suppressionReview(judge: Judge | undefined, answer: string) {
  if (answer.length > 16000) return "";
  const result = await review(judge, { kind: "suppression", answer });
  if (result === "unchecked") return result;
  const normalized = result.trim().toLowerCase().replace(/\.$/, "");
  return normalized === "clear" || normalized === "block" ? normalized : "";
}
