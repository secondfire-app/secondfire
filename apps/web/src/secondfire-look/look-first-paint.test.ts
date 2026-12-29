import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// It runs before any module, so the page is never painted in one look and then in the other.
const script = readFileSync(new URL("../../public/theme.js", import.meta.url), "utf8");

function painted(
  pathname: string,
  {
    here = null,
    last = null,
    desktop,
  }: { here?: string | null; last?: string | null; desktop?: object },
) {
  const root = { dataset: {} as Record<string, string>, style: {} };
  const kept = (value: string | null) => ({
    getItem: (key: string) => (key === "secondfire.look" ? value : null),
  });
  const page = {
    document: { documentElement: root, querySelector: () => null },
    navigator: { platform: "MacIntel", maxTouchPoints: 0 },
    window: { rakazoDesktop: desktop },
    location: { pathname },
    sessionStorage: kept(here),
    localStorage: kept(last),
    matchMedia: () => ({ matches: false }),
  };
  new Function(...Object.keys(page), script)(...Object.values(page));
  return root.dataset.look;
}

it("paints the chosen look from the first frame, on the app's own pages alone", () => {
  expect(["/", "/app", "/app/quotes"].map((path) => painted(path, { last: "new" }))).toEqual([
    "new",
    "new",
    "new",
  ]);
  expect(["/sign-in", "/apples"].map((path) => painted(path, { last: "new" }))).toEqual([
    undefined,
    undefined,
  ]);
});

it("follows this window before the last choice, and skips the desktop's small panel", () => {
  expect(painted("/app", { here: "current", last: "new" })).toBeUndefined();
  expect(painted("/app", { here: "new", last: "current" })).toBe("new");
  expect(painted("/app", { last: "new", desktop: { pointAsk: {} } })).toBeUndefined();
  expect(painted("/app", { last: "new", desktop: {} })).toBe("new");
});
