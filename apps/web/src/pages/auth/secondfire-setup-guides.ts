// The public docs site is not published. These setup guides open the same pages on the active
// line. When secondfire.app/docs answers, change only this base and drop the `.md` suffix below.
const SETUP_GUIDE_BASE =
  "https://github.com/secondfire-app/secondfire/blob/secondfire/linea-attiva/docs";

/** One setup guide. `page` is the document name without an extension. */
export function setupGuide(
  page: "self-host-accounts" | "self-host-integrations",
  anchor: string,
): string {
  return `${SETUP_GUIDE_BASE}/${page}.md#${anchor}`;
}
