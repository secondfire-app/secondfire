import { useState } from "react";

/**
 * Keeps the entries a menu opened with until it closes. An entry whose answer arrives later would
 * push the others away from the pointer, which closes an open submenu or makes a click miss.
 */
export function useSteadyEntries<T extends object>(latest: T) {
  const [opened, setOpened] = useState<T | null>(null);
  return {
    ...(opened ?? latest),
    onOpenChange: (open: boolean) => setOpened(open ? latest : null),
  };
}
