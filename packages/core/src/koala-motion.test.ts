import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as core from "./index.js";

const css = readFileSync(new URL("../../ui-web/src/koala-face.css", import.meta.url), "utf8");
const frames = (name: string) => {
  const block = css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/([\d.]+)% \{\s*transform: ([^;]+);/g)].map((m) => [m[1], m[2]]),
  );
};

describe("the koala's eleven movements", () => {
  it("ships exactly the stylesheet the motion table generates", () => {
    expect(css).toBe(core.koalaMotionCss());
  });

  it("knows the eleven states of the specification, with their durations", () => {
    expect(
      Object.fromEntries(
        core.KOALA_STATES.map((state) => [
          state,
          [core.KOALA_MOTION[state].duration, core.KOALA_MOTION[state].loop],
        ]),
      ),
    ).toEqual({
      riposo: [4000, true],
      ascolta: [2400, true],
      pensa: [2800, true],
      lavora: [1600, true],
      scrive: [900, true],
      finito: [1100, false],
      permesso: [3000, true],
      errore: [1400, false],
      dorme: [5000, true],
      saluta: [1300, false],
      festeggia: [1500, false],
    });
  });

  it("writes the designer's keyframes as they are in chapter 12", () => {
    expect(frames("koala-riposo-occhi")).toEqual({
      "0": "translate(0px, 0px) scaleY(1)",
      "82.5": "translate(0px, 0px) scaleY(1)",
      "84.5": "translate(0px, 0px) scaleY(0.1)",
      "86.5": "translate(0px, 0px) scaleY(1)",
      "100": "translate(0px, 0px) scaleY(1)",
    });
    expect(frames("koala-riposo-corpo")["50"]).toBe(
      "translate(0px, 0px) rotate(0deg) scale(1, 1.012)",
    );
    expect(frames("koala-pensa-occhi")).toEqual({
      "0": "translate(1.8px, -1.4px) scaleY(1)",
      "50": "translate(-1.8px, -1.4px) scaleY(1)",
      "100": "translate(1.8px, -1.4px) scaleY(1)",
    });
    expect(frames("koala-saluta-od")["15.38"]).toBe("translate(0px, -0.8px) rotate(-16deg)");
    expect(frames("koala-festeggia-corpo")["28"]).toBe(
      "translate(0px, -4.5px) rotate(0deg) scale(0.96, 1.06)",
    );
    expect(frames("koala-permesso-corpo")["54"]).toBe(
      "translate(0px, 0px) rotate(10.5deg) scale(1, 1)",
    );
    expect(css).toContain(
      "animation: koala-errore-ol 1400ms cubic-bezier(0.42, 0, 0.58, 1) 1 forwards;",
    );
    expect(css).toContain(
      "animation: koala-scrive-corpo 900ms cubic-bezier(0.42, 0, 0.58, 1) infinite;",
    );
    expect(css).toMatch(
      /\[data-stato="lavora"\] \.koala-ol \{\s*transform: translate\(0px, 0\.4px\) rotate\(-3deg\);/,
    );
  });

  it("animates nothing but transform and opacity", () => {
    const animated = [...css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].flatMap((block) =>
      [...block[1]!.matchAll(/^\s+([a-z-]+):/gm)].map((property) => property[1]),
    );
    expect(new Set(animated)).toEqual(new Set(["transform", "opacity"]));
  });

  it("shows a still pose for every state when nothing may move", () => {
    for (const state of core.KOALA_STATES)
      for (const channel of core.KOALA_CHANNELS) {
        const still = core.KOALA_STILL_POSES[state][channel] ?? [0, 0, 0, 1, 1];
        const [x, y, rotate, scaleX, scaleY] = still;
        expect(core.koalaPartPose(state, channel, 777, true)).toEqual({
          x,
          y,
          rotate,
          scaleX,
          scaleY,
        });
      }
    expect(css).toMatch(
      /\[data-stato="errore"\]\[data-motion="false"\] \.koala-ol \{\s*transform: translate\(0px, 1\.6px\) rotate\(-22deg\);/,
    );
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("gives the phone app the same poses as the stylesheet at every keyframe", () => {
    for (const state of core.KOALA_STATES) {
      const motion: core.KoalaStateMotion = core.KOALA_MOTION[state];
      for (const channel of core.KOALA_CHANNELS)
        for (const [percent, x, y, rotate, scaleX, scaleY] of motion.tracks[channel] ?? []) {
          const pose = core.koalaPartPose(state, channel, (motion.duration * percent) / 100);
          if (motion.loop && percent === 100) continue;
          expect(pose.x).toBeCloseTo(x, 6);
          expect(pose.y).toBeCloseTo(y, 6);
          expect(pose.rotate).toBeCloseTo(rotate, 6);
          expect(pose.scaleX).toBeCloseTo(scaleX, 6);
          expect(pose.scaleY).toBeCloseTo(scaleY, 6);
        }
    }
    expect(core.koalaPartPose("errore", "occhi", 99_000).scaleY).toBe(0.5);
  });

  it("smiles only in the three states that smile, and only in their window", () => {
    expect(core.koalaSmileOpacity("saluta", 100)).toBe(0);
    expect(core.koalaSmileOpacity("saluta", 500)).toBe(1);
    expect(core.koalaSmileOpacity("saluta", 1200)).toBe(0);
    expect(core.koalaSmileOpacity("finito", 700)).toBe(1);
    expect(core.koalaSmileOpacity("festeggia", 800)).toBe(1);
    expect(core.koalaSmileOpacity("riposo", 500)).toBe(0);
    expect(core.koalaSmileOpacity("finito", 500, true)).toBe(1);
    expect(core.koalaSmileOpacity("finito", 1000, true)).toBe(0);
  });

  it("maps what the product knows today onto six of the states", () => {
    expect(
      (
        [
          "idle",
          "thinking",
          "writing",
          "reading",
          "working",
          "computer",
          "waiting",
          "error",
        ] as const
      ).map(core.koalaStateForActivity),
    ).toEqual(["riposo", "pensa", "scrive", "lavora", "lavora", "lavora", "permesso", "errore"]);
  });
});
