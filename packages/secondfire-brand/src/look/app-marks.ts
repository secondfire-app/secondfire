import type { DrawingPart } from "./icons.js";

/** App identifiers have their own inks and a 16-unit grid. */
export const appMarks = {
  mail: [
    { x: 1.6, y: 3.2, width: 12.8, height: 9.6, rx: 2, fill: "#2F7BFF" },
    {
      d: "m2.9 5 5.1 3.9L13.1 5",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1.4,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  ],
  calendar: [
    { x: 2, y: 2.6, width: 12, height: 11.4, rx: 2.4, fill: "#ECECF1" },
    { d: "M2 5.9V5a2.4 2.4 0 0 1 2.4-2.4h7.2A2.4 2.4 0 0 1 14 5v.9Z", fill: "#F0463E" },
    {
      d: "M5 8.7h1.7M9.3 8.7H11M5 11.3h1.7M9.3 11.3H11",
      stroke: "#5B5B66",
      strokeWidth: 1.3,
      strokeLinecap: "round",
    },
  ],
  bank: [
    { d: "M8 1.8 14.2 5v1.3H1.8V5Z", fill: "#149A63" },
    {
      d: "M3.7 7.3h1.7v4.1H3.7ZM7.15 7.3h1.7v4.1h-1.7ZM10.6 7.3h1.7v4.1h-1.7ZM2 12.3h12v1.7H2Z",
      fill: "#149A63",
    },
  ],
  phone: [
    {
      d: "M4.2 1.9h1.6c.4 0 .7.3.8.7l.5 2c.1.3 0 .6-.3.8l-1 .8a7.8 7.8 0 0 0 4 4l.8-1c.2-.3.5-.4.8-.3l2 .5c.4.1.7.4.7.8v1.6c0 1.1-.9 2.2-2 2.2C6.7 14 2 9.3 2 3.9c0-1.1 1.1-2 2.2-2Z",
      fill: "#20B354",
    },
  ],
  people: [
    { cx: 6, cy: 5.3, r: 2.7, fill: "#7A5CFF" },
    { d: "M1.3 13.3c.2-3 2-4.6 4.7-4.6s4.5 1.6 4.7 4.6Z", fill: "#7A5CFF" },
    {
      d: "M9.8 2.9a2.5 2.5 0 0 1 0 4.7M11.5 9.1c1.9.4 3 1.9 3.2 4.2",
      fill: "none",
      stroke: "#7A5CFF",
      strokeWidth: 1.5,
      strokeLinecap: "round",
    },
  ],
  store: [
    { d: "M3 5.5h10l.8 6.9A1.6 1.6 0 0 1 12.2 14H3.8a1.6 1.6 0 0 1-1.6-1.6Z", fill: "#F47A1C" },
    {
      d: "M5.5 7V4.5a2.5 2.5 0 0 1 5 0V7",
      fill: "none",
      stroke: "#B65206",
      strokeWidth: 1.4,
      strokeLinecap: "round",
    },
  ],
  table: [
    { x: 2, y: 2, width: 12, height: 12, rx: 2.4, fill: "#1B9C57" },
    { d: "M2 6.2h12M2 10h12M6.7 6.2V14", stroke: "#fff", strokeWidth: 1.2 },
  ],
  document: [
    {
      d: "M4.4 1.6h5L13 5.2v7.6a1.6 1.6 0 0 1-1.6 1.6h-7a1.6 1.6 0 0 1-1.6-1.6V3.2a1.6 1.6 0 0 1 1.6-1.6Z",
      fill: "#4C6FFF",
    },
    { d: "M5.3 8h5.2M5.3 10.7h3.5", stroke: "#fff", strokeWidth: 1.3, strokeLinecap: "round" },
  ],
  message: [
    {
      d: "M8 2.2c3.7 0 6.4 2.3 6.4 5.3S11.7 12.8 8 12.8c-.6 0-1.2 0-1.7-.2L3.3 14l.5-2.6C2.3 10.5 1.6 9.1 1.6 7.5c0-3 2.7-5.3 6.4-5.3Z",
      fill: "#23B65F",
    },
    { d: "M5 6.6h6M5 9h3.8", stroke: "#fff", strokeWidth: 1.2, strokeLinecap: "round" },
  ],
  folder: [
    {
      d: "M1.6 4.6A1.6 1.6 0 0 1 3.2 3h2.9l1.5 1.7h5.2a1.6 1.6 0 0 1 1.6 1.6v5.1a1.6 1.6 0 0 1-1.6 1.6H3.2a1.6 1.6 0 0 1-1.6-1.6Z",
      fill: "#E0A21B",
    },
    { d: "M1.6 6.9h12.8", stroke: "#fff", strokeWidth: 1.1, opacity: 0.8 },
  ],
  key: [
    { x: 2.6, y: 6.7, width: 10.8, height: 7.3, rx: 2, fill: "#545A6B" },
    {
      d: "M5.2 6.7V5.1a2.8 2.8 0 0 1 5.6 0v1.6",
      fill: "none",
      stroke: "#545A6B",
      strokeWidth: 1.5,
    },
    { cx: 8, cy: 10.3, r: 1.2, fill: "#fff" },
  ],
  website: [
    { cx: 8, cy: 8, r: 6.3, fill: "#2A8FE5" },
    {
      d: "M1.9 8h12.2M8 1.8c2 1.8 2.8 3.9 2.8 6.2S10 12.4 8 14.2C6 12.4 5.2 10.3 5.2 8S6 3.6 8 1.8Z",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1,
    },
  ],
  parcel: [
    { d: "M1.5 4.2h7.7v7H1.5Z", fill: "#C2571A" },
    { d: "M9.9 6.3h2.5l2.1 2.4v2.5H9.9Z", fill: "#E58A3A" },
    { cx: 4.6, cy: 11.9, r: 1.5, fill: "#3A3A40" },
    { cx: 11.9, cy: 11.9, r: 1.5, fill: "#3A3A40" },
  ],
  signature: [
    { x: 2, y: 2, width: 12, height: 12, rx: 2.4, fill: "#5B45C9" },
    {
      d: "M4.2 9.8c1.6-4 2.8-4 2.6-1.4-.1 1.8 1.2.4 1.9-.7.5 1.5 1.4 1.5 3.1.4M4.3 12h7.4",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1.1,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  ],
  invoice: [
    { d: "M3.4 1.8h9.2v12.4l-1.8-1.1-1.5 1.1L8 13.1l-1.3 1.1-1.5-1.1-1.8 1.1Z", fill: "#0E8F8A" },
    {
      d: "M5.6 5h4.8M5.6 7.6h4.8M5.6 10.2h2.6",
      stroke: "#fff",
      strokeWidth: 1.1,
      strokeLinecap: "round",
    },
  ],
  video: [
    { x: 1.6, y: 4, width: 8.8, height: 8, rx: 2, fill: "#2F7BFF" },
    { d: "m11.2 7 3.2-1.9v5.8L11.2 9Z", fill: "#2F7BFF" },
  ],
  map: [
    {
      d: "M8 1.7a4.7 4.7 0 0 1 4.7 4.7c0 3.4-4.7 7.9-4.7 7.9S3.3 9.8 3.3 6.4A4.7 4.7 0 0 1 8 1.7Z",
      fill: "#E5463C",
    },
    { cx: 8, cy: 6.4, r: 1.8, fill: "#fff" },
  ],
  form: [
    { x: 2.4, y: 1.8, width: 11.2, height: 12.4, rx: 2, fill: "#A13FBF" },
    {
      d: "m4.7 5.5.9.9 1.5-1.7M8.7 5.5h2.7M4.7 9.9l.9.9 1.5-1.7M8.7 9.9h2.7",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1.1,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  ],
  photo: [
    { x: 1.8, y: 3, width: 12.4, height: 10, rx: 2, fill: "#D6459B" },
    { cx: 5.3, cy: 6.3, r: 1.2, fill: "#fff" },
    {
      d: "m3 11.8 3.3-3 1.9 1.7 2.5-2.7 2.5 2.9",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1.1,
      strokeLinejoin: "round",
    },
  ],
  code: [
    { x: 1.8, y: 2.6, width: 12.4, height: 10.8, rx: 2.2, fill: "#30333D" },
    {
      d: "m5.6 6.2-1.9 1.9 1.9 1.9M10.4 6.2l1.9 1.9-1.9 1.9",
      fill: "none",
      stroke: "#fff",
      strokeWidth: 1.2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  ],
  note: [
    { x: 2.4, y: 1.8, width: 11.2, height: 12.4, rx: 2, fill: "#F2B705" },
    { d: "M5 5.5h6M5 8.1h6M5 10.7h3.4", stroke: "#fff", strokeWidth: 1.2, strokeLinecap: "round" },
  ],
} satisfies Record<string, DrawingPart[]>;

export type AppMarkName = keyof typeof appMarks;
