// @vitest-environment jsdom

import type { Bot } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));
vi.mock("../../components/koala-access-create", () => ({
  KoalaAccessCreationCommand: ({ children }: { children: ReactNode }) => children,
}));

import { BotCreatePicker } from "./bots/bot-picker";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// Comparison, ritocco 10: the «+» menu offers three ways to start something; the agents are
// on the page already, so neither a search nor their list.
it("offers agent creation and import, a group chat and a private space without an agent search", async () => {
  const created = { bot: vi.fn(), imported: vi.fn(), group: vi.fn(), space: vi.fn() };
  await act(async () =>
    root.render(
      <BotCreatePicker
        bots={[{ id: "b1", name: "Legale" } as unknown as Bot]}
        onImportAgent={created.imported}
        onCreateBot={created.bot}
        onOpenBot={vi.fn()}
        onCreateGroup={created.group}
        onCreateSpace={created.space}
      />,
    ),
  );
  expect(container.querySelector("input")).toBeNull();
  expect(container.querySelector('[data-testid^="picker-bot-"]')).toBeNull();
  const rows = [...container.querySelectorAll<HTMLButtonElement>("button[data-koala-create-row]")];
  expect(rows.map((row) => row.textContent)).toEqual([
    "New bot",
    "Import an agent",
    "New group chat",
    "New private space",
  ]);
  for (const row of rows) await act(async () => row.click());
  expect(created.bot).toHaveBeenCalledOnce();
  expect(created.imported).toHaveBeenCalledOnce();
  expect(created.group).toHaveBeenCalledOnce();
  expect(created.space).toHaveBeenCalledOnce();
});
