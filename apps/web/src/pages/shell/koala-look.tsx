/**
 * Koala: small pieces of the look approved on 17/11/2026 (graphic review) that the original's
 * screens call with one line each, so those screens stay close to the original.
 */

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
