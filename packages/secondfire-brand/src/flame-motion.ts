import type { LogoAvatarActivity } from "@secondfire/core";

type Gesture = "arrive" | "idle" | "listen" | "think" | "work" | "finish" | "attention";

export function flameGesture(
  activity: LogoAvatarActivity,
  previous: LogoAvatarActivity,
  preview: boolean,
): Gesture {
  if (preview) return "arrive";
  switch (activity) {
    case "idle":
      return ["thinking", "working", "writing", "computer"].includes(previous) ? "finish" : "idle";
    case "reading":
      return "listen";
    case "thinking":
      return "think";
    case "working":
    case "writing":
    case "computer":
      return "work";
    case "waiting":
    case "error":
      return "attention";
  }
}

const duration = {
  arrive: 380,
  idle: 0,
  listen: 2200,
  think: 2100,
  work: 1500,
  finish: 480,
  attention: 2800,
};

function wave(phase: number) {
  return Math.sin(Math.PI * Math.min(1, Math.max(0, phase))) ** 2;
}

// Three diagonal cuts rise from the base. One clip path keeps the joins seamless at rest.
function ignition(progress: number, units: number) {
  const width = (units + 2) / 3;
  return [0, 1, 2]
    .map((i) => {
      const x = i * width - 1;
      const t = Math.min(1, Math.max(0, (progress - i * 0.12) / 0.76));
      const y = (units + 6) * (1 - t) ** 2 - 1;
      return `M${x} ${units + 1}V${y}l${width} -4V${units + 1}Z`;
    })
    .join("");
}

export function flamePose(gesture: Gesture, elapsed: number, units: number, previous?: number) {
  const ms = duration[gesture];
  if (!ms || ((gesture === "arrive" || gesture === "finish") && elapsed >= ms)) return;
  const phase = (elapsed % ms) / ms;
  let lean = 0;
  let press = 0;
  let gaze = 0;
  let lift = 0;
  let cut: string | undefined;
  let outgoing: number | undefined;
  switch (gesture) {
    case "arrive": {
      // A settled preview folds down first. Fast successive picks skip the outgoing face.
      const split = previous === undefined ? 0 : 1 / 3;
      if (phase < split) outgoing = previous;
      const progress = phase < split ? 1 - phase / split : (phase - split) / (1 - split);
      cut = ignition(progress, units);
      press = 0.12 * (1 - progress) ** 2;
      break;
    }
    case "listen":
      lean = -2.5 * wave(phase);
      gaze = -0.65 * wave(phase);
      break;
    case "think":
      gaze = 0.82 * (wave(phase * 2) - wave(phase * 2 - 1));
      lift = -0.8 * wave(phase);
      lean = -2 * wave(phase);
      break;
    case "work":
      lean = 2.4 * Math.sin(2 * Math.PI * phase);
      press = 0.055 * (wave(phase * 2) + wave(phase * 2 - 1));
      break;
    case "finish":
      press = 0.1 * wave(phase * 2.5);
      lift = -wave((phase - 0.3) / 0.7);
      break;
    case "attention":
      lift = -1.1 * (wave(phase * 5) + wave(phase * 5 - 1.2));
      break;
  }
  const base = units - 1;
  return {
    transform: `translate(0 ${base}) skewX(${lean}) scale(1 ${1 - press}) translate(0 ${-base})`,
    gaze: `translate(${(gaze * units) / 32} ${(lift * units) / 32})`,
    cut,
    outgoing,
  };
}
