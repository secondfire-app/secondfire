/**
 * Koala: small pieces of the look approved on 17/11/2026 (graphic review) that the original's
 * screens call with one line each, so those screens stay close to the original.
 */

import { LogoAvatar } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { useMedia } from "../../lib/pages";

/** The product's name: a proper name, the same in every language. */
export const KOALA_PRODUCT_NAME = "Koala Manager";

/**
 * The product's mark at the top of the menu: the logo's koala and, on a phone, the name beside it.
 * On a wide screen only the koala (koala-theme.css), which then carries the name for a reader.
 */
export function KoalaProductMark() {
  const wide = useMedia("(min-width: 768px)");
  return (
    <span data-koala-product className="flex min-w-0 items-center gap-2">
      <LogoAvatar
        size={wide ? 28 : 26}
        motion={false}
        label={KOALA_PRODUCT_NAME}
        className="koala-mark"
      />
      <span aria-hidden="true" className="truncate text-body-lg font-semibold md:hidden">
        {KOALA_PRODUCT_NAME}
      </span>
    </span>
  );
}

/** The name the original gives every person's first space; saved in the database, never renamed. */
export const KOALA_ORIGINAL_SPACE_NAME = "Personal";

/**
 * The menu's heading for the list of agents. A space still called by the original's default name
 * is shown as «Agenti»; a space the person named keeps its name. Display only: nothing is saved.
 */
export function koalaAgentsHeading<
  G extends { title?: string | null; spaceName: string; spaceId: string },
>(group: G, spaces: readonly { id: string; isDefault?: boolean }[], agents: string): G {
  if (group.spaceName !== KOALA_ORIGINAL_SPACE_NAME) return group;
  // The person's first space is the default one; a space listed as not default was named by hand.
  if (spaces.find((space) => space.id === group.spaceId)?.isDefault === false) return group;
  return {
    ...group,
    spaceName: agents,
    title: group.title === KOALA_ORIGINAL_SPACE_NAME ? agents : group.title,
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
