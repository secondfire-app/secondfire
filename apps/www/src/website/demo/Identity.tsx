import { flames, flameValue } from "@rakazo/core";
import { Flame } from "@rakazo/ui-web/secondfire-avatar";
import { people } from "../copy";

export function Avatar({ id, size = 22 }: { id: 0 | 1 | 2; size?: number }) {
  const role = ([1, 7, 8] as const)[id]; // SECONDFIRE: flames
  return (
    <Flame
      className="team-avatar"
      identity={people[id].name}
      size={size}
      color={flameValue(flames.length + role, flames[role].hex)} // SECONDFIRE: flames
      moving={false}
      paused
    />
  );
}

const paths = {
  invoices: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21Z M9 8h6 M9 12h4",
  orders: "M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5",
  quotes: "M5 3h10l4 4v14H5Z M9 9h3M9 13h6M9 17h4",
  customer: "M3 5h18v14H3ZM3 6l9 7 9-7",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  wait: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v6M12 16v.25",
  handoff: "M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4",
  play: "M6 4v16l13-8Z",
  pause: "M7 5v14M17 5v14",
  replay: "M3 4v6h6 M3 10a9 9 0 1 1 2 8",
  chat: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z",
  computer: "M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2z M12 17v4 M7 21h10",
  memory: "M5 4a2 2 0 0 1 2-2h13v17H7a2 2 0 0 0 0 4h13 M5 4v17 M10 7h6 M10 11h4",
  send: "M12 20V4m-7 7 7-7 7 7",
  down: "m6 9 6 6 6-6",
  done: "M4 12l5 5L20 6",
  sheet: "M5 2h10l4 4v16H5Z M9 10h6M9 14h6M9 18h4",
  web: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18 M12 3a15 15 0 0 0 0 18M12 3a15 15 0 0 1 0 18",
  expand: "M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6",
  close: "M6 6l12 12M6 18 18 6",
  edit: "m14 6 4 4 M4 16 16.8 3.2a2 2 0 0 1 4 4L8 20l-5 1Z",
  tune: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  pointer: "M4 3l15 9-7 1-4 7z M12 13l5 8",
  lock: "M6 10h12q2 0 2 2v8q0 2-2 2H6q-2 0-2-2v-8q0-2 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 15v2",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={name === "pause" ? 4 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
