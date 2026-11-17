// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaCardBack, KoalaCardName } from "./koala-card";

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

describe("the agent's card", () => {
  it("goes back from an inner view to the card's home", async () => {
    const back = vi.fn();
    await act(async () => root.render(<KoalaCardBack onBack={back} />));
    const key = host.querySelector<HTMLButtonElement>("[data-koala-card-back]")!;
    expect(key.getAttribute("aria-label")).toBe("Back");
    await act(async () => key.click());
    expect(back).toHaveBeenCalledOnce();
  });
  it("shows the name, the role when there is one, and «Edit»", async () => {
    const edit = vi.fn();
    await act(async () =>
      root.render(
        <KoalaCardName name={<b>Legale</b>} role="  Contratti e scadenze " onEdit={edit} />,
      ),
    );
    expect(host.querySelector("[data-koala-card-role]")?.textContent).toBe("Contratti e scadenze");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-koala-card-pill]")!.click());
    expect(edit).toHaveBeenCalledOnce();
    await act(async () =>
      root.render(<KoalaCardName name={<b>Legale</b>} role="" onEdit={edit} />),
    );
    expect(host.querySelector("[data-koala-card-role]")).toBeNull();
  });
});
