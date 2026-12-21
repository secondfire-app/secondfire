// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetI18nForTests } from "../../lib/i18n/i18n";
import type { ActionProminence } from "../../lib/native/native-controls";
import { actionFills } from "../../lib/native/native-controls";
import { KoalaMobileUpdateControl } from "./mobile-update-control";

const { checkForManualUpdate, restartForManualUpdate, showManualUpdateControl, renderedButtons } =
  vi.hoisted(() => ({
    checkForManualUpdate: vi.fn(),
    restartForManualUpdate: vi.fn(),
    showManualUpdateControl: vi.fn(() => true),
    renderedButtons: [] as Array<{
      label?: string;
      prominence?: ActionProminence;
      fill?: boolean;
      size?: string;
      disabled?: boolean;
      onPress: () => void;
    }>,
  }));

vi.mock("../../lib/api/koala-mobile-update", () => ({
  checkForManualUpdate,
  restartForManualUpdate,
  showManualUpdateControl,
}));

vi.mock("../../lib/native/native", () => ({
  native: { secondaryLabel: "#888" },
  useMobileTokens: () => ({ destructive: "#d00" }),
  useThemedStyles: <T,>(create: () => T) => create(),
}));

vi.mock("react-native", () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("../native/native-action-button", () => ({
  NativeActionButton: (props: {
    label?: string;
    prominence?: ActionProminence;
    fill?: boolean;
    size?: string;
    disabled?: boolean;
    onPress: () => void;
  }) => {
    renderedButtons.push(props);
    return (
      <button type="button" disabled={props.disabled} onClick={props.onPress}>
        {props.label}
      </button>
    );
  },
}));

describe("KoalaMobileUpdateControl", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    resetI18nForTests();
    renderedButtons.length = 0;
    checkForManualUpdate.mockReset();
    restartForManualUpdate.mockReset();
    showManualUpdateControl.mockReturnValue(true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("keeps intrinsic width (fill=false) when switching to primary Restart to update button", async () => {
    checkForManualUpdate.mockResolvedValue({ status: "ready" });
    restartForManualUpdate.mockResolvedValue(true);

    act(() => root.render(<KoalaMobileUpdateControl />));
    const initial = renderedButtons.at(-1);
    expect(initial?.label).toBe("Update");
    expect(initial?.prominence).toBe("secondary");
    expect(actionFills(initial?.prominence ?? "secondary", initial?.fill)).toBe(false);

    await act(async () => {
      host.querySelector("button")?.click();
    });

    const ready = renderedButtons.at(-1);
    expect(ready?.label).toBe("Restart to update");
    expect(ready?.prominence).toBe("primary");
    expect(ready?.fill).toBe(false);
    expect(actionFills(ready?.prominence ?? "primary", ready?.fill)).toBe(false);

    await act(async () => {
      host.querySelector("button")?.click();
    });
    expect(restartForManualUpdate).toHaveBeenCalledTimes(1);
  });
});
