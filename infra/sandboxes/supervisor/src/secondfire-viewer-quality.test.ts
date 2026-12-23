import { afterEach, expect, it, vi } from "vitest";
import { tuneViewer } from "../../computer/secondfire-desktop/viewer-quality.js";

afterEach(() => vi.useRealTimers());

function viewer(viewOnly = false, mobile = false, saveData = false, name = "") {
  const rfb = { viewOnly, qualityLevel: 0 };
  const send = vi.fn<WebSocket["send"]>();
  const socket = Object.assign(new EventTarget(), { readyState: WebSocket.OPEN, send });
  const small = Object.assign(new EventTarget(), { matches: false });
  tuneViewer(rfb, socket, mobile, { saveData }, { name, matchMedia: () => small });
  let timeStamp = 0;
  function receive(bytes: number, interval: number) {
    const event = new MessageEvent("message", { data: { byteLength: bytes } });
    timeStamp += interval;
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    socket.dispatchEvent(event);
  }
  receive(0, 0);
  function stream(bytes: number, interval = 10, count = 100) {
    for (let i = 0; i < count; i++) receive(bytes, interval);
    return rfb.qualityLevel;
  }
  return { stream, send, socket, small, rfb };
}

it("keeps sparse updates sharp, backs off on slow transfers and recovers", () => {
  const { stream } = viewer();
  expect(stream(1000)).toBe(8);
  expect(stream(100_000, 60)).toBe(8);
  expect(stream(12_000)).toBe(2);
  expect(stream(25_000)).toBe(2);
  expect(stream(55_000)).toBe(8);
});

it("discards a partial idle sample before measuring a new scroll", () => {
  const { stream } = viewer();
  stream(1000, 10, 95);
  stream(0, 500, 1);
  expect(stream(55_000, 10, 5)).toBe(8);
});

const update = () => Uint8Array.of(3, 1, 0, 0, 0, 0, 10, 0, 6, 64);

it("streams a large read-only window at full quality and follows its size without a reconnect", () => {
  vi.useFakeTimers();
  const { socket, send, small, rfb } = viewer(true, true);
  socket.send(update());
  socket.send(update());
  expect(send).toHaveBeenCalledTimes(2);
  expect(rfb.qualityLevel).toBe(8);
  small.matches = true;
  small.dispatchEvent(new Event("change"));
  socket.send(update());
  vi.advanceTimersByTime(124);
  expect(send).toHaveBeenCalledTimes(2);
  expect(rfb.qualityLevel).toBe(3);
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenCalledTimes(3);
  small.matches = false;
  small.dispatchEvent(new Event("change"));
  socket.send(update());
  expect(send).toHaveBeenCalledTimes(4);
  expect(rfb).toMatchObject({ qualityLevel: 8, viewOnly: true });
});

it.each(["secondfire-computer-thumbnail", "koala-computer-thumbnail"])(
  "limits even a wide side panel named %s and drops pending updates on disconnect",
  (name) => {
    vi.useFakeTimers();
    const { socket, send, rfb } = viewer(true, false, false, name);
    expect(rfb.qualityLevel).toBe(3);
    socket.send(update());
    socket.send(update());
    vi.advanceTimersByTime(100);
    socket.dispatchEvent(new Event("close"));
    vi.runAllTimers();
    expect(send).toHaveBeenCalledTimes(1);
  },
);

it("paces phone requests without delaying input or retaining the reused noVNC buffer", () => {
  vi.useFakeTimers();
  const { socket, send, stream } = viewer(false, true);
  expect(stream(55_000)).toBe(3);
  socket.send(update());
  const buffer = update();
  socket.send(buffer);
  buffer.fill(0);
  const pointer = Uint8Array.of(5, 1, 0, 5, 0, 7);
  socket.send(pointer);
  expect(send).toHaveBeenLastCalledWith(pointer);
  vi.advanceTimersByTime(33);
  expect(send).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenLastCalledWith(update());
  expect(stream(12_000)).toBe(2);
  socket.send(update());
  vi.advanceTimersByTime(66);
  expect(send).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenCalledTimes(4);
  expect(stream(55_000)).toBe(3);
});

it("preserves full refreshes even on data saver", () => {
  vi.useFakeTimers();
  const { stream, socket, send } = viewer(false, true, true);
  expect(stream(55_000)).toBe(2);
  socket.send(update());
  const refresh = update();
  refresh[1] = 0;
  socket.send(refresh);
  expect(send).toHaveBeenLastCalledWith(refresh);
});
