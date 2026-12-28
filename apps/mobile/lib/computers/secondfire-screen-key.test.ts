import { afterEach, describe, expect, it, vi } from "vitest";
import { createScreenWindow, keepScreenKey } from "./secondfire-screen-key";

const server = vi.hoisted(() => ({ at: "" }));
vi.mock("../api/api", () => ({ currentApiBase: () => server.at }));

const ours = "https://secondfire.example";
const path = "/novnc/session/view/1.sealed/embed.html";
let count = 0;
/** What the window opens once the server at `at` answered with this link and a key. */
const opens = (at: string, origin: string, os = "ios") => {
  server.at = at;
  count += 1;
  const url = `${origin}${path}?one=${count}`;
  keepScreenKey({ url, key: "the-key" });
  const window = createScreenWindow(os);
  return { url, window, source: window.source("one", url) };
};
const shown = { "x-secondfire-screen-key": "the-key" };
afterEach(() => {
  server.at = "";
});

describe("the key of a screen", () => {
  it("is shown at the address this app has for its server", () => {
    const { url, source } = opens(`${ours}/api`, ours);
    expect(source).toEqual({ uri: url, headers: shown });
  });

  it.each([
    ["another site", ours, "https://elsewhere.example"],
    ["another name of the same site", ours, "https://screen.secondfire.example"],
    ["another port", ours, `${ours}:8443`],
    ["the address of another server", "https://elsewhere.example", ours],
    ["a line that is not encrypted", "http://192.168.1.10:5173", "http://192.168.1.10:5173"],
  ])("is not shown to %s", (_name, at, origin) => {
    const { url, source } = opens(at, origin);
    expect(source).toEqual({ uri: url });
  });

  it("is not shown on Android", () => {
    const { url, source } = opens(ours, ours, "android");
    expect(source).toEqual({ uri: url });
  });

  it("stays with its window, and goes nowhere else from there, for as long as the window is there", () => {
    const { url, window, source } = opens(ours, ours);
    const stays = () => {
      expect(window.source("one", url)).toEqual(source);
      expect(window.mayOpen(url)).toBe(true);
      for (const to of ["https://elsewhere.example/", `${ours}/`, `${url}&more`, "about:blank"])
        expect(window.mayOpen(to)).toBe(false);
    };
    stays();
    window.again("one", url);
    for (let newer = 0; newer < 9; newer += 1) opens(ours, ours);
    stays();
    // Loaded again by itself, it may show no key.
    expect(window.again("one", url)).toBe(true);
    // A window without a key is as it was.
    const plain = createScreenWindow("ios");
    expect(plain.source("one", `${ours}${path}`)).toEqual({ uri: `${ours}${path}` });
    expect(plain.mayOpen("https://elsewhere.example/")).toBe(true);
  });
});
