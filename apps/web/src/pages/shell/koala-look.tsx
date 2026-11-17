/**
 * Koala: small pieces of the look approved on 17/11/2026 (graphic review) that the original's
 * screens call with one line each, so those screens stay close to the original.
 */

import type { ThreadMessage } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { isKoalaEmailDraft } from "../../components/koala-access-email";
import { desktopBridge } from "../../lib/desktop";
import { useMedia } from "../../lib/pages";
import { KoalaCompanyCapsule } from "./koala-menu";

// Inside the Mac app the page says so on its root, so koala-apple.css can keep the top of the
// window draggable (the web app in a browser has no window to drag).
if (typeof document !== "undefined" && desktopBridge()?.platform === "darwin")
  document.documentElement.setAttribute("data-koala-mac", "");

/** The product's name: a proper name, the same in every language. */
export const KOALA_PRODUCT_NAME = "Koala Manager";

/**
 * The top of the menu. On a phone, where the list of agents is a whole page: the capsule with
 * the company's name (second look, 17/11/2026). On a wide screen, until that look reaches it:
 * the logo's koala alone, which then carries the product's name for a reader.
 */
export function KoalaProductMark() {
  const wide = useMedia("(min-width: 768px)");
  if (!wide) return <KoalaCompanyCapsule />;
  return (
    <span data-koala-product className="flex min-w-0 items-center gap-2">
      <LogoAvatar size={28} motion={false} label={KOALA_PRODUCT_NAME} className="koala-mark" />
    </span>
  );
}

const noMedia = { matches: false, addEventListener() {}, removeEventListener() {} };
const phoneMedia = () =>
  typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 767px)") : noMedia;

/**
 * True on a phone, where the list of agents is a whole page. Unlike `useMedia` it answers false
 * where the browser has no `matchMedia` (a test's document), so the original's components that
 * ask it keep rendering there.
 */
export function useKoalaListPage(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = phoneMedia();
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => phoneMedia().matches,
    () => false,
  );
}

/** The name the original gives every person's first space; saved in the database, never renamed. */
export const KOALA_ORIGINAL_SPACE_NAME = "Personal";

/**
 * A space's (or its company's) name on screen. One still called by the original's default name
 * is shown as «Agenti»; a name a person gave stays. Display only: nothing is saved, and a field
 * that renames the space keeps showing the saved name.
 */
export function koalaSpaceLabel(name: string, agents: string): string {
  return name === KOALA_ORIGINAL_SPACE_NAME ? agents : name;
}

/**
 * The menu's heading for the list of agents: the space's name through `koalaSpaceLabel`. Only a
 * title that comes from the space is changed: a section a person called «Personal» keeps its name.
 */
export function koalaAgentsHeading<
  G extends {
    title?: string | null;
    subtitle?: string;
    sectionId?: string | null;
    spaceName: string;
  },
>(group: G, agents: string): G {
  if (group.spaceName !== KOALA_ORIGINAL_SPACE_NAME) return group;
  // With several spaces the title is always the space and the section is the subtitle; with one
  // space the title is the space only where no section gives it.
  const titleIsSpace = group.subtitle !== undefined || !group.sectionId;
  return {
    ...group,
    spaceName: agents,
    title: titleIsSpace && group.title === KOALA_ORIGINAL_SPACE_NAME ? agents : group.title,
  };
}

/**
 * Marks a message's frame for koala-theme.css: who wrote it, and whether it holds a card that
 * takes the chat's width (the same blocks transcript.tsx gives the full width). Question and
 * approval cards keep the original's own width and are not marked.
 */
export function koalaFrameMarks(
  message: Pick<ThreadMessage, "role" | "blocks">,
  peerReceipt: boolean,
  hasPage: boolean,
): { "data-koala-frame"?: "user" | "agent"; "data-koala-card"?: "" } {
  if (peerReceipt) return {};
  if (message.blocks.some((block) => block.kind === "ask" || block.kind === "mcp_approval"))
    return {};
  const card =
    hasPage ||
    message.blocks.some(
      (block) =>
        block.kind === "app_connect" ||
        block.kind === "page" ||
        block.kind === "computer" ||
        isKoalaEmailDraft(block),
    );
  return {
    "data-koala-frame": message.role === "user" ? "user" : "agent",
    ...(card ? { "data-koala-card": "" as const } : {}),
  };
}

/**
 * The one head of a page: 56px tall, a 44px key on each side without a circle, the title in the
 * middle. The chat's head and Memoria's take the same measures from koala-theme.css.
 */
export function KoalaHead({
  start,
  title,
  end,
}: {
  start?: ReactNode;
  title: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div data-koala-head>
      <div data-koala-head-key>{start}</div>
      <div data-koala-head-title>{title}</div>
      <div data-koala-head-key>{end}</div>
    </div>
  );
}

/**
 * An empty page says what it is for: a sign, a title and one sentence, in the middle of its zone.
 */
export function KoalaEmptyPage({
  icon,
  title,
  children,
  testId,
}: {
  icon: ReactNode;
  title: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div data-koala-empty-page data-testid={testId} role="status" className="koala-empty-page">
      <span aria-hidden="true" className="koala-empty-sign">
        {icon}
      </span>
      <p className="koala-empty-title">{title}</p>
      <p className="koala-empty-text">{children}</p>
    </div>
  );
}
