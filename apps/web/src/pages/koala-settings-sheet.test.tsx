// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { Dialog, DialogContent } from "@rakazo/ui-web";
import { Cpu, Gauge, Settings, Sparkles } from "lucide-react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaSettingsList } from "./koala-settings-sheet";

vi.mock("../components/billing/PlanUsage", () => ({ useUsageHint: () => "12% used" }));
vi.mock("../lib/spaces/organizations", () => ({
  useOrganizations: () => ({
    organizations: [{ id: "o1", name: "Officine Rossi" }],
    activeOrganizationId: "o1",
  }),
}));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const items = [
  { id: "general", label: "General", icon: Settings },
  { id: "models", label: "Models", icon: Cpu },
  { id: "usage", label: "Usage", icon: Gauge },
  { id: "organization", label: "Organization", icon: Settings },
  // A section the original may add one night: it must not be lost.
  { id: "brand-new", label: "Brand new", icon: Sparkles },
];

describe("the settings as one list on a phone", () => {
  it("lists the product's own sections in groups, the person first, and opens each", async () => {
    const open = vi.fn();
    await act(async () =>
      root.render(
        <Dialog open>
          <DialogContent showCloseButton={false}>
            <KoalaSettingsList
              items={items}
              name="Marta Bianchi"
              email="marta@example.test"
              disabled={false}
              closeLabel="Close user settings"
              onOpen={open}
            />
          </DialogContent>
        </Dialog>,
      ),
    );
    const rows = [...document.querySelectorAll<HTMLElement>("[data-koala-card-row]")];
    expect(rows.map((row) => row.getAttribute("data-koala-card-row"))).toEqual([
      "general",
      "usage",
      "models",
      "organization",
      "brand-new",
    ]);
    // «General» is the person's own row; usage and the company show their values.
    expect(rows[0]?.textContent).toBe("MMarta Bianchimarta@example.test");
    expect(rows[0]?.getAttribute("aria-label")).toBe("General: Marta Bianchi");
    expect(rows[1]?.querySelector("[data-koala-card-row-value]")?.textContent).toBe("12% used");
    expect(rows[3]?.querySelector("[data-koala-card-row-value]")?.textContent).toBe(
      "Officine Rossi",
    );
    expect(
      [...document.querySelectorAll("[data-koala-settings-group] h3")].map((h) => h.textContent),
    ).toEqual(["Agents", "Company"]);
    await act(async () => rows[2]!.click());
    expect(open).toHaveBeenCalledWith("models");
    expect(document.querySelector('[aria-label="Close user settings"]')).not.toBeNull();
  });
});
