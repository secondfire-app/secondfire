import type { ThreadEvents } from "@secondfire/db";

export type WorkspaceChanges = Pick<ThreadEvents, "publishSpaceChange">;

export function pilotWorkspaceChanged(deps: { events?: WorkspaceChanges }, spaceId: string) {
  return deps.events?.publishSpaceChange?.(spaceId, "koalaWorkspace");
}
