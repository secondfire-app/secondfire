// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { activateUiLocale } from "../../lib/locale/i18n";
import { ComposerError } from "./composer/composer-error";

vi.mock("../../components/billing/SubscriptionGate", () => ({
  useBilling: () => ({ status: null }),
}));

it("shows the retired connection message in Italian and opens model connections", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const previous = i18n.locale || "en";
  await activateUiLocale("it");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const openConnections = vi.fn();
  try {
    act(() =>
      root.render(
        <ComposerError
          sendError={null}
          runError={UNAVAILABLE_SUBSCRIPTION_MESSAGE}
          runErrorId="retired-run"
          onRunErrorPresented={() => undefined}
          onOpenModels={() => undefined}
          onOpenConnections={openConnections}
          onOpenBilling={() => undefined}
          onDismissError={() => undefined}
          textareaRef={{ current: null }}
        />,
      ),
    );
    expect(host.textContent).toContain(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
    const action = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent === "Collega un modello",
    );
    expect(action).toBeDefined();
    act(() => action!.click());
    expect(openConnections).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    host.remove();
    await activateUiLocale(previous as "it" | "en");
  }
});
