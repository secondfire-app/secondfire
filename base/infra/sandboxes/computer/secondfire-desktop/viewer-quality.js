// x11vnc sends changes on demand. Pace only standalone incremental RFB
// FramebufferUpdateRequest messages. Input and full refreshes stay immediate.
function paceUpdates(socket, frameRate) {
  const send = socket.send.bind(socket);
  let last = -Infinity;
  let timer;
  function request(packet) {
    last = performance.now();
    send(packet);
  }
  socket.send = (packet) => {
    const data = packet instanceof ArrayBuffer ? new Uint8Array(packet) : packet;
    if (data.byteLength !== 10 || data[0] !== 3 || data[1] !== 1) return send(packet);
    clearTimeout(timer);
    const delay = 1000 / frameRate() - (performance.now() - last);
    if (delay <= 0) return request(packet);
    // noVNC reuses its send buffer as soon as send returns.
    const copy = data.slice();
    timer = setTimeout(() => {
      if (socket.readyState === WebSocket.OPEN) request(copy);
    }, Math.ceil(delay));
  };
  socket.addEventListener("close", () => clearTimeout(timer));
}

export function tuneViewer(rfb, socket, mobile, connection, viewport = window) {
  const small = viewport.matchMedia("(max-width: 640px), (max-height: 360px)");
  const phoneControl = mobile && !rfb.viewOnly;
  // compat-shim(after v0.40.0): the web app still sends the former name, the only one that
  // computers on an older image know.
  const thumbnail = /^(?:secondfire|koala)-computer-thumbnail$/.test(viewport.name);
  const preview = () => thumbnail || (rfb.viewOnly && small.matches);
  const constrained = () => connection?.saveData || connection?.effectiveType === "2g";
  let slow = false;
  function updateQuality() {
    rfb.qualityLevel = constrained() || slow ? 2 : preview() || phoneControl ? 3 : 8;
  }
  updateQuality();
  small.addEventListener("change", updateQuality);
  if (rfb.viewOnly || mobile || thumbnail) {
    paceUpdates(socket, () => {
      if (preview()) return 8;
      if (phoneControl) return constrained() || slow ? 15 : 30;
      return Infinity;
    });
  }
  // Measure sustained transfers, excluding idle gaps between screen changes.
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
    if (bytes >= 256_000 && rate < 2000) slow = true;
    else if (rate > 3000) slow = false;
    updateQuality();
    elapsed = bytes = 0;
  });
}
