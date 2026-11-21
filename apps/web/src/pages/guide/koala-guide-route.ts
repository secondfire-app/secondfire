import { useMatch } from "react-router-dom";

/**
 * Koala fork, Guida di Koala (21/11/2026): the «Guida» page at /app/guide, one chapter at
 * /app/guide/<id>, a part of it at /app/guide/<id>#<part>. Kept apart from the page, so the menu
 * and the board link to it without loading the guide's text.
 */
export const KOALA_GUIDE_ROUTE = "/app/guide";

export function koalaGuideChapterPath(id: string, part?: string) {
  return `${KOALA_GUIDE_ROUTE}/${encodeURIComponent(id)}${part ? `#${part}` : ""}`;
}

export function useKoalaGuideRoute() {
  const index = useMatch(KOALA_GUIDE_ROUTE);
  const chapter = useMatch(`${KOALA_GUIDE_ROUTE}/:chapterId`);
  return { active: Boolean(index || chapter), chapterId: chapter?.params.chapterId };
}
