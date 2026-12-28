// @vitest-environment jsdom
import { GUEST_PAGE_LISTS_REFUSAL } from "@secondfire/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useCollection } from "./collection.js";
import { Page } from "./layout.js";
import { RecordTable } from "./records.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
});

/** A page in `lang` whose list the host refuses as it refuses a guest. */
async function refusedFor(lang: string, id: string) {
  const host = document.body.appendChild(document.createElement("div"));
  document.documentElement.setAttribute("data-lists", "");
  const globals = globalThis as { __rakazoPageSources?: Record<string, unknown> };
  globals.__rakazoPageSources = { ...globals.__rakazoPageSources, [id]: { collection: true } };
  const asked: { type: string; id: string }[] = [];
  vi.spyOn(window, "postMessage").mockImplementation((message: unknown) => {
    const request = message as { type: string; id: string };
    if (request.type === "rakazo-page:list") asked.push(request);
  });
  function Table() {
    return <RecordTable list={useCollection(id)} />;
  }
  const root = createRoot(host);
  act(() =>
    root.render(
      <Page title="Deals" lang={lang}>
        <Table />
      </Page>,
    ),
  );
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
    document.documentElement.removeAttribute("data-lists");
  };
  const data = {
    type: "rakazo-page:list-answer",
    id: asked.at(-1)?.id,
    ok: false,
    error: GUEST_PAGE_LISTS_REFUSAL,
  };
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, source: window }));
  });
  return host;
}

it("tells a guest in Italian or English that the page's lists are not for guests", async () => {
  const italian = await refusedFor("it", "guest-it");
  expect(italian.querySelector(".rk-note")?.textContent).toBe(
    "Gli ospiti non vedono gli elenchi in questa pagina.",
  );
  expect(italian.querySelector(".rk-note button")).toBeNull();
  cleanup?.();
  const english = await refusedFor("en", "guest-en");
  expect(english.querySelector(".rk-note")?.textContent).toBe(
    "Guests can't see lists on this page.",
  );
});
