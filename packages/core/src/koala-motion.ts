import type { LogoAvatarActivity } from "./avatars/logo-avatar-activity.js";

/**
 * The eleven movements of the definitive koala (Leonardo, 17 November 2026, chapter 12 of
 * koala-definitivo.txt). Distances are in units of the 56 x 56 grid. The table is the one
 * source for the web stylesheet (`koalaMotionCss`) and for the phone app (`koalaPartPose`).
 */
export const KOALA_STATES = [
  "riposo",
  "ascolta",
  "pensa",
  "lavora",
  "scrive",
  "finito",
  "permesso",
  "errore",
  "dorme",
  "saluta",
  "festeggia",
] as const;
export type KoalaState = (typeof KOALA_STATES)[number];

/** What moves: the whole koala around its chin, each ear around its pivot, the two eyes. */
export const KOALA_CHANNELS = ["corpo", "ol", "od", "occhi"] as const;
export type KoalaChannel = (typeof KOALA_CHANNELS)[number];

/** translate x, translate y, rotate (degrees), scale x, scale y. */
export type KoalaPose = readonly [number, number, number, number, number];
/** A percentage of the cycle, then the pose. A single frame is a pose that never moves. */
export type KoalaFrame = readonly [number, number, number, number, number, number];

export interface KoalaStateMotion {
  duration: number;
  /** A loop repeats for as long as the state lasts; the others play once and hold the end. */
  loop: boolean;
  /** Milliseconds between which the square eyes give way to the smiling arcs. */
  smile?: readonly [number, number];
  tracks: Partial<Record<KoalaChannel, readonly KoalaFrame[]>>;
}

