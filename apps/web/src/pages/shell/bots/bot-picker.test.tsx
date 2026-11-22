// @vitest-environment jsdom

import type { Bot } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BotCreatePicker } from "./bot-picker";

vi.mock("@lingui/react/macro", () => {
  const translate = (text: ReactNode) => (text === "New bot" ? "Nouveau bot" : text);
  return {
    useLingui: () => ({ t: (parts: TemplateStringsArray) => translate(parts[0]) }),
    Trans: ({ children }: { children: ReactNode }) => translate(children),
  };
});

vi.mock("../../../components/koala-access-create", () => ({
  KoalaAccessCreationCommand: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@rakazo/ui-web", () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    BotAvatar: () => null,
    Command: Container,
    CommandEmpty: Container,
    CommandGroup: Container,
    CommandList: Container,
    CommandSeparator: () => null,
    CommandItem: ({
      children,
      onSelect,
      "data-testid": testId,
    }: {
      children: ReactNode;
      onSelect: () => void;
      "data-testid": string;
    }) => (
      <div
        role="option"
        aria-selected={false}
        tabIndex={0}
        data-testid={testId}
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSelect();
        }}
      >
        {children}
      </div>
    ),
  };
});

vi.mock("../../../components/IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));

it("keeps the French creation label and agent import in the simplified Koala menu", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const bots = [{ id: "research", name: "Research helper", color: "blue" }] as Bot[];
  const onCreateBot = vi.fn();
  const onImportAgent = vi.fn();
  const onOpenBot = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () =>
      root.render(
        <BotCreatePicker
          bots={bots}
          onCreateBot={onCreateBot}
          onImportAgent={onImportAgent}
          onOpenBot={onOpenBot}
          onCreateGroup={vi.fn()}
          onCreateSpace={vi.fn()}
        />,
      ),
    );

    const row = (testId: string) =>
      container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    // Koala intentionally offers actions here; existing agents remain on the page.
    expect(container.querySelector("input")).toBeNull();
    expect(row("picker-bot-research")).toBeNull();
    expect(row("create-new-bot")?.textContent).toBe("Nouveau bot");
    await act(async () => row("create-new-bot")!.click());
    expect(onCreateBot).toHaveBeenCalledOnce();
    await act(async () => row("create-import-agent")!.click());
    expect(onImportAgent).toHaveBeenCalledOnce();
    expect(row("create-new-group")).not.toBeNull();
    expect(row("create-new-space")).not.toBeNull();
    expect(onOpenBot).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
