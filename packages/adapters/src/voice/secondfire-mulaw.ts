// G.711 mu-law magnitude table. Callers keep energy only, never raw samples.
const power = Array.from({ length: 128 }, (_, code) => {
  const u = 127 - code;
  const amplitude = (((u & 15) * 8 + 132) << (u >> 4)) - 132;
  return amplitude * amplitude;
});

/** RMS loudness of a base64 mu-law frame, in PCM16 units. */
export function mulawLoudness(frame: Buffer): number {
  let energy = 0;
  for (const byte of frame) energy += power[byte & 127]!;
  return Math.sqrt(energy / Math.max(1, frame.length));
}
