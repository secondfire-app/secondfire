import { withAbort } from "@secondfire/core";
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

// G.711 mu-law magnitude table. Keep energy only, never raw caller samples.
const power = Array.from({ length: 128 }, (_, code) => {
  const u = 127 - code;
  const amplitude = (((u & 15) * 8 + 132) << (u >> 4)) - 132;
  return amplitude * amplitude;
});
export class SpeechWindow {
  private peak = 0;
  private quiet: { at: number; level: number }[] = [];

  private frames: { at: number; samples: number }[] = [];
  samples = 0;
  clear() {
    this.frames = [];
    this.samples = 0;
  }
  add(payload: string, checking: boolean, reading: boolean) {
    const frame = Buffer.from(payload, "base64");
    const now = Date.now();
    while (this.frames.length && this.frames[0]!.at <= now - 800)
      this.samples -= this.frames.shift()!.samples;
    let energy = 0;
    for (const byte of frame) energy += power[byte & 127]!;
    const rms = Math.sqrt(energy / Math.max(1, frame.length));
    // Track the caller's recent peak with a slow decay and a floor for line noise.
    this.peak = Math.max(rms, this.peak * 0.99);
    // Estimate the floor from quiet intervals, not a single silent sample.
    while (this.quiet.length && this.quiet[0]!.at <= now - 2000) this.quiet.shift();
    const last = this.quiet.at(-1);
    if (!last || now - last.at >= 100) this.quiet.push({ at: now, level: rms });
    else last.level = Math.min(last.level, rms);
    const floor =
      this.quiet.length >= 5 ? Math.min(...this.quiet.map((bucket) => bucket.level)) : 0;
    const threshold = Math.max(200, Math.min(1400, this.peak * 0.1), Math.min(2600, 2.5 * floor));
    if (rms < threshold || (reading && rms < 1800)) return false;
    if (checking || reading) {
      this.frames.push({ at: now, samples: frame.length });
      this.samples += frame.length;
    }
    return true;
  }
}

export async function suppressionReview(judge: Judge | undefined, answer: string) {
  if (answer.length > 16000) return "";
  const result = await review(judge, { kind: "suppression", answer });
  if (result === "unchecked") return result;
  const normalized = result.trim().toLowerCase().replace(/\.$/, "");
  return normalized === "clear" || normalized === "block" ? normalized : "";
}
