import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as core from "./index.js";

describe("native Koala motion matches the unchanged web keyframes", () => {
  const css = readFileSync(new URL("../../ui-web/src/logo-avatar.css", import.meta.url), "utf8");
  it("uses every supplied keyframe at its exact time and holds the error pose", () => {
    for (const match of css.matchAll(
      /@keyframes koala-(fermo|pensa|scrive|errore)-([\w-]+) \{([\s\S]*?)\n\}/g,
    )) {
      const [, state, part, body] = match;
      const activity = { fermo: "idle", pensa: "thinking", scrive: "writing", errore: "error" }[
        state!
      ];
      const duration = { fermo: 4000, pensa: 2400, scrive: 800, errore: 700 }[state!];
      for (const frame of body!.matchAll(
        /(\d+)% \{\s*transform: translate\(([-\d.]+)px, ([-\d.]+)px\) rotate\(([-\d.]+)deg\) scale\(([-\d.]+), ([-\d.]+)\)/g,
      )) {
        const [percent, x, y, rotate, scaleX, scaleY] = frame.slice(1).map(Number);
        expect(
          core.koalaPartTransform(
            activity as core.LogoAvatarActivity,
            part!,
            (duration! * percent!) / 100,
          ),
        ).toMatchObject({ x, y, rotate, scaleX, scaleY });
      }
    }
  });
  it("keeps tiny and reduced-motion portraits still, with the final error pose", () => {
    expect(core.koalaPartTransform("writing", "testa", 400, true).y).toBe(0);
    expect(core.koalaPartTransform("error", "orecchio-sinistro", 0, true)).toMatchObject({
      y: 1.6,
      rotate: -22,
    });
    expect(core.koalaPartTransform("error", "occhio-sinistro", 10000).scaleY).toBe(0.5);
  });
});
