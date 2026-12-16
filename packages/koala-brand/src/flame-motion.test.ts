import { expect, it } from "vitest";
import { flameGesture, flamePose } from "./flame-motion.js";

it("keeps activity gestures distinct and acknowledges only completed work", () => {
  const poses = new Set<string>();
  for (const activity of ["reading", "thinking", "working", "waiting"] as const) {
    const gesture = flameGesture(activity, "idle", false);
    const first = flamePose(gesture, 220, 32);
    expect(first).not.toEqual(flamePose(gesture, 570, 32));
    poses.add(JSON.stringify(first));
  }
  expect(poses.size).toBe(4);
  for (const state of ["working", "writing", "computer", "thinking"] as const) {
    expect(flameGesture("idle", state, false)).toBe("finish");
  }
  expect(flameGesture("idle", "error", false)).toBe("idle");
  expect(flamePose("finish", 500, 32)).toBeUndefined();
});
