/** Product name in a screen-control error. Tests keep the original name. */
function screenProductName(): string {
  return process.env.KOALA_PILOT === "1" ? "Secondfire" : "Rakazo";
}

/** Shown when screen control would target the desktop app's own window. */
export function ownWindowRefusal(): string {
  return `${screenProductName()} can't use its own window.`;
}

/** Shown when Windows refuses an app that runs at a higher integrity level. */
export function elevatedAppRefusal(app: string): string {
  return `Windows doesn't let ${screenProductName()} use ${app}, usually because it runs as administrator.`;
}
