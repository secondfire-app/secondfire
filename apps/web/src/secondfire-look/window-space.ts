/**
 * Local storage gives a new window its starting Space. Once the window opens, only a choice in
 * that window can move it. Null means the server is still resolving the default Space.
 */
export let windowSpace: string | null | undefined;

export function bindWindowSpace(spaceId: string | null | undefined) {
  windowSpace = spaceId;
}
