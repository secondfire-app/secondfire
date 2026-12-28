/** Shown when screen control would target the desktop app's own window. */
export function ownWindowRefusal(): string {
  return "Secondfire can't use its own window.";
}

/** Shown when Windows refuses an app that runs at a higher integrity level. */
export function elevatedAppRefusal(app: string): string {
  return `Windows doesn't let Secondfire use ${app}, usually because it runs as administrator.`;
}
