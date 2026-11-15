// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: unknown }) => children,
  Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
    (value === 1 ? one : other).replace("#", String(value)),
}));

import { SpaceMemoryServerRow } from "./SpaceMemoryServerRow";

it("shows the shared memory status and count with no edit or delete actions", () => {
  const html = renderToStaticMarkup(
    <SpaceMemoryServerRow
      health={{ status: "ok", toolCount: 2, message: null, checkedAt: null }}
    />,
  );
  expect(html).toContain("Space memory");
  expect(html).toContain("Available");
  expect(html).toContain("2 tools");
  expect(html).not.toMatch(/<button|<input|<a\b/);
});
it("does not display a raw server error or endpoint", () => {
  const html = renderToStaticMarkup(
    <SpaceMemoryServerRow
      health={{
        status: "error",
        toolCount: null,
        message: "http://127.0.0.1:18763/mcp refused",
        checkedAt: null,
      }}
    />,
  );
  expect(html).toContain("Unavailable");
  expect(html).not.toContain("18763");
  expect(html).not.toContain("refused");
});
