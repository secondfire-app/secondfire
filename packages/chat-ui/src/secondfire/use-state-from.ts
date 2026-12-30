import type { SetStateAction } from "react";
import { useCallback, useState } from "react";

/**
 * State that starts from `content` and starts again when the content changes, in the same render.
 * A card replaced while open never pairs its new text with the value kept from the old one; an
 * equal copy keeps what the person typed.
 */
export function useStateFrom<T>(content: unknown, initial: () => T) {
  const key = JSON.stringify(content) ?? "";
  const [state, setState] = useState(() => ({ key, value: initial() }));
  let current = state;
  if (state.key !== key) {
    current = { key, value: initial() };
    setState(current);
  }
  const set = useCallback(
    (next: SetStateAction<T>) =>
      setState((now) => ({
        key: now.key,
        value: typeof next === "function" ? (next as (value: T) => T)(now.value) : next,
      })),
    [],
  );
  return [current.value, set] as const;
}
