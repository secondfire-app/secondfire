// @vitest-environment jsdom
import { StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { QueryUserProvider } from "../lib/query/query";
import { ChatDraft, HomeFiles, useHomeFiles } from "./home-files";
import { newLookShown, setNewLookShown } from "./look-shown";

it("delivers a pick once, only on the next visit to that exact account, Space and thread", () => {
  const page = document.createElement("div");
  const root = createRoot(page);
  const old = newLookShown();
  setNewLookShown(true);
  const path = "/app/quotes";
  const threadKey = "bot:quotes:private";
  const file = new File(["Example"], "quote.txt");
  const received: File[] = [];
  function Page({ at, id, space }: { at: string; id: string; space: string }) {
    const slot = useHomeFiles(at, space);
    if (!slot) return null;
    return (
      <HomeFiles value={slot}>
        {at === "/app" ? (
          <button
            type="button"
            onClick={() => {
              slot.current = { path, threadKey, files: [file] };
            }}
          >
            Pick
          </button>
        ) : id ? (
          <ChatDraft id={id} pick={(files) => received.push(...files)} />
        ) : null}
      </HomeFiles>
    );
  }
  function visit(at = path, id = threadKey, space = "office", user = "one") {
    flushSync(() =>
      root.render(
        <StrictMode>
          <QueryUserProvider value={user}>
            <Page at={at} id={id} space={space} />
          </QueryUserProvider>
        </StrictMode>,
      ),
    );
  }
  function select() {
    visit("/app");
    page.querySelector("button")?.click();
  }
  try {
    select();
    visit(path, "bot:quotes:shared");
    visit();
    select();
    visit(path, threadKey, "workshop");
    select();
    visit(path, threadKey, "office", "two");
    select();
    visit("/app/other", "");
    visit();
    expect(received).toHaveLength(0);
    select();
    visit();
    visit();
    expect(received).toHaveLength(1);
    expect(received[0]).toBe(file);
  } finally {
    root.unmount();
    setNewLookShown(old);
  }
});
