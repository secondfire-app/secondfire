import type { ResolvedAppearance, WebColorTokens } from "@secondfire/ui-tokens";

/** The product name of a workspace in the new look, including its help and translations. */
export const spaceLabel = "Space";

/**
 * The values of the new look, shared by web, Electron and the phone. Web reads them from the
 * generated `look.css`; native code imports them from here. Greys and white carry the interface,
 * a bot or an app brings its own colour, and amber has one meaning: a person is needed.
 */
export type LookColors = {
  /** Around the page: the top bar and the named bar sit on it. */
  frame: string;
  page: string;
  tile: string;
  /** Where a tile's light starts, and the plane of menus and dialogs. */
  tileTop: string;
  raised: string;
  raisedStrong: string;
  field: string;
  line: string;
  lineSoft: string;
  lineStrong: string;
  barFill: string;
  /** The light a pointer leaves on a row, and the light at the top of a page. */
  sheen: string;
  text: string;
  textSoft: string;
  /** The quietest text. On menus, dialogs and chosen rows use `textSoft` instead. */
  textFaint: string;
  /** The one filled button of a card: it decides. Every other button only opens. */
  decide: string;
  decideHover: string;
  decideText: string;
  needsYou: string;
  needsYouDot: string;
  needsYouEdge: string;
  needsYouWash: string;
  needsYouGlow: string;
  needsYouFill: string;
  remove: string;
  removeFill: string;
  removeEdge: string;
  done: string;
  /** Calendar appointments share no bot colour. */
  neutral: string;
  /** The hatching over the hours still to come. */
  hatch: string;
  bubble: string;
  scrim: string;
  shadow: string;
  focus: string;
};

export const lookDark = {
  frame: "#0E0E10",
  page: "#18181B",
  tile: "#212124",
  tileTop: "#232327",
  raised: "#2C2C31",
  raisedStrong: "#38383E",
  field: "#161619",
  line: "rgba(255, 255, 255, 0.082)",
  lineSoft: "rgba(255, 255, 255, 0.055)",
  lineStrong: "rgba(255, 255, 255, 0.15)",
  barFill: "#47474D",
  sheen: "rgba(255, 255, 255, 0.05)",
  text: "#F4F4F5",
  textSoft: "#BCBCC4",
  textFaint: "#A2A2AB",
  decide: "#F6F6F4",
  decideHover: "#E5E5E3",
  decideText: "#141416",
  needsYou: "#F2B76E",
  needsYouDot: "#F2B76E",
  needsYouEdge: "rgba(242, 183, 110, 0.44)",
  needsYouWash: "rgba(242, 183, 110, 0.035)",
  needsYouGlow: "rgba(242, 183, 110, 0.1)",
  needsYouFill: "rgba(242, 183, 110, 0.15)",
  remove: "#FF8278",
  removeFill: "rgba(255, 112, 100, 0.15)",
  removeEdge: "rgba(255, 112, 100, 0.42)",
  done: "#86CFA1",
  neutral: "#8E8E99",
  hatch: "rgba(255, 255, 255, 0.022)",
  bubble: "#38383E",
  scrim: "rgba(0, 0, 0, 0.5)",
  shadow: "0 24px 70px rgba(0, 0, 0, 0.5)",
  focus: "#8C96FF",
} as const satisfies LookColors;

export const lookLight = {
  frame: "#E9E9EC",
  page: "#F6F6F7",
  tile: "#FFFFFF",
  tileTop: "#FFFFFF",
  raised: "#EFEFF2",
  raisedStrong: "#E5E5E9",
  field: "#F4F4F6",
  line: "rgba(24, 24, 34, 0.1)",
  lineSoft: "rgba(24, 24, 34, 0.07)",
  lineStrong: "rgba(24, 24, 34, 0.18)",
  barFill: "#D3D3D9",
  sheen: "rgba(255, 255, 255, 0.9)",
  text: "#18181B",
  textSoft: "#4C4C55",
  textFaint: "#5E5E68",
  decide: "#1A1A1D",
  decideHover: "#323237",
  decideText: "#FFFFFF",
  needsYou: "#8C5410",
  needsYouDot: "#D98820",
  needsYouEdge: "rgba(217, 136, 32, 0.55)",
  needsYouWash: "#FFFBF4",
  needsYouGlow: "#FFF1DB",
  needsYouFill: "#FBEAD0",
  remove: "#B3261E",
  removeFill: "#FBE7E5",
  removeEdge: "rgba(179, 38, 30, 0.4)",
  done: "#1F7A48",
  neutral: "#6E6E7A",
  hatch: "rgba(24, 24, 34, 0.028)",
  bubble: "#E3E3E8",
  scrim: "rgba(24, 24, 34, 0.32)",
  shadow: "0 20px 60px rgba(30, 30, 50, 0.2)",
  focus: "#4F5BD5",
} as const satisfies LookColors;

export const lookFor = (appearance: ResolvedAppearance): LookColors =>
  appearance === "light" ? lookLight : lookDark;

/** The phone page sits behind the system status area and the floating bottom controls. */
const phone = {
  light: {
    ...lookLight,
    light: true,
    glassShadow: "#181822",
    deckShadow: "#5A3C0A",
    page: "#F1F1F4",
    needsYouGlow: "#FFEBCB",
    nextCard: "#FAFAFB",
    lastCard: "#F0F0F3",
    selected: "rgba(24, 24, 34, 0.075)",
    glass: "rgba(255, 255, 255, 0.76)",
  },
  dark: {
    ...lookDark,
    light: false,
    glassShadow: "#000000",
    page: "#111113",
    tile: "#1C1C1F",
    tileTop: "#1F1F23",
    needsYouGlow: "rgba(242, 183, 110, 0.16)",
    nextCard: "#26262A",
    lastCard: "#1A1A1D",
    selected: "rgba(255, 255, 255, 0.12)",
    glass: "rgba(44, 44, 49, 0.74)",
  },
} as const;
export const phoneLookFor = (appearance: ResolvedAppearance) => phone[appearance];

