import type { DesktopActivity, DesktopActivityTarget } from "@secondfire/contracts";
import type { MenuItemConstructorOptions } from "electron";

/** A screen's camera housing, in points from the screen's top left corner. */
export type Notch = { left: number; width: number; height: number };

const WING = 64;
const OPEN_WIDTH = 500;
const OPEN_HEIGHT = 250;
/** The curves that join the black to the edge of the screen, on each side. */
const EAR = 9;
const CAPTION_GAP = 7;
const CAPTION_HEIGHT = 44;
/** The line around the open card, which needs a point of window below it. */
const EDGE = 1;
/** How far the open card's shadow reaches, on each side and below. */
const SHADOW = { side: 80, below: 110 };
export const PANEL_WIDTH = 412;
const ORIGIN = "https://activity.invalid";
export const EXPAND = "expand";
export const COLLAPSE = "collapse";
export const QUIT = "quit";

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

type Request = DesktopActivity["requests"][number];
type Job = DesktopActivity["working"][number];

/** Where the window around the housing sits for a page of this height. */
export function notchBounds(
  display: { x: number; y: number },
  notch: Notch,
  size: { open: boolean; height: number },
) {
  const width = (size.open ? OPEN_WIDTH : notch.width + 2 * WING) + 2 * EAR;
  return {
    x: Math.round(display.x + notch.left + notch.width / 2 - width / 2),
    y: display.y,
    width,
    height: Math.round(size.height) + (size.open ? EDGE : 0),
  };
}

type Bounds = ReturnType<typeof notchBounds>;

/** The caption hangs below the strip. The gap between them belongs to whatever is behind. */
export const captionBounds = (strip: Bounds): Bounds => ({
  x: strip.x + EAR,
  y: strip.y + strip.height + CAPTION_GAP,
  width: strip.width - 2 * EAR,
  height: CAPTION_HEIGHT,
});

/** The window that only holds the open card's shadow. */
export const shadowBounds = (card: Bounds): Bounds => ({
  x: card.x + EAR - SHADOW.side,
  y: card.y,
  width: card.width - 2 * EAR + 2 * SHADOW.side,
  height: card.height - EDGE + SHADOW.below,
});

/**
 * The request worth putting forward. With the app in front, the one already on screen is not
 * repeated, and a page that is neither Home nor elsewhere keeps the request to itself.
 */
