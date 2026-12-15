import { useEffect, useState } from "react";
import { useTimeout } from "./hooks.js";

// A thumbnail opens the viewer. Only the separate control action can request the lease.
export function useComputerPreviewHint(preview: boolean) {
  const [pulse, setPulse] = useState(0);
  useEffect(() => setPulse(preview ? 1 : 0), [preview]);
  useTimeout(() => setPulse(0), pulse ? 2200 : null, pulse);
  return {
    highlighted: preview && pulse > 0,
    show: () => setPulse((value) => value + 1),
  };
}