export const KOALA_MOTION = {
  riposo: {
    duration: 4000,
    loop: true,
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [50, 0, 0, 0, 1, 1.012],
        [100, 0, 0, 0, 1, 1],
      ],
      occhi: [
        [0, 0, 0, 0, 1, 1],
        [82.5, 0, 0, 0, 1, 1],
        [84.5, 0, 0, 0, 1, 0.1],
        [86.5, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
    },
  },
  ascolta: {
    duration: 2400,
    loop: true,
    tracks: {
      ol: [
        [0, 0, -0.6, 6, 1, 1],
        [58.33, 0, -0.6, 6, 1, 1],
        [63.33, 0, -0.6, 12, 1, 1],
        [71.67, 0, -0.6, 6, 1, 1],
        [100, 0, -0.6, 6, 1, 1],
      ],
      od: [[0, 0, -0.6, -6, 1, 1]],
      occhi: [[0, 0, -0.4, 0, 1, 1.14]],
    },
  },
  pensa: {
    duration: 2800,
    loop: true,
    tracks: {
      corpo: [
        [0, 0, 0, 2, 1, 1],
        [50, 0, 0, -2, 1, 1],
        [100, 0, 0, 2, 1, 1],
      ],
      ol: [
        [0, 0, 0, 0, 1, 1],
        [25, 0, 0, 8, 1, 1],
        [50, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [50, 0, 0, 0, 1, 1],
        [75, 0, 0, -8, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      occhi: [
        [0, 1.8, -1.4, 0, 1, 1],
        [50, -1.8, -1.4, 0, 1, 1],
        [100, 1.8, -1.4, 0, 1, 1],
      ],
    },
  },
  lavora: {
    duration: 1600,
    loop: true,
    tracks: {
      corpo: [[0, 0, 0.6, 0, 1, 1]],
      ol: [[0, 0, 0.4, -3, 1, 1]],
      od: [[0, 0, 0.4, 3, 1, 1]],
      occhi: [
        [0, -1.3, 1.4, 0, 1, 0.8],
        [50, 1.3, 1.4, 0, 1, 0.8],
        [100, -1.3, 1.4, 0, 1, 0.8],
      ],
    },
  },
  scrive: {
    duration: 900,
    loop: true,
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [50, 0, 1.1, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      ol: [
        [0, 0, 0, 0, 1, 1],
        [62.22, 0, 0.5, 4, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [62.22, 0, 0.5, -4, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      occhi: [[0, 0, 1.2, 0, 1, 0.85]],
    },
  },
  finito: {
    duration: 1100,
    loop: false,
    smile: [300, 1100],
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [12.73, 0, 1.2, 0, 1.04, 0.94],
        [34.55, 0, -3, 0, 0.97, 1.05],
        [56.36, 0, 0.4, 0, 1.02, 0.98],
        [74.55, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      ol: [
        [0, 0, 0, 0, 1, 1],
        [34.55, 0, 0, -8, 1, 1],
        [63.64, 0, 0, 3, 1, 1],
        [81.82, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [34.55, 0, 0, 8, 1, 1],
        [63.64, 0, 0, -3, 1, 1],
        [81.82, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
    },
  },
  permesso: {
    duration: 3000,
    loop: true,
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [8.67, 0, 0, 8, 1, 1],
        [50, 0, 0, 8, 1, 1],
        [54, 0, 0, 10.5, 1, 1],
        [60, 0, 0, 8, 1, 1],
        [90, 0, 0, 8, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [8.67, 0, -0.6, -9, 1, 1],
        [90, 0, -0.6, -9, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      occhi: [
        [0, 0, 0, 0, 1, 1],
        [8.67, 0, 0, 0, 1, 1.12],
        [90, 0, 0, 0, 1, 1.12],
        [100, 0, 0, 0, 1, 1],
      ],
    },
  },
  errore: {
    duration: 1400,
    loop: false,
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [5.71, -1.6, 0, 0, 1, 1],
        [13.57, 1.6, 0, 0, 1, 1],
        [21.43, -1.1, 0, 0, 1, 1],
        [29.29, 1.1, 0, 0, 1, 1],
        [37.14, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      ol: [
        [0, 0, 0, 0, 1, 1],
        [37.14, 0, 1.6, -22, 1, 1],
        [100, 0, 1.6, -22, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [37.14, 0, 1.6, 22, 1, 1],
        [100, 0, 1.6, 22, 1, 1],
      ],
      occhi: [
        [0, 0, 0, 0, 1, 1],
        [37.14, 0, 0.6, 0, 1, 0.5],
        [100, 0, 0.6, 0, 1, 0.5],
      ],
    },
  },
  dorme: {
    duration: 5000,
    loop: true,
    tracks: {
      corpo: [
        [0, 0, 0.8, 0, 1, 1],
        [50, 0, 0.8, 0, 1.015, 1.03],
        [100, 0, 0.8, 0, 1, 1],
      ],
      ol: [[0, 0, 1, -10, 1, 1]],
      od: [[0, 0, 1, 10, 1, 1]],
      occhi: [[0, 0, 0.8, 0, 1, 0.1]],
    },
  },
  saluta: {
    duration: 1300,
    loop: false,
    smile: [150, 1000],
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [15.38, 0, 0, -5, 1, 1],
        [76.92, 0, 0, -5, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [15.38, 0, -0.8, -16, 1, 1],
        [29.23, 0, -0.8, 6, 1, 1],
        [43.08, 0, -0.8, -12, 1, 1],
        [56.92, 0, -0.8, 4, 1, 1],
        [69.23, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
    },
  },
  festeggia: {
    duration: 1500,
    loop: false,
    smile: [200, 1400],
    tracks: {
      corpo: [
        [0, 0, 0, 0, 1, 1],
        [10.67, 0, 1.6, 0, 1.06, 0.92],
        [28, 0, -4.5, 0, 0.96, 1.06],
        [46.67, 0, 0.6, 0, 1.03, 0.97],
        [60, 0, -1.2, 0, 0.99, 1.02],
        [73.33, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      ol: [
        [0, 0, 0, 0, 1, 1],
        [28, 0, -0.5, -14, 1, 1],
        [46.67, 0, 0, 5, 1, 1],
        [60, 0, 0, -6, 1, 1],
        [73.33, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
      od: [
        [0, 0, 0, 0, 1, 1],
        [28, 0, -0.5, 14, 1, 1],
        [46.67, 0, 0, -5, 1, 1],
        [60, 0, 0, 6, 1, 1],
        [73.33, 0, 0, 0, 1, 1],
        [100, 0, 0, 0, 1, 1],
      ],
    },
  },
} as const satisfies Record<string, KoalaStateMotion>;

const REST: KoalaPose = [0, 0, 0, 1, 1];

/** The still pose each state shows under «Reduce motion» (and wherever nothing may move). */
export const KOALA_STILL_POSES: Record<KoalaState, Partial<Record<KoalaChannel, KoalaPose>>> = {
  riposo: {},
  ascolta: { ol: [0, -0.6, 6, 1, 1], od: [0, -0.6, -6, 1, 1], occhi: [0, -0.4, 0, 1, 1.14] },
  pensa: { occhi: [0, -1.4, 0, 1, 1] },
  lavora: {
    corpo: [0, 0.6, 0, 1, 1],
    ol: [0, 0.4, -3, 1, 1],
    od: [0, 0.4, 3, 1, 1],
    occhi: [0, 1.4, 0, 1, 0.8],
  },
  scrive: { occhi: [0, 1.2, 0, 1, 0.85] },
  finito: {},
  permesso: { corpo: [0, 0, 8, 1, 1], od: [0, -0.6, -9, 1, 1], occhi: [0, 0, 0, 1, 1.12] },
  errore: { ol: [0, 1.6, -22, 1, 1], od: [0, 1.6, 22, 1, 1], occhi: [0, 0.6, 0, 1, 0.5] },
  dorme: {
    corpo: [0, 0.8, 0, 1, 1],
    ol: [0, 1, -10, 1, 1],
    od: [0, 1, 10, 1, 1],
    occhi: [0, 0.8, 0, 1, 0.1],
  },
  saluta: {},
  festeggia: {},
};

/** Pivots in grid units; the eyes turn around their own centre. */
export const KOALA_PIVOTS = {
  corpo: [28, 46],
  ol: [12.75, 25],
  od: [43.25, 25],
} as const;

/** Under «Reduce motion» a smile is shown for this long, without any movement. */
export const KOALA_STILL_SMILE_MS = 1000;
const SMILE_FADE_MS = 80;

/**
 * The states the product can tell apart today. Reading, using the computer and working on a
 * tool all show «lavora»; waiting for the person shows «permesso».
 */
export function koalaStateForActivity(activity: LogoAvatarActivity): KoalaState {
  "worklet";
  if (activity === "idle") return "riposo";
  if (activity === "thinking") return "pensa";
  if (activity === "writing") return "scrive";
  if (activity === "waiting") return "permesso";
  if (activity === "error") return "errore";
  return "lavora";
}

/** CSS ease-in-out (0.42, 0, 0.58, 1), evaluated on the native animation thread. */
function ease(progress: number): number {
  "worklet";
  let low = 0;
  let high = 1;
  let t = progress;
  for (let i = 0; i < 16; i++) {
    const x = 3 * (1 - t) * (1 - t) * t * 0.42 + 3 * (1 - t) * t * t * 0.58 + t * t * t;
    if (x < progress) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return 3 * (1 - t) * t * t + t * t * t;
}

/** The pose of one channel `milliseconds` into a state; `still` gives the reduced-motion pose. */
export function koalaPartPose(
  state: KoalaState,
  channel: KoalaChannel,
  milliseconds: number,
  still = false,
) {
  "worklet";
  const motion: KoalaStateMotion = KOALA_MOTION[state];
  const frames = motion.tracks[channel];
  const fixed = still ? (KOALA_STILL_POSES[state][channel] ?? REST) : undefined;
  if (fixed || !frames)
    return {
      x: fixed?.[0] ?? 0,
      y: fixed?.[1] ?? 0,
      rotate: fixed?.[2] ?? 0,
      scaleX: fixed?.[3] ?? 1,
      scaleY: fixed?.[4] ?? 1,
    };
  const progress = motion.loop
    ? ((milliseconds % motion.duration) / motion.duration) * 100
    : Math.min((milliseconds / motion.duration) * 100, 100);
  let start = frames[0]!;
  let end = start;
  for (const frame of frames) {
    end = frame;
    if (frame[0] >= progress) break;
    start = frame;
  }
  const fraction = end[0] === start[0] ? 0 : (progress - start[0]) / (end[0] - start[0]);
  const eased = fraction <= 0 ? 0 : fraction >= 1 ? 1 : ease(fraction);
  const value = (index: 1 | 2 | 3 | 4 | 5) => start[index] + (end[index] - start[index]) * eased;
  return { x: value(1), y: value(2), rotate: value(3), scaleX: value(4), scaleY: value(5) };
}

/** How much of the smile shows (0 to 1) `milliseconds` into a state. */
export function koalaSmileOpacity(state: KoalaState, milliseconds: number, still = false): number {
  "worklet";
  const motion: KoalaStateMotion = KOALA_MOTION[state];
  if (!motion.smile) return 0;
  const from = still ? 0 : motion.smile[0];
  const to = still ? KOALA_STILL_SMILE_MS : motion.smile[1];
  if (milliseconds < from || milliseconds >= to) return 0;
  return Math.min(1, (milliseconds - from) / SMILE_FADE_MS, (to - milliseconds) / SMILE_FADE_MS);
}

const number = (value: number) => String(Math.round(value * 10000) / 10000);
const percent = (value: number) => `${number(Math.min(100, Math.max(0, value)))}%`;

function transform(channel: KoalaChannel, pose: readonly number[]): string {
  const [x = 0, y = 0, rotate = 0, scaleX = 1, scaleY = 1] = pose;
  const move = `translate(${number(x)}px, ${number(y)}px)`;
  if (channel === "occhi") return `${move} scaleY(${number(scaleY)})`;
  if (channel === "corpo")
    return `${move} rotate(${number(rotate)}deg) scale(${number(scaleX)}, ${number(scaleY)})`;
  return `${move} rotate(${number(rotate)}deg)`;
}

const EASE = "cubic-bezier(0.42, 0, 0.58, 1)";
const selector = (channel: KoalaChannel) =>
  channel === "occhi" ? ".koala-occhio" : `.koala-${channel}`;

/**
 * The stylesheet of the eleven states. Only `transform` and `opacity` ever change.
 * `data-motion="false"` (Reduce motion, tiny sizes, static places) shows the still pose.
 */
export function koalaMotionCss(): string {
  const rules: string[] = [
    "/* Generated by koalaMotionCss() in packages/core/src/koala-motion.ts: do not edit by hand. */",
    ".koala-face .koala-corpo,\n.koala-face .koala-ol,\n.koala-face .koala-od {\n  transform-box: view-box;\n}",
    `.koala-face .koala-corpo {\n  transform-origin: ${KOALA_PIVOTS.corpo[0]}px ${KOALA_PIVOTS.corpo[1]}px;\n}`,
    `.koala-face .koala-ol {\n  transform-origin: ${KOALA_PIVOTS.ol[0]}px ${KOALA_PIVOTS.ol[1]}px;\n}`,
    `.koala-face .koala-od {\n  transform-origin: ${KOALA_PIVOTS.od[0]}px ${KOALA_PIVOTS.od[1]}px;\n}`,
    ".koala-face .koala-occhio {\n  transform-box: fill-box;\n  transform-origin: 50% 50%;\n}",
    ".koala-face .koala-sorriso,\n.koala-face .koala-z,\n.koala-face .koala-puntino {\n  opacity: 0;\n}",
  ];
  // Poses that never move come first: every later rule is at least as specific.
  const fixed: string[] = [];
  const at = rules.length;
  for (const state of KOALA_STATES) {
    const motion: KoalaStateMotion = KOALA_MOTION[state];
    const here = `.koala-face[data-stato="${state}"]`;
    const repeat = motion.loop ? "infinite" : "1 forwards";
    for (const channel of KOALA_CHANNELS) {
      const frames = motion.tracks[channel];
      const still = KOALA_STILL_POSES[state][channel];
      if (frames?.length === 1) {
        fixed.push(
          `${here} ${selector(channel)} {\n  transform: ${transform(channel, frames[0]!.slice(1))};\n}`,
        );
        continue;
      }
      if (still)
        rules.push(
          `${here}[data-motion="false"] ${selector(channel)} {\n  transform: ${transform(channel, still)};\n}`,
        );
      if (!frames) continue;
      const name = `koala-${state}-${channel}`;
      rules.push(
        `${here}[data-motion="true"] ${selector(channel)} {\n  animation: ${name} ${motion.duration}ms ${EASE} ${repeat};\n}`,
        `@keyframes ${name} {\n${frames
          .map(
            (frame) =>
              `  ${percent(frame[0])} {\n    transform: ${transform(channel, frame.slice(1))};\n  }`,
          )
          .join("\n")}\n}`,
      );
    }
    if (motion.smile) {
      const [from, to] = motion.smile;
      const when = (milliseconds: number) => percent((milliseconds / motion.duration) * 100);
      const stops = (shown: number, hidden: number) =>
        [
          `  0% {\n    opacity: ${hidden};\n  }`,
          `  ${when(from)} {\n    opacity: ${hidden};\n  }`,
          `  ${when(from + SMILE_FADE_MS)} {\n    opacity: ${shown};\n  }`,
          `  ${when(to - SMILE_FADE_MS)} {\n    opacity: ${shown};\n  }`,
          `  ${when(to)} {\n    opacity: ${hidden};\n  }`,
          ...(to < motion.duration ? [`  100% {\n    opacity: ${hidden};\n  }`] : []),
        ].join("\n");
      rules.push(
        `${here}[data-motion="true"] .koala-sorriso {\n  animation: koala-${state}-sorriso ${motion.duration}ms linear 1;\n}`,
        `@keyframes koala-${state}-sorriso {\n${stops(1, 0)}\n}`,
        `${here}[data-motion="true"] .koala-quadro {\n  animation: koala-${state}-quadro ${motion.duration}ms linear 1;\n}`,
        `@keyframes koala-${state}-quadro {\n${stops(0, 1)}\n}`,
        `${here}[data-motion="false"] .koala-sorriso {\n  animation: koala-sorriso-fermo ${KOALA_STILL_SMILE_MS}ms linear 1;\n}`,
        `${here}[data-motion="false"] .koala-quadro {\n  animation: koala-quadro-fermo ${KOALA_STILL_SMILE_MS}ms linear 1;\n}`,
      );
    }
  }
  rules.splice(at, 0, ...fixed);
  rules.push(
    "@keyframes koala-sorriso-fermo {\n  0% {\n    opacity: 1;\n  }\n  92% {\n    opacity: 1;\n  }\n  100% {\n    opacity: 0;\n  }\n}",
    "@keyframes koala-quadro-fermo {\n  0% {\n    opacity: 0;\n  }\n  92% {\n    opacity: 0;\n  }\n  100% {\n    opacity: 1;\n  }\n}",
    // Two small «z» rise and fade while the koala sleeps: 2600 ms each, the second 2200 ms later.
    '.koala-face[data-stato="dorme"][data-motion="true"] .koala-z {\n  transform-box: fill-box;\n  transform-origin: 50% 50%;\n  animation: koala-dorme-z 5000ms linear infinite;\n}',
    '.koala-face[data-stato="dorme"][data-motion="true"] .koala-z + .koala-z {\n  animation-delay: 2200ms;\n}',
    "@keyframes koala-dorme-z {\n  0% {\n    opacity: 0;\n    transform: translate(0px, 0px) scale(1);\n  }\n  26% {\n    opacity: 0.85;\n    transform: translate(0px, -4.5px) scale(1.25);\n  }\n  52% {\n    opacity: 0;\n    transform: translate(0px, -9px) scale(1.5);\n  }\n  100% {\n    opacity: 0;\n    transform: translate(0px, -9px) scale(1.5);\n  }\n}",
    // Six dots open around the face between 380 and 1150 ms of the 1500 ms celebration.
    '.koala-face[data-stato="festeggia"][data-motion="true"] .koala-puntino {\n  transform-box: view-box;\n  transform-origin: 28px 28px;\n  animation: koala-festeggia-puntino 1500ms linear 1;\n}',
    "@keyframes koala-festeggia-puntino {\n  0% {\n    opacity: 0;\n    transform: rotate(var(--koala-angolo)) translateX(21px) scale(1);\n  }\n  25.32% {\n    opacity: 0;\n    transform: rotate(var(--koala-angolo)) translateX(21px) scale(1);\n  }\n  25.33% {\n    opacity: 1;\n    transform: rotate(var(--koala-angolo)) translateX(21px) scale(1);\n  }\n  76.67% {\n    opacity: 0;\n    transform: rotate(var(--koala-angolo)) translateX(30px) scale(0.6);\n  }\n  100% {\n    opacity: 0;\n    transform: rotate(var(--koala-angolo)) translateX(30px) scale(0.6);\n  }\n}",
    // The breath is half a pixel below 64 px: only a large koala breathes.
    '.koala-face[data-stato="riposo"]:not([data-respira]) .koala-corpo {\n  animation: none;\n}',
    // From 112 px the koala stands without its tile, on a soft shadow in the light theme.
    ".koala-face[data-grande] {\n  overflow: visible;\n  filter: drop-shadow(0 10px 18px rgb(0 0 0 / 0.13));\n}",
    '[data-theme="dark"] .koala-face[data-grande] {\n  filter: none;\n}',
    // Off screen, or in a hidden tab, every movement waits.
    '.koala-face[data-paused="true"][data-stato][data-motion] * {\n  animation-play-state: paused;\n}',
    // A safety net for the first paint: the component also sets data-motion="false".
    "@media (prefers-reduced-motion: reduce) {\n  .koala-face[data-stato][data-motion] .koala-corpo,\n  .koala-face[data-stato][data-motion] .koala-ol,\n  .koala-face[data-stato][data-motion] .koala-od,\n  .koala-face[data-stato][data-motion] .koala-occhio,\n  .koala-face[data-stato][data-motion] .koala-z,\n  .koala-face[data-stato][data-motion] .koala-puntino {\n    animation: none;\n  }\n}",
  );
  return `${rules.join("\n")}\n`;
}
