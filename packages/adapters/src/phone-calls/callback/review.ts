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

export async function review(
  judge: Judge | undefined,
  input: Review,
  stop?: AbortSignal,
  withinMs = input.kind === "consent" ? 900 : 2000,
) {
  if (!judge || stop?.aborted) return "";
  const controller = new AbortController();
  const signal = stop ? AbortSignal.any([controller.signal, stop]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), withinMs);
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

/** What one check reads. A longer conversation takes several, and each has to be clear. */
const CHECKED_CHARS = 16_000;

export async function suppressionReview(
  judge: Judge | undefined,
  answer: string,
  withinMs?: number,
): Promise<"clear" | "block" | "unchecked" | ""> {
  const parts = [""];
  for (const line of answer.split("\n")) {
    if (parts.at(-1)!.length + line.length >= CHECKED_CHARS) parts.push("");
    parts[parts.length - 1] += `${line}\n`;
  }
  const verdicts = await Promise.all(
    parts.filter(Boolean).map(async (part) => {
      if (part.length > CHECKED_CHARS + 1) return "";
      const input = { kind: "suppression" as const, answer: part.trimEnd() };
      const result = await review(judge, input, undefined, withinMs);
      return result === "unchecked" ? result : result.trim().toLowerCase().replace(/\.$/, "");
    }),
  );
  if (verdicts.includes("block")) return "block";
  for (const verdict of ["clear", "unchecked"] as const)
    if (verdicts.every((given) => given === verdict)) return verdict;
  return "";
}
