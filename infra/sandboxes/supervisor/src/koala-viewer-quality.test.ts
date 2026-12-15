import { expect, it } from "vitest";
import { tuneViewer } from "../../computer/koala-desktop/viewer-quality.js";

function viewer(viewOnly = false, mobile = false, saveData = false) {
  const rfb = { viewOnly, qualityLevel: 0 };
  const socket = new EventTarget();
  tuneViewer(rfb, socket, mobile, { saveData });
  let timeStamp = 0;
  function receive(bytes: number, interval: number) {
    const event = new MessageEvent("message", { data: { byteLength: bytes } });
    timeStamp += interval;
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    socket.dispatchEvent(event);
  }
  receive(0, 0);
  return (bytes: number, interval = 10, count = 100) => {
    for (let i = 0; i < count; i++) receive(bytes, interval);
    return rfb.qualityLevel;
  };
}

it("keeps sparse updates sharp, backs off on slow transfers and recovers", () => {
  const stream = viewer();
  expect(stream(1000)).toBe(8);
  expect(stream(100_000, 60)).toBe(8);
  expect(stream(12_000)).toBe(2);
  expect(stream(25_000)).toBe(2);
  expect(stream(55_000)).toBe(8);
});

it("discards a partial idle sample before measuring a new scroll", () => {
  const stream = viewer();
  stream(1000, 10, 95);
  stream(0, 500, 1);
  expect(stream(55_000, 10, 5)).toBe(8);
});

it("respects preview, mobile and data saver limits even on fast connections", () => {
  expect(viewer(true)(55_000)).toBe(3);
  expect(viewer(false, true)(55_000)).toBe(3);
  expect(viewer(false, false, true)(55_000)).toBe(2);
});
