export function tuneViewer(
  rfb: { viewOnly: boolean; qualityLevel: number },
  socket: Pick<WebSocket, "addEventListener" | "send" | "readyState">,
  mobile: boolean,
  connection?: { saveData?: boolean; effectiveType?: string },
  viewport?: {
    name: string;
    matchMedia: (query: string) => Pick<MediaQueryList, "matches" | "addEventListener">;
  },
): void;
