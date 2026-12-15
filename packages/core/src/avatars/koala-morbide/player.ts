import { actors, alphabet } from "./motion.js";

function path(encoded: string) {
  let d = "";
  for (let i = 0; i < encoded.length; i += 4) {
    const x = alphabet.indexOf(encoded[i]!) - 8;
    const y = alphabet.indexOf(encoded[i + 1]!) - 8;
    const w = alphabet.indexOf(encoded[i + 2]!);
    const h = alphabet.indexOf(encoded[i + 3]!);
    d += `M${x} ${y}h${w}v${h}H${x}Z`;
  }
  return d;
}

const spans = [72, 84, 60, 78, 84, 60, 72];
export function pose(shape: number, state: number, tick: number, source?: number) {
  const duration = state === 0 && source !== undefined ? 43 : spans[state]!;
  const actor = actors[shape]!;
  let pair: string[];
  if (state === 0) {
    const position = source === undefined ? 0.46 + (0.54 * tick) / duration : tick / duration;
    const from = position < 0.46 ? source : undefined;
    pair = actors[from ?? shape]!.sand[Math.min(43, Math.round(position * 43))]!;
  } else {
    const frame = tick % duration;
    pair = actor.clips[state]!.map(
      (track) => actor.vectors[track.findLast(([at]) => at! <= frame)![1]!]!,
    );
  }
  return { duration, body: path(pair[0]!), eyes: path(pair[1]!), units: 64 };
}
