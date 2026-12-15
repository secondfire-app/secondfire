// Measure sustained transfers, excluding idle gaps between screen changes.
// A slow stream needs smaller JPEG tiles. Use separate thresholds to avoid
// switching back and forth when throughput fluctuates.
export function tuneViewer(rfb, socket, mobile, connection) {
  const limited = rfb.viewOnly || mobile;
  const quality = limited ? 3 : 8;
  const constrained = () => connection?.saveData || connection?.effectiveType === "2g";
  rfb.qualityLevel = constrained() ? 2 : quality;
  let previous;
  let elapsed = 0;
  let bytes = 0;
  socket.addEventListener("message", (event) => {
    const gap = event.timeStamp - previous;
    previous = event.timeStamp;
    // Discard the partial sample after a pause instead of mixing idle desktop
    // updates with the first frames of a new scroll.
    if (gap > 250) elapsed = bytes = 0;
    if (!(gap >= 0 && gap < 30)) return;
    elapsed += gap;
    bytes += event.data.byteLength;
    if (elapsed < 1000) return;
    const rate = bytes / elapsed;
    // Sparse cursor and text updates say little about the available bandwidth.
    if (constrained() || (bytes >= 256_000 && rate < 2000)) rfb.qualityLevel = 2;
    else if (rate > 3000) rfb.qualityLevel = quality;
    elapsed = bytes = 0;
  });
}
