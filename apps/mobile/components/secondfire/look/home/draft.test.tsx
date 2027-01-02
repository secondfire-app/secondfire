// @vitest-environment jsdom
import { useIsFocused } from "expo-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { files } from "../../../../lib/composer/composer-disk.test-support";
import {
  composerDraftScope,
  readComposerDraft,
  writeComposerDraft,
} from "../../../../lib/composer/composer-draft";
import { useHomeDraft } from "./draft";

vi.mock("../../../../lib/api/api", () => ({ currentApiBase: () => "https://app.example.test" }));
const app = vi.hoisted(() => ({ active: true }));
vi.mock("../../../../lib/platform/app-foreground", () => ({ useAppForeground: () => app.active }));

it("restores text and mentions from chat before an edit on the still-mounted first day", () => {
  const bot = { id: "guide", threadId: "private" };
  const scope = composerDraftScope("reader", bot.id, undefined, bot.threadId)!;
  const root = createRoot(document.createElement("div"));
  let field: ReturnType<typeof useHomeDraft>;
  function Home() {
    field = useHomeDraft("reader", bot, "Example");
    return null;
  }
  function draw(focused: boolean) {
    vi.mocked(useIsFocused).mockReturnValue(focused);
    act(() => root.render(<Home />));
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    draw(true);
    expect(field!.text).toBe("Example");
    act(() => field.change("A"));
    expect(readComposerDraft(scope).text).toBe("A");
    draw(false);
    const mention = { kind: "bot" as const, id: "orders", name: "Orders" };
    const bindings = [{ start: 2, end: 9, mention }];
    writeComposerDraft(scope, "B @Orders", bindings);
    draw(true);
    expect(field!.text).toBe("B @Orders");
    act(() => field.change(`${field.text}!`));
    expect(readComposerDraft(scope)).toEqual({ text: "B @Orders!", bindings });
    app.active = false;
    draw(true);
    writeComposerDraft(scope, "", []);
    app.active = true;
    draw(true);
    expect(field!.text).toBe("");
  } finally {
    act(() => root.unmount());
    files.clear();
    vi.unstubAllGlobals();
  }
});
