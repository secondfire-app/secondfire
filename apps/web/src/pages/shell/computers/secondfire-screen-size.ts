import { useState } from "react";

// The same provider may still have computers on the previous image. Teach against the
// framebuffer of this connection, never the CSS size or a size left by the last computer.
export function useScreenSize(load: object) {
  const [last, setLast] = useState<{
    load: object;
    size: { screenWidth: number; screenHeight: number };
  }>();
  function report(data: unknown) {
    if (!data || typeof data !== "object") return;
    const { secondfireScreenSize, koalaScreenSize } = data as Record<string, unknown>;
    // compat-shim(after v0.40.0): computers on an older image send only the former key.
    const size = secondfireScreenSize ?? koalaScreenSize;
    if (!Array.isArray(size) || size.length !== 2) return;
    const [screenWidth, screenHeight] = size;
    if (![screenWidth, screenHeight].every((n) => Number.isInteger(n) && n > 0 && n <= 65535))
      return;
    setLast({ load, size: { screenWidth, screenHeight } });
  }
  return { size: last?.load === load ? last.size : undefined, report };
}
