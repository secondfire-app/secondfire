// @vitest-environment jsdom

import type { BotAvatarSet } from "@rakazo/contracts";
import { koalaNameGender } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot as createReactRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateBotDialogInput } from "./create-bot-dialog";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { CreateBotDialog } from "./create-bot-dialog";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(
  onCreate: (input: CreateBotDialogInput) => Promise<void>,
  avatarSet: BotAvatarSet = "organic",
) {
  await act(async () => {
    root.render(
      <CreateBotDialog avatarSet={avatarSet} onCancel={() => undefined} onCreate={onCreate} />,
    );
  });
}

function button(name: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.getAttribute("aria-label") === name || element.textContent === name,
  );
  if (!found) throw new Error(`No button ${name}`);
  return found;
}

async function typeName(value: string) {
  const input = document.querySelector<HTMLInputElement>('input[placeholder="Bot name"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

describe("CreateBotDialog", () => {
  it("creates only once the name is not blank", async () => {
    const onCreate = vi.fn(async () => undefined);
    await render(onCreate);
    expect(button("Create").disabled).toBe(true);
    await typeName("   ");
    expect(button("Create").disabled).toBe(true);
    await typeName("  Scout  ");
    expect(button("Create").disabled).toBe(false);
  });

  it("draws the account's set without offering another, and leaves the set to the server", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate);
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(document.querySelector(".koala-segno")).not.toBeNull();
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ name: "Scout" });
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("avatarSet");
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("avatarFamily");
    expect(onCreate.mock.lastCall?.[0].id).toMatch(/^c[a-z0-9]{24}$/);
  });

  it("sends the Rakazo preview id without an organic family", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate, "rakazo");
    await typeName("Scout");
    await click(button("Create"));
    const input = onCreate.mock.lastCall![0];
    const preview = document.querySelector(".rakazo-logo-avatar")!;
    expect(input).toMatchObject({ name: "Scout" });
    expect(input).not.toHaveProperty("avatarFamily");
    expect(input.id).toMatch(/^c[a-z0-9]{24}$/);
    expect(input.color?.toUpperCase()).toBe(preview.getAttribute("data-color")?.toUpperCase());
  });

  it("preserves an explicitly chosen Rakazo colour through a failed create and retry", async () => {
    const onCreate = vi
      .fn(async (_input: CreateBotDialogInput) => undefined)
      .mockRejectedValueOnce(new Error("Try again"));
    await render(onCreate, "rakazo");
    await click(button("Color: Green"));
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ color: "#00C972" });
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ color: "#00C972" });
  });

  it("proposes a look, lets the person change it, and creates the koala it shows", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate);
    await click(button("Color: Orange"));
    expect(document.querySelector('[aria-label="Shape 2"]')).toBeNull();
    await click(button("Ears: Fringed"));
    await click(button("Nose: Long"));
    await click(button("Fur: Medium"));
    const large = document.querySelector("[data-koala-new-agent-koala] svg")!;
    expect(large.getAttribute("data-ears")).toBe("ciuffo");
    expect(large.getAttribute("data-nose")).toBe("lungo");
    expect(large.getAttribute("data-fur")).toBe("medio");
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({
      name: "Scout",
      color: "#FF781C",
      koalaAppearance: { ears: "ciuffo", nose: "lungo", fur: "medio" },
    });
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("koalaAppearanceProposal");
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("avatarFamily");
  });

  it("sends the koala it shows as a proposal when the person chose nothing", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate);
    const large = document.querySelector("[data-koala-new-agent-koala] svg")!;
    await typeName("Scout");
    await click(button("Create"));
    const input = onCreate.mock.lastCall![0];
    // The server keeps it only if nobody in the company took it meanwhile.
    expect(input).not.toHaveProperty("koalaAppearance");
    expect(input.koalaAppearanceProposal).toEqual({
      ears: large.getAttribute("data-ears"),
      nose: large.getAttribute("data-nose"),
      fur: "chiaro",
    });
  });

  it("keeps a proposal that still fits after the color changes, and replaces one that does not", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate);
    const shown = () => {
      const large = document.querySelector("[data-koala-new-agent-koala] svg")!;
      return `${large.getAttribute("data-ears")}/${large.getAttribute("data-nose")}`;
    };
    const before = shown();
    await click(button("Color: Orange"));
    expect(shown()).toBe(before);
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ color: "#FF781C" });
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("koalaAppearance");
  });

  it("«A sorpresa» changes look and color together, and that is what gets created", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await render(onCreate);
    await click(button("Surprise me"));
    const large = document.querySelector("[data-koala-new-agent-koala] svg")!;
    await typeName("Scout");
    await click(button("Create"));
    const input = onCreate.mock.lastCall![0];
    expect(input.color?.toUpperCase()).toBe(large.getAttribute("data-color")?.toUpperCase());
    // A surprise is a proposal too: the server keeps it unless someone took it meanwhile.
    expect(input).not.toHaveProperty("koalaAppearance");
    expect(input.koalaAppearanceProposal).toMatchObject({
      ears: large.getAttribute("data-ears"),
      nose: large.getAttribute("data-nose"),
    });
  });

  it("shows the error and stays open when creating fails", async () => {
    await render(async () => {
      throw new Error("Bot limit reached");
    });
    await typeName("Scout");
    await click(button("Create"));
    expect(document.querySelector('[data-testid="create-bot-error"]')?.textContent).toBe(
      "Bot limit reached",
    );
    expect(document.querySelector('[data-testid="create-bot-dialog"]')).not.toBeNull();
  });
});

