// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

/** Koala fork, koala dell'azienda (21/11/2026): the color page in the space's settings. */
const rpc = vi.hoisted(() => ({ koalaSpaceLook: { set: vi.fn(async () => ({})) } }));
const data = vi.hoisted(() => ({ look: { looks: [], color: "#1CC3B0", canEdit: true } }));

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  KoalaCompanyFace: ({ color, size }: { color?: string; size: number }) => (
    <span data-face={`${size}:${color}`} />
  ),
  koalaCompanyFur: (color: string) => (color === "#FFFFFF" ? "#8E8E93" : color),
  toast: { error: vi.fn() },
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => rpc }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaSpaceLook: {
      key: () => ["look"],
      list: { queryOptions: () => ({ queryKey: ["look"], queryFn: async () => data.look }) },
    },
  }),
}));

const { KoalaCompanyLookSettings } = await import("./koala-company-look");

async function render() {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <KoalaCompanyLookSettings name="Studio Rossi" />
      </QueryClientProvider>,
    ),
  );
  for (let tick = 0; tick < 3; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return root;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("shows the koala, the pill and eleven colors to the owner and the administrators", async () => {
  data.look = { looks: [], color: "#1CC3B0", canEdit: true };
  const root = await render();
  const page = document.querySelector("[data-koala-company-look]")!;
  expect(
    [...page.querySelectorAll("[data-face]")].map((face) => face.getAttribute("data-face")),
  ).toEqual(["112:#1CC3B0", "28:#1CC3B0"]);
  expect(page.textContent).toContain("Studio Rossi");
  const swatches = [...page.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  expect(swatches.map((swatch) => swatch.getAttribute("aria-label"))).toEqual([
    "Turquoise",
    "Blue",
    "Violet",
    "Pink",
    "Red",
    "Orange",
    "Gold",
    "Green",
    "Brown",
    "Grey",
    "No color",
  ]);
  expect(swatches[0]?.getAttribute("aria-checked")).toBe("true");
  expect(page.textContent).toContain("Turquoise. ");
  await act(async () => swatches[1]!.click());
  expect(rpc.koalaSpaceLook.set).toHaveBeenCalledWith({ color: "#2A92FE" });
  await act(async () => root.unmount());
});

it("is not there for anyone else", async () => {
  data.look = { looks: [], color: "#1CC3B0", canEdit: false };
  const root = await render();
  expect(document.querySelector("[data-koala-company-look]")).toBeNull();
  await act(async () => root.unmount());
});
