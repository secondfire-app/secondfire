/** Drawing primitives shared with native surfaces. All line icons use a 24-unit grid. */
export type DrawingPart = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: "round";
  strokeLinejoin?: "round";
  strokeDasharray?: string;
  opacity?: number;
} & (
  | { d: string }
  | { cx: number; cy: number; r: number }
  | { x: number; y: number; width: number; height: number; rx: number }
);

export const lineIcon = {
  viewBox: "0 0 24 24",
  fill: "none",
  strokeWidth: 1.65,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function drawingElement(part: DrawingPart) {
  if ("d" in part) return { shape: "path", key: part.d } as const;
  if ("r" in part) return { shape: "circle", key: `${part.cx} ${part.cy} ${part.r}` } as const;
  return { shape: "rect", key: `${part.x} ${part.y} ${part.width} ${part.height}` } as const;
}

export const icons = {
  search: [{ cx: 10.5, cy: 10.5, r: 6.2 }, { d: "M15.2 15.2 20 20" }],
  plus: [{ d: "M12 5v14M5 12h14" }],
  close: [{ d: "m6 6 12 12M18 6 6 18" }],
  check: [{ d: "m5 12.6 4.6 4.5L19.2 7" }],
  back: [{ d: "m14.5 5-7 7 7 7" }],
  next: [{ d: "m9.5 5 7 7-7 7" }],
  down: [{ d: "m5 9.2 7 7 7-7" }],
  phone: [
    {
      d: "M5.3 4.4h3.1c.5 0 .9.3 1 .8l.8 3c.1.4 0 .9-.4 1.1L8.1 10.5a12.3 12.3 0 0 0 5.4 5.4l1.2-1.7c.2-.4.7-.5 1.1-.4l3 .8c.5.1.8.5.8 1v3.1c0 .6-.4 1-1 1A14.3 14.3 0 0 1 4.3 5.4c0-.6.4-1 1-1Z",
    },
  ],
  hangUp: [
    {
      d: "M3.5 14.5c0-3 3.8-5 8.5-5s8.5 2 8.5 5v1.2c0 .6-.5 1-1.1.9l-3-.5a1 1 0 0 1-.8-.8l-.4-2.1a11 11 0 0 0-6.4 0l-.4 2.1a1 1 0 0 1-.8.8l-3 .5c-.6.1-1.1-.3-1.1-.9Z",
    },
  ],
  microphone: [
    { x: 9, y: 3, width: 6, height: 11, rx: 3 },
    { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" },
  ],
  mute: [
    { x: 9, y: 3, width: 6, height: 11, rx: 3 },
    { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M4 4l16 16" },
  ],
  stop: [{ x: 6, y: 6, width: 12, height: 12, rx: 2.2, fill: "currentColor", stroke: "none" }],
  pause: [{ d: "M8.5 6v12M15.5 6v12" }],
  play: [
    {
      d: "M8 5.2v13.6c0 .6.6.9 1.1.6l10.5-6.8c.5-.3.5-1 0-1.3L9.1 4.6c-.5-.3-1.1 0-1.1.6Z",
      fill: "currentColor",
      stroke: "none",
    },
  ],
  pointer: [{ d: "M6 3.8 18.8 11.3l-5.6 1.5-3 5Z" }],
  edit: [{ d: "m4.5 19.5.9-3.9L15.7 5.3a1.9 1.9 0 0 1 2.7 0l.3.3a1.9 1.9 0 0 1 0 2.7L8.4 18.6Z" }],
  attachment: [
    {
      d: "m19 11.2-7.4 7.4a4.3 4.3 0 0 1-6.1-6.1l7.7-7.7a2.9 2.9 0 0 1 4.1 4.1l-7.6 7.6a1.4 1.4 0 0 1-2-2l6.7-6.7",
    },
  ],
  send: [{ d: "M12 19V5.3M6 11.3l6-6 6 6" }],
  sliders: [
    { d: "M4 7.5h8.2M17.8 7.5H20M4 16.5h2.2M11.8 16.5H20" },
    { cx: 15, cy: 7.5, r: 2.6 },
    { cx: 9, cy: 16.5, r: 2.6 },
  ],
  people: [
    { cx: 9, cy: 8, r: 3.5 },
    {
      d: "M3 19.5c.4-3.6 2.8-5.5 6-5.5s5.6 1.9 6 5.5M15.6 4.9a3.5 3.5 0 0 1 0 6.2M17.6 14.4c2 .7 3.2 2.4 3.4 5.1",
    },
  ],
  person: [{ cx: 12, cy: 8, r: 3.7 }, { d: "M4.6 20c.5-4 3.4-6 7.4-6s6.9 2 7.4 6" }],
  clock: [{ cx: 12, cy: 12, r: 8.2 }, { d: "M12 7.4V12l3 2" }],
  calendar: [
    { x: 4, y: 5.5, width: 16, height: 14.5, rx: 2.5 },
    { d: "M4 10h16M8.5 3.5v4M15.5 3.5v4" },
  ],
  file: [
    {
      d: "M6.6 3.5h6.9L18.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H6.6A1.5 1.5 0 0 1 5.1 19V5a1.5 1.5 0 0 1 1.5-1.5ZM13.2 3.7V8.8h5",
    },
  ],
  folder: [
    {
      d: "M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17Z",
    },
  ],
  screen: [{ x: 3.5, y: 4.5, width: 17, height: 11.5, rx: 2 }, { d: "M9 20h6M12 16v4" }],
  globe: [
    { cx: 12, cy: 12, r: 8.2 },
    {
      d: "M3.8 12h16.4M12 3.8c2.5 2.4 3.6 5.1 3.6 8.2s-1.1 5.8-3.6 8.2c-2.5-2.4-3.6-5.1-3.6-8.2S9.5 6.2 12 3.8Z",
    },
  ],
  lock: [
    { x: 5.5, y: 10.5, width: 13, height: 9.5, rx: 2 },
    { d: "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" },
  ],
  bell: [{ d: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15ZM10 20.8h4" }],
  offline: [
    {
      d: "M4 4l16 16M8.7 15.3a5 5 0 0 1 5-1.1M5.6 12a9.5 9.5 0 0 1 4.2-2.4M2.9 8.7A14 14 0 0 1 7.1 6.1M11.4 5.2A14 14 0 0 1 21.1 8.7M15.8 10.3a9.5 9.5 0 0 1 2.6 1.7",
    },
    { cx: 12, cy: 18.6, r: 1.1, fill: "currentColor", stroke: "none" },
  ],
  alert: [
    {
      d: "M10.7 4.8a1.5 1.5 0 0 1 2.6 0l7.3 12.9a1.5 1.5 0 0 1-1.3 2.3H4.7a1.5 1.5 0 0 1-1.3-2.3ZM12 9.5v4.3",
    },
    { cx: 12, cy: 16.8, r: 1, fill: "currentColor", stroke: "none" },
  ],
  more: [
    { cx: 6, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" },
    { cx: 12, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" },
    { cx: 18, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" },
  ],
  undo: [{ d: "M8.5 5.3 4.3 9.5l4.2 4.2M4.5 9.5H14a5 5 0 0 1 0 10h-3" }],
  key: [{ cx: 8, cy: 15.5, r: 3.8 }, { d: "m10.7 12.8 8.3-8.3M15.4 8.1l2.5 2.5" }],
  mail: [{ x: 3.5, y: 5.5, width: 17, height: 13, rx: 2 }, { d: "m4.5 7.5 7.5 5.7 7.5-5.7" }],
  home: [{ d: "M4 11.5 12 4.5l8 7V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z" }],
  chat: [
    {
      d: "M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20.3v-3.8H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5Z",
    },
  ],
  book: [
    {
      d: "M5.5 19.2A2.2 2.2 0 0 1 7.7 17h10.8V3.5H7.7a2.2 2.2 0 0 0-2.2 2.2ZM5.5 19.2a1.6 1.6 0 0 0 1.6 1.6h11.4V17",
    },
  ],
  wave: [{ d: "M4 10.5v3M8 7v10M12 4.5v15M16 8v8M20 10.5v3" }],
  layers: [{ d: "m12 4 8.5 4.5L12 13 3.5 8.5ZM3.5 13l8.5 4.5 8.5-4.5" }],
  spending: [{ d: "M4.6 17.2a8.2 8.2 0 1 1 14.8 0M12 14l3.5-4.6" }],
  plug: [{ d: "M9 3.5v4M15 3.5v4M6.5 7.5h11V11a5.5 5.5 0 0 1-11 0ZM12 16.5v4" }],
  archive: [
    { x: 3.5, y: 4.5, width: 17, height: 4.5, rx: 1.2 },
    { d: "M5 9v9.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" },
  ],
  repeat: [
    {
      d: "M5 10.8a7 7 0 0 1 12.1-3.7L19 9M19 4.8V9h-4.2M19 13.2a7 7 0 0 1-12.1 3.7L5 15M5 19.2V15h4.2",
    },
  ],
  bolt: [{ d: "M13 3.5 5.8 13.3H11l-.6 7.2L18.2 10H13Z" }],
  eye: [
    { d: "M2.7 12S6 5.7 12 5.7 21.3 12 21.3 12 18 18.3 12 18.3 2.7 12 2.7 12Z" },
    { cx: 12, cy: 12, r: 2.8 },
  ],
  download: [{ d: "M12 4v11M7 10.4l5 5 5-5M4.5 19.5h15" }],
  shield: [{ d: "M12 3.5 19 6v5.5c0 4.4-3 7.5-7 9-4-1.5-7-4.6-7-9V6Z" }],
  whisper: [
    {
      d: "M4 5.5h11A1.5 1.5 0 0 1 16.5 7v6a1.5 1.5 0 0 1-1.5 1.5H9L5.5 18v-3.5H4A1.5 1.5 0 0 1 2.5 13V7A1.5 1.5 0 0 1 4 5.5ZM19.2 7.5c1 1.6 1 3.9 0 5.5",
    },
  ],
  sun: [
    { cx: 12, cy: 12, r: 4 },
    { d: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" },
  ],
  moon: [{ d: "M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z" }],
  help: [
    { cx: 12, cy: 12, r: 8.2 },
    { d: "M9.6 9.5a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8" },
    { cx: 12, cy: 16.5, r: 1, fill: "currentColor", stroke: "none" },
  ],
  creditCard: [{ x: 3.5, y: 5.5, width: 17, height: 13, rx: 2 }, { d: "M3.5 10h17M7 14.5h4" }],
  star: [{ d: "M12 4.2 14.3 9l5.2.7-3.8 3.6.9 5.2L12 16l-4.6 2.5.9-5.2L4.5 9.7 9.7 9Z" }],
  meeting: [
    { d: "M4 9.5h16M6 9.5 4.5 19M18 9.5 19.5 19" },
    { cx: 8.5, cy: 5.7, r: 1.7 },
    { cx: 15.5, cy: 5.7, r: 1.7 },
  ],
  dashboard: [
    { x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.8 },
    { x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.8 },
    { x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.8 },
    { x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.8 },
  ],
  settings: [
    {
      d: "M10.7 3.9a2.6 2.6 0 0 1 2.6 0l4.9 2.8a2.6 2.6 0 0 1 1.3 2.3v6a2.6 2.6 0 0 1-1.3 2.3l-4.9 2.8a2.6 2.6 0 0 1-2.6 0l-4.9-2.8A2.6 2.6 0 0 1 4.5 15V9a2.6 2.6 0 0 1 1.3-2.3Z",
    },
    { cx: 12, cy: 12, r: 2.9 },
  ],
  panel: [{ x: 3.5, y: 5, width: 17, height: 14, rx: 2.6 }, { d: "M14.5 5v14" }],
  downSmall: [{ d: "m8 10 4 4 4-4" }],
  nextSmall: [{ d: "m10 8 4 4-4 4" }],
  speak: [{ d: "M5 12v.01M8.5 9v6M12 6v12M15.5 9v6M19 12v.01" }],
  invitation: [{ d: "M7 17 17 7M9 7h8v8" }],
  image: [
    { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3.2 },
    { cx: 8.7, cy: 9.5, r: 1.6 },
    { d: "m4 17.3 4.7-4.4 3.3 3.1 3.5-3.6 4.7 4.5" },
  ],
  camera: [
    {
      d: "M5.5 7.7h2.3L9.3 5.4h5.4l1.5 2.3h2.3a2.3 2.3 0 0 1 2.3 2.3v6.8a2.3 2.3 0 0 1-2.3 2.3h-13a2.3 2.3 0 0 1-2.3-2.3V10a2.3 2.3 0 0 1 2.3-2.3Z",
    },
    { cx: 12, cy: 13.2, r: 3.3 },
  ],
  scan: [
    {
      d: "M4 8.5V7a3 3 0 0 1 3-3h1.5M15.5 4H17a3 3 0 0 1 3 3v1.5M20 15.5V17a3 3 0 0 1-3 3h-1.5M8.5 20H7a3 3 0 0 1-3-3v-1.5M7 12h10",
    },
  ],
  silent: [
    { d: "M7.3 7.3A6 6 0 0 0 6 11v5.5L4.5 18H18M9.2 5.7A6 6 0 0 1 18 11v4M10 20.8h4M4 4l16 16" },
  ],
  ban: [{ cx: 12, cy: 12, r: 8.2 }, { d: "M6.3 6.3 17.7 17.7" }],
  checkbox: [
    {
      d: "M4 13.5h4.2l1.4 2.5h4.8l1.4-2.5H20M4 13.5 6.3 6.4A2 2 0 0 1 8.2 5h7.6a2 2 0 0 1 1.9 1.4L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z",
    },
  ],
  pin: [{ d: "M9.2 3.8h5.6l-.7 6.2 3.2 3H6.7l3.2-3ZM12 13v7.2" }],
  copy: [
    { x: 8.5, y: 8.5, width: 11.5, height: 11.5, rx: 2.4 },
    { d: "M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" },
  ],
  quote: [{ d: "M10 7.5H5.5v5.5h3.8c0 2.2-1 3.3-3 3.8M19 7.5h-4.5v5.5h3.8c0 2.2-1 3.3-3 3.8" }],
  trash: [
    {
      d: "M4.5 6.5h15M9.5 6V4.2h5V6M6.5 6.5l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M10 10.5v5.5M14 10.5v5.5",
    },
  ],
  fingerprint: [
    {
      d: "M7 18.5c-1-2-1.5-4-1.5-6.3A6.5 6.5 0 0 1 12 5.7a6.5 6.5 0 0 1 6.5 6.5c0 1.8-.2 3.5-.6 5M9.3 19.6c-1-2.3-1.4-4.6-1.4-7.2a4.1 4.1 0 0 1 8.2 0c0 2.6-.4 5-1.2 7.3M12 12.3c0 3-.2 5.5-1 8",
    },
  ],
  video: [{ x: 3.5, y: 6.5, width: 11.5, height: 11, rx: 2.4 }, { d: "m15 10.7 5.5-3v8.6l-5.5-3" }],
  grid: [{ x: 4, y: 4, width: 16, height: 16, rx: 2.6 }, { d: "M12 4v16M4 12h16" }],
  list: [{ d: "M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4.2 6.5v.01M4.2 12v.01M4.2 17.5v.01" }],
  link: [
    {
      d: "M10 14.2a3.6 3.6 0 0 0 5.3.3l3-3a3.7 3.7 0 0 0-5.2-5.2l-1.3 1.3M14 9.8a3.6 3.6 0 0 0-5.3-.3l-3 3a3.7 3.7 0 0 0 5.2 5.2l1.3-1.3",
    },
  ],
  chip: [
    { x: 6.5, y: 6.5, width: 11, height: 11, rx: 2.2 },
    {
      d: "M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3",
    },
  ],
  mobile: [{ x: 7, y: 3, width: 10, height: 18, rx: 2.6 }, { d: "M11 18.2h2" }],
  dialpad: [
    { x: 3, y: 6, width: 18, height: 12, rx: 2.4 },
    { d: "M7 10v.01M10.3 10v.01M13.7 10v.01M17 10v.01M8 14h8" },
  ],
  exit: [
    {
      d: "M14 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H14M10.5 12H20M16.5 8.5 20 12l-3.5 3.5",
    },
  ],
  marker: [{ d: "M5 19.2h14M8 15.5l-.8-2.7L15.8 4.2l3.5 3.5-8.6 8.6Z" }],
  smile: [
    { cx: 12, cy: 12, r: 8.2 },
    { d: "M8.8 14.2c1.7 2.1 4.7 2.1 6.4 0M9.3 9.7v.01M14.7 9.7v.01" },
  ],
  flag: [{ d: "M6 20.5V4.5M6 5h11.5l-2.3 3.8 2.3 3.7H6" }],
  lightbulb: [
    {
      d: "M9.5 17.5h5M10.3 20.5h3.4M9.3 14.7A5.8 5.8 0 1 1 14.7 14.7c-.4.3-.7.8-.7 1.3v1.5h-4V16c0-.5-.3-1-.7-1.3Z",
    },
  ],
  briefcase: [
    {
      d: "M5.5 8.5h13l-.9 10a1.7 1.7 0 0 1-1.7 1.5H8.1a1.7 1.7 0 0 1-1.7-1.5ZM9 11V7.5a3 3 0 0 1 6 0V11",
    },
  ],
  power: [{ d: "M12 4v7.5M7.3 6.8a7.3 7.3 0 1 0 9.4 0" }],
  share: [
    {
      d: "M12 14.5V4M8.2 7.5 12 3.8l3.8 3.7M5.5 12v6.5A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5V12",
    },
  ],
  upload: [{ d: "M12 15.5V5M8 8.8 12 4.8l4 4M5 18.5h14" }],
  reply: [{ d: "M9.5 7 4.5 12l5 5M5 12h8.5a5.5 5.5 0 0 1 5.5 5.5v1" }],
  notebook: [
    { x: 5.5, y: 3.5, width: 13.5, height: 17, rx: 2.2 },
    { d: "M9 3.5v17M3.8 8h3.4M3.8 12h3.4M3.8 16h3.4" },
  ],
  table: [{ x: 4, y: 5, width: 16, height: 14, rx: 2.6 }, { d: "M4 9.9h16M9.7 9.9V19" }],
  board: [
    { x: 4, y: 4.5, width: 4.6, height: 15, rx: 1.5 },
    { x: 9.7, y: 4.5, width: 4.6, height: 9.5, rx: 1.5 },
    { x: 15.4, y: 4.5, width: 4.6, height: 12, rx: 1.5 },
  ],
  done: [{ d: "M11 7h9M11 17h9M4 7l1.7 1.7L8.8 5.5M4 17l1.7 1.7 3.1-3.2" }],
  cart: [
    {
      d: "M3.5 4.8h1.9a1 1 0 0 1 1 .8l1.5 8.2a1.2 1.2 0 0 0 1.2 1h7.6a1.2 1.2 0 0 0 1.2-.9l1.5-5.7H7",
    },
    { cx: 9.7, cy: 18.7, r: 1.3 },
    { cx: 16.3, cy: 18.7, r: 1.3 },
  ],
  grip: [
    { cx: 9.5, cy: 7, r: 1.4, fill: "currentColor", stroke: "none" },
    { cx: 14.5, cy: 7, r: 1.4, fill: "currentColor", stroke: "none" },
    { cx: 9.5, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" },
    { cx: 14.5, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" },
    { cx: 9.5, cy: 17, r: 1.4, fill: "currentColor", stroke: "none" },
    { cx: 14.5, cy: 17, r: 1.4, fill: "currentColor", stroke: "none" },
  ],
  record: [
    { cx: 12, cy: 12, r: 8 },
    { cx: 12, cy: 12, r: 3.2, fill: "currentColor", stroke: "none" },
  ],
  keyboard: [
    { x: 3, y: 6.5, width: 18, height: 11, rx: 2.6 },
    { d: "M7 10.5v.01M10.3 10.5v.01M13.7 10.5v.01M17 10.5v.01M8.5 14h7" },
  ],
  minus: [{ d: "M6 12h12" }],
  code: [{ d: "m8.5 8-4 4 4 4M15.5 8l4 4-4 4" }],
  frame: [{ x: 5, y: 6, width: 14, height: 12, rx: 1.8, strokeDasharray: "3.100 2.500" }],
  face: [
    {
      d: "M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2M9 9.3v1.3M15 9.3v1.3M12.2 9.3v3.4h-.9M9.3 15.4c1.6 1.3 3.8 1.3 5.4 0",
    },
  ],
  filter: [{ d: "M4.5 7h15M7.5 12h9M10.5 17h3" }],
  wrench: [
    {
      d: "M19.6 6.2a4.6 4.6 0 0 1-6 5.9l-6.7 6.7a1.9 1.9 0 0 1-2.7-2.7l6.7-6.7a4.6 4.6 0 0 1 5.9-6l-2.7 2.7.5 2.3 2.3.5z",
    },
  ],
} satisfies Record<string, DrawingPart[]>;

export type IconName = keyof typeof icons;