it("retains the preview identity and colour through rerenders and a retry", async () => {
  const onCreate = vi
    .fn(async (_input: CreateBotDialogInput) => undefined)
    .mockRejectedValueOnce(new Error("Try again"));
  await render(onCreate, "rakazo");
  const colour = document.querySelector(".rakazo-logo-avatar")!.getAttribute("data-color");
  await typeName("First name");
  await render(onCreate, "rakazo");
  expect(document.querySelector(".rakazo-logo-avatar")!.getAttribute("data-color")).toBe(colour);
  await click(button("Create"));
  const first = onCreate.mock.lastCall![0];
  await typeName("Retry name");
  await click(button("Create"));
  const second = onCreate.mock.lastCall![0];
  expect(first.id).toMatch(/^c[a-z0-9]{24}$/);
  expect(second.id).toBe(first.id);
  expect(second.color).toBe(first.color);
  expect(second.color?.toUpperCase()).toBe(colour?.toUpperCase());
});

/** Saves need a query client; each root gets its own. */
function createRoot(container: Element) {
  const root = createReactRoot(container);
  const queryClient = new QueryClient();
  return {
    render: (node: ReactNode) =>
      root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
    unmount: () => root.unmount(),
  };
}

describe("CreateBotDialog, nome e ruolo (Koala fork, 21/11/2026)", () => {
  async function renderTaken(onCreate: (input: CreateBotDialogInput) => Promise<void>) {
    await act(async () => {
      root.render(
        <CreateBotDialog
          avatarSet="organic"
          takenNames={["Mario", "Luca"]}
          onCancel={() => undefined}
          onCreate={onCreate}
        />,
      );
    });
  }
  const nameField = () =>
    document.querySelector<HTMLInputElement>('input[placeholder="Bot name"]')!;

  it("proposes a free person's name once a role is chosen, and another on request", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await renderTaken(onCreate);
    expect(nameField().value).toBe("");
    await click(button("Designer"));
    const first = nameField().value;
    expect(first).not.toBe("");
    expect(["Mario", "Luca"]).not.toContain(first);
    await click(button("Suggest another name"));
    const second = nameField().value;
    expect(second).not.toBe(first);
    expect(["Mario", "Luca"]).not.toContain(second);
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ name: second, koalaRole: "Designer" });
  });

  it("never replaces a name the person typed", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await renderTaken(onCreate);
    await typeName("Paola");
    await click(button("Legale"));
    expect(nameField().value).toBe("Paola");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({ name: "Paola", koalaRole: "Legale" });
  });

  it("creates an agent without a role as before", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await renderTaken(onCreate);
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("koalaRole");
  });

  // Koala fork, ruolo suggerito (22/11/2026), asked by the owner.
  async function typeDuty(value: string) {
    const input = document.querySelector<HTMLTextAreaElement>("[data-koala-new-agent-duty]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        input,
        value,
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const suggestedRoles = () =>
    [...document.querySelectorAll('[data-koala-role-choice="suggested"]')].map(
      (key) => key.textContent,
    );

  it("proposes roles as soon as the person writes what the agent does", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await renderTaken(onCreate);
    expect(document.querySelector("[data-koala-role-suggested]")).toBeNull();
    await typeDuty("Controlla i contratti e le clausole");
    expect(suggestedRoles()).toEqual(["Legale"]);
    await click(document.querySelector<HTMLElement>('[data-koala-role-choice="suggested"]')!);
    // The role chosen from the proposals proposes the name too, as any role does.
    expect(nameField().value).not.toBe("");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).toMatchObject({
      koalaRole: "Legale",
      description: "Controlla i contratti e le clausole",
    });
  });

  it("shows no proposal when no word is found, and sends no empty description", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await renderTaken(onCreate);
    await typeDuty("Fa compagnia");
    expect(document.querySelector("[data-koala-role-suggested]")).toBeNull();
    await typeDuty("   ");
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0]).not.toHaveProperty("description");
  });

  it("proposes a woman's name for a role that names a woman", async () => {
    const onCreate = vi.fn(async (_input: CreateBotDialogInput) => undefined);
    await act(async () => {
      root.render(
        <CreateBotDialog
          avatarSet="organic"
          takenNames={["Giulia", "Sara", "Chiara"]}
          onCancel={() => undefined}
          onCreate={onCreate}
        />,
      );
    });
    const role = document.querySelector<HTMLInputElement>("[data-koala-role-input]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        role,
        "Redattrice",
      );
      role.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(koalaNameGender(nameField().value)).toBe("female");
    expect(["Giulia", "Sara", "Chiara"]).not.toContain(nameField().value);
  });
});
