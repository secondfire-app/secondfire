// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { activateUiLocale } from "../../lib/locale/i18n";
import { ComposerError } from "./composer/composer-error";

vi.mock("../../components/billing/SubscriptionGate", () => ({
  useBilling: () => ({ status: null }),
}));

// Koala fork, 20/11/2026: the run error saved when an installation has no computer.
const NO_COMPUTER_RUN_ERROR =
  "Computers unavailable. Set SANDBOX_PROVIDER=docker with SANDBOX_SUPERVISOR_TOKEN, or use e2b, novita, daytona, or boat with its API key.";

it("says in Italian that the agent has no computer, keeping the setting in Details", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const previous = i18n.locale || "en";
  await activateUiLocale("it");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        <ComposerError
          sendError={null}
          runError={NO_COMPUTER_RUN_ERROR}
          runErrorId="no-computer-run"
          onRunErrorPresented={() => undefined}
          onOpenModels={() => undefined}
          onOpenConnections={() => undefined}
          onOpenBilling={() => undefined}
          onDismissError={() => undefined}
          textareaRef={{ current: null }}
        />,
      ),
    );
    const error = host.querySelector('[data-testid="composer-error"]');
    const details = error?.querySelector("details");
    const summary = error?.textContent?.replace(details?.textContent ?? "", "") ?? "";
    expect(summary).toContain("Questo agente non ha un computer acceso in questa installazione.");
    expect(summary).toContain("Chiedi un lavoro che non richiede un computer");
    expect(summary).not.toContain("Il fornitore del modello ha restituito un errore.");
    expect(summary).not.toContain("SANDBOX_PROVIDER");
    // No model or connection to change: the fix is the administrator's.
    expect(host.querySelector('[data-testid="composer-error-action"]')).toBeNull();
    expect(details?.querySelector("summary")?.textContent).toBe("Dettagli");
    expect(details?.querySelector("pre")?.textContent).toBe(NO_COMPUTER_RUN_ERROR);
  } finally {
    act(() => root.unmount());
    host.remove();
    await activateUiLocale(previous as "it" | "en");
  }
});