/**
 * The app's own tokens in this look. Components keep asking for `background` or `primary` and
 * take the look without knowing about it; a token left out keeps today's value.
 */
export function lookTokens(
  appearance: ResolvedAppearance,
  look: LookColors = lookFor(appearance),
): Partial<WebColorTokens> {
  // A pointed-at or chosen control tints what is under it, so it reads on every plane.
  const tint = appearance === "light" ? "rgba(24, 24, 34, 0.07)" : "rgba(255, 255, 255, 0.07)";
  return {
    background: look.page,
    dialog: look.tileTop,
    foreground: look.text,
    card: look.tile,
    cardForeground: look.text,
    popover: look.tileTop,
    popoverForeground: look.text,
    glassFill: look.raised,
    glassStroke: look.lineStrong,
    primary: look.decide,
    primaryHover: look.decideHover,
    primaryForeground: look.decideText,
    secondary: look.raisedStrong,
    secondaryForeground: look.text,
    chatUser: look.bubble,
    chatUserForeground: look.text,
    muted: look.raised,
    mutedForeground: look.textSoft,
    faintForeground: look.textFaint,
    accent: tint,
    accentForeground: look.text,
    destructive: look.remove,
    border: look.line,
    input: look.lineStrong,
    ring: look.focus,
    sidebar: look.page,
    sidebarForeground: look.text,
    sidebarBorder: look.line,
    sidebarAccent: tint,
    sidebarAccentForeground: look.text,
    link: look.focus,
    success: look.done,
    warning: look.needsYou,
    statusWorking: look.textSoft,
    unread: look.text,
    workingDot: look.done,
    overlay: look.scrim,
    scrollbar: look.lineStrong,
  };
}

/** One text style: size and line in points, weight, and tracking in thousandths of an em. */
export type LookTextStyle = {
  size: number;
  line: number;
  weight: number;
  tracking: number;
};

const style = (size: number, line: number, weight: number, tracking: number): LookTextStyle => ({
  size,
  line,
  weight,
  tracking,
});

/** The same thirteen styles on a desktop and on a phone. Nothing readable is smaller than `second`. */
export const lookType = {
  amount: { desktop: style(32, 38, 620, -28), phone: style(38, 44, 620, -28) },
  greeting: { desktop: style(29, 36, 620, -24), phone: style(27, 32, 630, -26) },
  number: { desktop: style(28, 34, 620, -25), phone: style(27, 31, 620, -28) },
  pageTitle: { desktop: style(22, 28, 620, -21), phone: style(27, 32, 630, -26) },
  sentence: { desktop: style(21, 33, 530, -18), phone: style(24, 36, 570, -25) },
  request: { desktop: style(16, 21, 590, -14), phone: style(20, 25, 620, -22) },
  message: { desktop: style(14.5, 21, 400, -8), phone: style(16, 22, 400, -12) },
  tileTitle: { desktop: style(14, 20, 590, -8), phone: style(15, 20, 590, -12) },
  row: { desktop: style(14, 19, 530, -8), phone: style(16.5, 21, 530, -14) },
  button: { desktop: style(13.5, 18, 590, -6), phone: style(16.5, 20, 590, -14) },
  day: { desktop: style(13.5, 18, 500, -6), phone: style(14, 18, 500, -8) },
  second: { desktop: style(13, 18, 400, -3), phone: style(14.5, 19, 400, -8) },
  barName: { desktop: style(13, 15, 530, -14), phone: style(13, 15, 550, -12) },
} as const satisfies Record<string, { desktop: LookTextStyle; phone: LookTextStyle }>;

/** The light canvas needs a hairline around the palest drawings. */
export const portraitShadow = {
  color: "#181822",
  radius: 0.6,
  paleRadius: 0.7,
  opacity: 0.5,
  paleOpacity: 0.8625,
} as const;

/** Corner radii. A plane inside another takes the outer radius minus the distance between them. */
export const lookRadius = {
  tile: 15,
  menu: 14,
  sheet: 12,
  row: 10,
  paper: 4,
} as const;

/** Heights of what is pressed. A phone's small button keeps a 44 point touch area around it. */
export const lookHeight = {
  desktop: { button: 32, row: 46, request: 56, barItem: 50, topBar: 40 },
  phone: { button: 48, smallButton: 38, row: 60, chat: 68, bottomBar: 62, touch: 44 },
} as const;

/** Durations in milliseconds and their curves. With reduced motion none of them runs. */
export const lookMotion = {
  page: { duration: 420, curve: [0.3, 1.18, 0.4, 1] },
  surface: { duration: 260, curve: [0.25, 0.1, 0.25, 1] },
  list: { duration: 300, curve: [0.2, 0.95, 0.3, 1] },
  menu: { duration: 200, curve: [0.25, 0.1, 0.25, 1] },
  dialog: { duration: 280, curve: [0.2, 0.9, 0.3, 1] },
  press: { duration: 180, curve: [0.2, 0.9, 0.3, 1] },
  /** The light that crosses the words of a job under way. */
  working: { duration: 3600, curve: [0, 0, 1, 1] },
  voice: { duration: 1100, curve: [0.42, 0, 0.58, 1] },
  blink: { duration: 6000, curve: [0.25, 0.1, 0.25, 1] },
} as const;
