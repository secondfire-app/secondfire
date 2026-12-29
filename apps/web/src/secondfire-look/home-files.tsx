import { createContext, useContext, useEffect, useLayoutEffect, useMemo } from "react";
import { DraftReview } from "../lib/composer/secondfire-draft-review";
import { useQueryUserId } from "../lib/query/query";
import { newLookShown } from "./look-shown";

type Pick = { path: string; threadKey: string; files: File[] };
type Slot = { current: Pick | null };

export const HomeFiles = createContext<Slot | null>(null);

/** Files stay in this window and only survive the trip from Home to the named chat. */
export function useHomeFiles(path: string, spaceId: string | null) {
  const userId = useQueryUserId();
  const slot = useMemo<Slot | null>(
    () => (userId && spaceId ? { current: null } : null),
    [userId, spaceId],
  );
  useLayoutEffect(() => {
    if (slot && (slot.current?.path !== path || !newLookShown())) slot.current = null;
  }, [path, slot]);
  return slot;
}

/** Let the usual chat picker check the files, prepare previews and mark the draft as edited. */
export function ChatDraft({ id, pick }: { id: string; pick: ((files: File[]) => void) | null }) {
  const slot = useContext(HomeFiles);
  useEffect(() => {
    const selection = slot?.current;
    if (!slot || !selection || !pick) return;
    slot.current = null;
    if (selection.threadKey === id && newLookShown()) pick(selection.files);
  }, [id, slot, pick]);
  return <DraftReview threadKey={id} />;
}