export function offered(activity: DesktopActivity, inFront: boolean): Request | undefined {
  if (!inFront) return activity.requests[0];
  if (activity.quiet) return undefined;
  return activity.requests.find((request) => request.id !== activity.shown);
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
        sublabel: request.detail || request.bot,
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
const href = (action: string) => `${ORIGIN}/${encodeURIComponent(action)}`;
const face = (icon: string | undefined, size: number) =>
  icon
    ? `<img src="${icon}" alt="" width="${size}" height="${size}">`
    : `<i class="blank" style="width:${size}px;height:${size}px"></i>`;

/** What a followed link asks for, or null for any other address. */
export function actionOf(url: string): string | null {
  if (!url.startsWith(`${ORIGIN}/`)) return null;
  try {
    return decodeURIComponent(url.slice(ORIGIN.length + 1));
  } catch {
    return null;
  }
}

/** Draws links, and puts the keyboard back on the one it was on before the page was redrawn. */
const linker =
  (focused: string | null) =>
  (action: string, className: string, content: string, label = "") => {
    const keep = focused === action ? " autofocus" : "";
    const name = label ? ` aria-label="${asText(label)}"` : "";
    return `<a class="${className}" href="${href(action)}"${name}${keep}>${content}</a>`;
  };

const BASE = `
*{box-sizing:border-box;margin:0;user-select:none;-webkit-user-drag:none}
body{overflow:hidden;font:13px/1.35 -apple-system,system-ui,sans-serif;color:var(--t1);--t1:#f4f4f5;--t2:#bcbcc4;--t3:#8e8e96;--light:rgba(255,255,255,.075);--line:rgba(255,255,255,.09)}
a{color:inherit;text-decoration:none;cursor:default}
a:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
img,.blank{flex:none;display:block}
.blank{border-radius:50%;background:#8e8e96}
.words{flex:1;min-width:0}
.words b,.words span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.words b{font-weight:600}
.words span{color:var(--t2)}
header{display:flex;align-items:center;gap:15px;min-width:0}
header .words b{font-size:15px;line-height:20px}
.box{display:flex;align-items:center;gap:11px;padding:12px;border-radius:12px;background:var(--light);min-width:0}
.box svg{flex:none;color:var(--t2)}
.box span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.from{color:var(--t2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill{display:inline-flex;align-items:center;justify-content:center;flex:none;height:32px;padding:0 18px;border-radius:16px;background:#38383e;color:#f4f4f5;font-weight:600}
.later{color:var(--t2);height:32px;line-height:32px;padding:0 4px;margin-right:auto}
.row{display:flex;align-items:center;gap:12px;min-height:40px;padding:0 12px;border-radius:10px;min-width:0}
.row span.one{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row em{font-style:normal;color:var(--t2);margin-left:4px}
.row time{color:var(--t3);font-variant-numeric:tabular-nums}
h1{font-size:13px;font-weight:600;color:var(--t3);padding:8px 12px 4px}
footer{display:flex;align-items:center;gap:8px}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
`;

const NOTCH_STYLE = `
main{position:relative;margin:0 ${EAR}px;background:#000;border-radius:0 0 13px 13px}
main::before,main::after{content:"";position:absolute;top:0;width:${EAR}px;height:${EAR}px}
main::before{left:-${EAR}px;background:radial-gradient(circle at 0 100%,transparent 8.6px,#000 ${EAR}px)}
main::after{right:-${EAR}px;background:radial-gradient(circle at 100% 100%,transparent 8.6px,#000 ${EAR}px)}
main[data-open]{height:calc(100vh - ${EDGE}px);border-radius:0 0 26px 26px;display:flex;flex-direction:column;box-shadow:0 0 0 .5px rgba(255,255,255,.14)}
.top{display:flex;flex:none;align-items:center;justify-content:space-between;padding:0 15px}
.faces{display:flex}
.faces>*+*{margin-left:-4px}
.count{min-width:24px;height:19px;padding:0 7px;border-radius:10px;background:rgba(242,183,110,.2);color:#f2b76e;font-weight:650;font-size:12px;text-align:center;line-height:19px}
.dots{display:flex;gap:5px}
.dots i{width:6px;height:6px;border-radius:50%;background:#9d8cff;animation:pulse 1.8s infinite}
.dots i:nth-child(2){animation-delay:.25s}
.dots i:nth-child(3){animation-delay:.5s}
.body{flex:1;display:flex;flex-direction:column;min-height:0;padding:6px 14px 14px;overflow:hidden;border-radius:0 0 26px 26px}
.body header{padding:4px 0 12px 4px}
.close{align-self:flex-start;flex:none;font-size:20px;line-height:20px;padding:0 4px;color:var(--t2)}
.body .from{padding:8px 4px 0}
.body footer{margin-top:auto;padding:8px 0 0 4px;justify-content:flex-end}
.body .open{background:#f6f6f4;color:#141416}
.entering main[data-open]{animation:grow .42s cubic-bezier(.3,1.2,.4,1) backwards}
.entering .body{animation:drop .4s .08s cubic-bezier(.2,.9,.3,1) both}
@keyframes grow{from{clip-path:inset(0 97px calc(100% - 34px) 97px round 0 0 13px 13px)}to{clip-path:inset(0 -${EAR}px -${EDGE}px round 0 0 26px 26px)}}
@media (prefers-color-scheme:light){main[data-open]{box-shadow:0 0 0 .5px rgba(0,0,0,.2)}}
@keyframes drop{from{opacity:0;transform:translateY(-10px)}}
@keyframes pulse{50%{opacity:.35}}
`;

const CAPTION_STYLE = `
.caption{display:flex;align-items:center;gap:9px;height:100vh;padding:0 6px 0 12px;border-radius:22px;background:rgba(24,24,27,.94);box-shadow:inset 0 0 0 1px rgba(255,255,255,.13);font-size:14px;white-space:nowrap}
.caption .say{display:flex;align-items:center;gap:9px;flex:1;min-width:0;height:100%}
.caption .say span{min-width:0;overflow:hidden;text-overflow:ellipsis;color:#d7d7dc}
.caption b{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis}
.entering .caption{animation:down .5s cubic-bezier(.3,1.3,.4,1) both}
@keyframes down{from{opacity:0;transform:translateY(-26px) scale(.86)}}
`;

const SHADOW_STYLE = `
main{height:calc(100vh - ${SHADOW.below}px);margin:0 ${SHADOW.side}px;border-radius:0 0 26px 26px;box-shadow:0 26px 70px rgba(0,0,0,.6);animation:show .42s both}
@keyframes show{from{opacity:0}}
@media (prefers-color-scheme:light){main{box-shadow:0 22px 60px rgba(30,30,50,.3)}}
`;

const PANEL_STYLE = `
body{padding:6px;background:#242428;border-radius:18px;box-shadow:inset 0 0 0 1px var(--line);height:100vh;overflow-y:auto;animation:fall .24s both}
.first{padding:12px;margin-bottom:4px;border-radius:13px;background:radial-gradient(420px 130px at 12% 0,rgba(242,183,110,.2),transparent),rgba(242,183,110,.08);box-shadow:inset 0 0 0 1px rgba(242,183,110,.3)}
.first header{margin-bottom:12px}
.first header .words b{font-size:14px;line-height:19px}
.first .from{padding-top:8px}
.first footer{margin-top:12px;justify-content:flex-end}
.quiet{color:var(--t2);min-height:34px}
.section{border-top:1px solid var(--line);margin-top:5px}
.end{border-top:1px solid var(--line);border-radius:0 0 10px 10px;margin-top:5px;color:var(--t2);min-height:38px}
@media (prefers-color-scheme:light){body{--t1:#1b1b20;--t2:#55555e;--t3:#6b6b74;--light:rgba(24,24,34,.05);--line:rgba(24,24,34,.1);background:#fbfbfc}.pill{background:#e6e6e9;color:#1b1b20}}
@keyframes fall{from{opacity:0;transform:translateY(-10px)}}
`;

const DOCUMENT_GLYPH = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/></svg>`;

const page = (style: string, body: string, entering: boolean) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${BASE}${style}</style><body${
    entering ? ' class="entering"' : ""
  }>${body}</body>`;

const minutes = (since: number | undefined, now: number, unit: string) =>
  since === undefined
    ? ""
    : `<time>${Math.max(1, Math.round((now - since) / 60_000))} ${asText(unit)}</time>`;

const detailBox = (request: Request) =>
  request.detail
    ? `<div class="box">${DOCUMENT_GLYPH}<span>${asText(request.detail)}</span></div>`
    : "";
const sender = (request: Request) =>
  request.from ? `<p class="from">${asText(request.from)}</p>` : "";
const headline = (request: Request, size: number) =>
  `${face(request.icon, size)}<span class="words"><b>${asText(request.title)}</b><span>${asText(
    request.bot,
  )}</span></span>`;

type NotchState = {
  open: boolean;
  /** The request put forward, if any. */
  request: Request | undefined;
  /** The link the keyboard was on. */
  focused: string | null;
  /** True for the one drawing that animates in. */
  entering?: boolean;
};

/** The height of the page `notchPage` draws for the same arguments. */
export function notchHeight(activity: DesktopActivity, notch: Notch, state: NotchState) {
  if (!state.open) return notch.height;
  if (state.request) return OPEN_HEIGHT;
  const rows = Math.min(activity.working.length, 3) + (activity.waiting > 0 ? 1 : 0);
  return notch.height + 20 + rows * 40 + (activity.working.length > 0 ? 30 : 0);
}

/** The black strip around the housing, or the card it opens into. */
export function notchPage(activity: DesktopActivity, notch: Notch, state: NotchState): string {
  const { labels, requests, working, waiting } = activity;
  const { open, request, focused } = state;
  const link = linker(focused);
  const shownFaces = (working.length > 0 ? working : requests).slice(0, 3);
  const faces = shownFaces.map((item) => face(item.icon, 19)).join("");
  const right =
    waiting > 0
      ? `<span class="count">${waiting}</span>`
      : `<span class="dots">${working
          .slice(0, 3)
          .map(() => "<i></i>")
          .join("")}</span>`;
  const name = [
    waiting > 0 ? `${labels.needsYou} ${waiting}` : "",
    working.length > 0 ? labels.working : "",
  ]
    .filter(Boolean)
    .join(", ");
  const strip = link(
    open ? COLLAPSE : EXPAND,
    "top",
    `<span class="faces">${faces}</span>${right}`,
    name,
  ).replace('class="top"', `class="top" style="height:${notch.height}px"`);

  let panel = "";
  if (open && request) {
    panel = `<div class="body"><header>${headline(request, 30)}${link(COLLAPSE, "close", "×", labels.close)}</header>${detailBox(
      request,
    )}${sender(request)}<footer>${link(COLLAPSE, "later", asText(labels.notNow))}${link(
      `request:${request.id}`,
      "pill open",
      asText(labels.open),
    )}</footer></div>`;
  } else if (open) {
    // A request with no card of its own, such as help on a bot's screen, is in the list of all.
    const all =
      waiting > 0 ? link("all", "row", `<span class="one">${asText(labels.all)}</span>`) : "";
    const rows = working
      .slice(0, 3)
      .map((job) => link(`job:${job.id}`, "row", jobRow(job, labels.minutes)))
      .join("");
    panel = `<div class="body">${all}${rows ? `<h1>${asText(labels.working)}</h1>${rows}` : ""}</div>`;
  }
  return page(
    NOTCH_STYLE,
    `<main${open ? " data-open" : ""}>${strip}${panel}</main>`,
    state.entering === true,
  );
}

/** The caption under the closed strip: the request put forward, or the first at work. */
export function captionPage(activity: DesktopActivity, state: NotchState): string | null {
  const { request } = state;
  const job = request ? undefined : activity.working[0];
  const link = linker(state.focused);
  let caption: string;
  if (request)
    caption = `${link(
      EXPAND,
      "say",
      `${face(request.icon, 24)}<b>${asText(request.bot)}</b><span>${asText(request.title)}</span>`,
    )}${link(`request:${request.id}`, "pill", asText(activity.labels.open))}`;
  else if (job)
    caption = link(
      `job:${job.id}`,
      "say",
      `${face(job.icon, 24)}<b>${asText(job.name)}</b><span>${asText(job.detail)}</span>`,
    );
  else return null;
  return page(CAPTION_STYLE, `<div class="caption">${caption}</div>`, state.entering === true);
}

/** The open card's shadow, apart from it so that clicks go through. */
export const shadowPage = () => page(SHADOW_STYLE, "<main></main>", false);

const jobRow = (job: Job, unit: string, now = Date.now()) =>
  `${face(job.icon, 22)}<span class="one"><b>${asText(job.name)}</b><em>${asText(job.detail)}</em></span>${minutes(
    job.since,
    now,
    unit,
  )}`;

export function panelHeight(activity: DesktopActivity) {
  const first = activity.requests[0];
  const others = activity.requests.slice(1, 4).length;
  const jobs = Math.min(activity.working.length, 3);
  return (
    12 +
    (first ? 110 + (first.detail ? 52 : 0) + (first.from ? 26 : 0) : 0) +
    others * 40 +
    (activity.waiting > 0 ? 34 : 0) +
    (jobs ? 36 + jobs * 40 : 0) +
    2 * 43
  );
}

/** The panel under the menu bar symbol, for a screen without a housing. */
export function panelPage(activity: DesktopActivity, focused: string | null, now = Date.now()) {
  const { labels, requests, working, waiting } = activity;
  const link = linker(focused);
  const [first, ...others] = requests;
  const card = first
    ? `<section class="first"><header>${headline(first, 30)}</header>${detailBox(first)}${sender(
        first,
      )}<footer>${link(COLLAPSE, "later", asText(labels.notNow))}${link(`request:${first.id}`, "pill", asText(labels.open))}</footer></section>`
    : "";
  const rows = others
    .slice(0, 3)
    .map((request) =>
      link(
        `request:${request.id}`,
        "row",
        `${face(request.icon, 24)}<span class="one"><b>${asText(request.title)}</b></span>${minutes(
          request.since,
          now,
          labels.minutes,
        )}`,
      ),
    )
    .join("");
  const all =
    waiting > 0 ? link("all", "row quiet", `<span class="one">${asText(labels.all)}</span>`) : "";
  const jobs = working.slice(0, 3);
  const under = jobs.length
    ? `<div class="section"><h1>${asText(labels.working)} ${working.length}</h1>${jobs
        .map((job) => link(`job:${job.id}`, "row", jobRow(job, labels.minutes, now)))
        .join("")}</div>`
    : "";
  return page(
    PANEL_STYLE,
    `${card}${rows}${all}${under}${link("app", "row end", `<span class="one">${asText(labels.openApp)}</span>`)}${link(
      QUIT,
      "row end",
      `<span class="one">${asText(labels.quit)}</span>`,
    )}`,
    false,
  );
}
