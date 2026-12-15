export function tuneViewer(
  rfb: { viewOnly: boolean; qualityLevel: number },
  socket: Pick<WebSocket, "addEventListener">,
  mobile: boolean,
  connection?: { saveData?: boolean; effectiveType?: string },
): void;
