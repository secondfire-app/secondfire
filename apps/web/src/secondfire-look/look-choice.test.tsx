// @vitest-environment jsdom
import { RENDERER_MARK } from "@secondfire/secondfire-brand/bot-colors";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Choice = typeof import("./look-choice");

function Page({ choice, userId, path }: { choice: Choice; userId: string; path: string }) {
  const session = { data: { user: { id: userId } }, isPending: false, error: null };
  return choice.useNewLookOnPage(session, path) ? "new" : "current";
}

/** Loads a page as a browser does: storage stays, memory does not. */
async function load({ userId = "mary", path = "/app" } = {}) {
  vi.resetModules();
  const choice = await import("./look-choice");
  const container = document.createElement("div");
  const root = createRoot(container);
  flushSync(() => root.render(<Page choice={choice} userId={userId} path={path} />));
  return {
    look: () => container.textContent,
    choose: (on: boolean) => flushSync(() => choice.setNewLook(userId, on)),
  };
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.documentElement.dataset[RENDERER_MARK] = "true";
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.look;
  delete document.documentElement.dataset[RENDERER_MARK];
});

describe("the choice of the look", () => {
  it("starts from today's look, and changes the page at once in both directions", async () => {
    const page = await load();
    expect(page.look()).toBe("current");
    page.choose(true);
    expect([page.look(), document.documentElement.dataset.look]).toEqual(["new", "new"]);
    page.choose(false);
    expect([page.look(), document.documentElement.dataset.look]).toEqual(["current", undefined]);
  });

  it("belongs to the account that made it", async () => {
    (await load({ userId: "mary" })).choose(true);
    expect((await load({ userId: "luke" })).look()).toBe("current");
    expect((await load({ userId: "mary" })).look()).toBe("new");
  });

  it("stays in its window, and a new window starts from the last one made", async () => {
    (await load()).choose(true);
    const first = Object.entries(sessionStorage);
    sessionStorage.clear();
    const second = await load();
    expect(second.look()).toBe("new");
    second.choose(false);
    sessionStorage.clear();
    for (const [key, value] of first) sessionStorage.setItem(key, value);
    expect((await load()).look()).toBe("new");
  });

  it.each(["/sign-in", "/invite/abc", "/admin/users", "/onboarding", "/pages/shared"])(
    "leaves %s as it is",
    async (path) => {
      (await load()).choose(true);
      expect((await load({ path })).look()).toBe("current");
      expect(document.documentElement.dataset.look).toBeUndefined();
    },
  );

  it("is not there in the desktop's small panel, nor in another product", async () => {
    (await load()).choose(true);
    vi.stubGlobal("rakazoDesktop", { pointAsk: {} });
    expect((await load()).look()).toBe("current");
    vi.stubGlobal("rakazoDesktop", undefined);
    expect((await load()).look()).toBe("new");
    delete document.documentElement.dataset[RENDERER_MARK];
    expect((await load()).look()).toBe("current");
  });
});
