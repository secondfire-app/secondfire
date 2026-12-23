const publicOrigin = "https://secondfire.app";

/** The public site shares its origin with the desktop app. Keep profile keys origin-only. */
export function desktopDocumentUrl(url: string): string {
  return url === publicOrigin || url === `${publicOrigin}/` ? `${publicOrigin}/app` : url;
}
