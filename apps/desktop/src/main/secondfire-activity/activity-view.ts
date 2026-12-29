import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import type { MenuItemConstructorOptions } from "electron";

/** A screen's camera housing, in points from the screen's top left corner. */
export type Notch = { left: number; width: number; height: number };

const WING = 64;
const OPEN_WIDTH = 480;
const ORIGIN = "https://activity.invalid";
export const EXPAND = "expand";
export const COLLAPSE = "collapse";

/** The screens that have a housing, by the id Electron gives the same display. */
export function parseNotches(json: string): Map<number, Notch> {
  const notches = new Map<number, Notch>();
  let screens: unknown;
  try {
    screens = JSON.parse(json);
  } catch {
    return notches;
  }
  if (!Array.isArray(screens)) return notches;
  for (const screen of screens) {
    const { id, width, left, right, height } = screen ?? {};
    if (![id, width, left, right, height].every(Number.isFinite)) continue;
    // Without a housing the areas beside it are empty. With one, what lies between them is it.
    const housing = width - left - right;
    if (left <= 0 || right <= 0 || height <= 0 || housing <= 0 || housing > width / 2) continue;
    notches.set(id, { left, width: housing, height });
  }
  return notches;
}

export function notchBounds(display: { x: number; y: number }, notch: Notch, height?: number) {
  const width = height === undefined ? notch.width + 2 * WING : OPEN_WIDTH;
  return {
    x: Math.round(display.x + notch.left + notch.width / 2 - width / 2),
    y: display.y,
    width,
    height: Math.round(height ?? notch.height),
  };
}

export const hasSomething = ({ waiting, working }: DesktopActivity) =>
  waiting > 0 || working.length > 0;

/** The rows the menu bar menu gains, above its own. */
export function activityMenu(
  activity: DesktopActivity,
  open: (target: DesktopActivityTarget) => void,
  image: (icon: string | undefined) => MenuItemConstructorOptions["icon"],
): MenuItemConstructorOptions[] {
  const { labels, requests, working, waiting } = activity;
  const items: MenuItemConstructorOptions[] = [];
  if (waiting > 0) {
    items.push({ label: labels.needsYou, enabled: false });
    for (const request of requests)
      items.push({
        label: request.title,
        sublabel: request.detail || request.from,
        icon: image(request.icon),
        click: () => open(`request:${request.id}`),
      });
    items.push({ label: labels.all, click: () => open("all") }, { type: "separator" });
  }
  if (working.length > 0) {
    items.push({ label: labels.working, enabled: false });
    for (const job of working)
      items.push({
        label: job.name,
        sublabel: job.detail,
        icon: image(job.icon),
        click: () => open(`job:${job.id}`),
      });
    items.push({ type: "separator" });
  }
  return items;
}

const asText = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const link = (action: string, className: string, content: string, label?: string) =>
  `<a class="${className}" href="${ORIGIN}/${encodeURIComponent(action)}"${
    label ? ` aria-label="${asText(label)}"` : ""
  }>${content}</a>`;
const face = (icon: string | undefined, size: number) =>
  icon ? `<img src="${icon}" alt="" width="${size}" height="${size}">` : "";

/** What a followed link asks for, or null for any other address. */
export function actionOf(url: string): string | null {
  if (!url.startsWith(`${ORIGIN}/`)) return null;
  try {
    return decodeURIComponent(url.slice(ORIGIN.length + 1));
  } catch {
    return null;
  }
}

const STYLE = `
*{box-sizing:border-box;margin:0;user-select:none;-webkit-user-drag:none}
body{overflow:hidden;font:13px/1.35 -apple-system,system-ui,sans-serif;color:#f4f4f5}
main{width:100vw;height:100vh;background:#000;border-radius:0 0 13px 13px;overflow:hidden}
main[data-open]{border-radius:0 0 26px 26px}
a{color:inherit;text-decoration:none;cursor:default}
a:focus-visible{outline:2px solid #fff;outline-offset:-2px}
.top{display:flex;align-items:center;justify-content:space-between;padding:0 14px}
.faces{display:flex;gap:3px}
.count{min-width:24px;height:19px;padding:0 7px;border-radius:10px;background:rgba(242,183,110,.2);color:#f2b76e;font-weight:650;font-size:12px;text-align:center;line-height:19px}
.panel{padding:6px 16px 14px}
header,.row{display:flex;align-items:center;gap:12px;min-width:0}
.words{flex:1;min-width:0}
.words b,.words span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.words span,.from{color:#bcbcc4}
header b{font-size:15px}
.close{align-self:flex-start;font-size:20px;line-height:20px;padding:0 4px;color:#bcbcc4}
.from{padding:10px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
footer{display:flex;justify-content:space-between;align-items:center;padding-top:14px}
.later{color:#bcbcc4;padding:8px 2px}
.open{background:#f6f6f4;color:#141416;font-weight:600;border-radius:18px;padding:8px 22px}
.row{padding:6px 0}
h1{font-size:12px;font-weight:600;color:#bcbcc4;padding:2px 0 4px}
`;

export const openHeight = (activity: DesktopActivity, notch: Notch) =>
  notch.height + (activity.requests[0] ? 138 : 46 + Math.min(activity.working.length, 3) * 44);

/** The black strip around the housing, and the first request or the work under way below it. */
export function notchPage(activity: DesktopActivity, notch: Notch, open: boolean): string {
  const { labels, requests, working, waiting } = activity;
  const faces = (working.length > 0 ? working : requests)
    .slice(0, 3)
    .map((item) => face(item.icon, 20))
    .join("");
  const top = `<span class="faces">${faces}</span>${
    waiting > 0 ? `<span class="count">${waiting}</span>` : "<span></span>"
  }`;
  const strip = link(
    open ? COLLAPSE : EXPAND,
    "top",
    top,
    [waiting > 0 ? `${labels.needsYou} ${waiting}` : "", working.length > 0 ? labels.working : ""]
      .filter(Boolean)
      .join(", "),
  ).replace('class="top"', `class="top" style="height:${notch.height}px"`);
  let panel = "";
  const request = requests[0];
  if (open && request)
    panel = `<header>${face(request.icon, 30)}<span class="words"><b>${asText(request.title)}</b><span>${asText(
      request.detail,
    )}</span></span>${link(COLLAPSE, "close", "×", labels.close)}</header><p class="from">${asText(
      request.from,
    )}</p><footer>${link(COLLAPSE, "later", asText(labels.notNow))}${link(
      `request:${request.id}`,
      "open",
      asText(labels.open),
    )}</footer>`;
  else if (open)
    panel = `<h1>${asText(labels.working)}</h1>${working
      .slice(0, 3)
      .map((job) =>
        link(
          `job:${job.id}`,
          "row",
          `${face(job.icon, 30)}<span class="words"><b>${asText(job.name)}</b><span>${asText(job.detail)}</span></span>`,
        ),
      )
      .join("")}`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${STYLE}</style><main${
    open ? " data-open" : ""
  }>${strip}${panel ? `<div class="panel">${panel}</div>` : ""}</main>`;
}
