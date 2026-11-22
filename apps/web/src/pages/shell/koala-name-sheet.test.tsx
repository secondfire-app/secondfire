// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { koalaNameGender } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaCardIdentity } from "./koala-card-identity";
import { KoalaNameDialog, KoalaNameHint } from "./koala-name-sheet";

/**
 * Koala fork, nome dalla scheda e ruolo suggerito (22/11/2026), asked by the owner: the name
 * sheet with its proposed names, the line «Dagli un nome» under the name of an agent without a
 * person's name, and the role sheet with the roles read from the agent's description.
 */
const TAKEN_KEY = ["koala-agent-names", "taken"];
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaAgentNames: {
      key: () => ["koala-agent-names"],
      taken: {
        queryOptions: (options: object) => ({
          ...options,
          queryKey: ["koala-agent-names", "taken"],
          // Never answers by itself: each test says what the server has answered.
          queryFn: () => new Promise(() => {}),
        }),
      },
    },
  }),
}));
vi.mock("./koala-agent-role", () => ({ useKoalaAgentTeam: () => null }));

let host: HTMLDivElement, root: Root, client: QueryClient;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient();
  // What the server answers: the list names used in the whole space.
  client.setQueryData(TAKEN_KEY, { names: ["Giulia", "Mario", "Sara"] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (node: ReactNode) =>
  act(async () => root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>));
const all = <T extends HTMLElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector),
];
const one = <T extends HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
};
const click = (element: HTMLElement) => act(async () => element.click());
const names = () => all("[data-koala-name-choice]").map((key) => key.textContent ?? "");
const typeIn = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const nameInput = () => one<HTMLInputElement>("[data-koala-name-input]");
const agent = { id: "agent-1", name: "Coordinatore sito web", koalaRole: "Coordinatore" };

describe("the name sheet", () => {
  it("shows the name and six free names, women's and men's in turn", async () => {
    await render(<KoalaNameDialog bot={agent} onSave={async () => {}} onClose={() => {}} />);
    expect(nameInput().value).toBe("Coordinatore sito web");
    const shown = names();
    expect(shown).toHaveLength(6);
    expect(new Set(shown).size).toBe(6);
    for (const name of shown) expect(["Giulia", "Mario", "Sara"]).not.toContain(name);
    expect(shown.filter((name) => koalaNameGender(name) === "female")).toHaveLength(3);
    expect(shown.filter((name) => koalaNameGender(name) === "male")).toHaveLength(3);
    // The space has more women's names: a man's name comes first.
    expect(koalaNameGender(shown[0]!)).toBe("male");
  });

  it("writes a touched name in the field, and gives others with «Other names»", async () => {
    await render(<KoalaNameDialog bot={agent} onSave={async () => {}} onClose={() => {}} />);
    const first = names();
    await click(all("[data-koala-name-choice]")[1]!);
    expect(nameInput().value).toBe(first[1]);
    expect(all("[data-koala-name-choice]")[1]!.getAttribute("aria-pressed")).toBe("true");
    await click(one("[data-koala-more-names]"));
    const second = names();
    expect(second).toHaveLength(6);
    for (const name of second) expect(first).not.toContain(name);
    // The name already written stays until the person touches another.
    expect(nameInput().value).toBe(first[1]);
  });

  it("saves the name only on «Save», and closes", async () => {
    const save = vi.fn(async (_name: string) => {});
    const close = vi.fn();
    await render(<KoalaNameDialog bot={agent} onSave={save} onClose={close} />);
    await click(all("[data-koala-name-choice]")[0]!);
    const picked = nameInput().value;
    expect(save).not.toHaveBeenCalled();
    await click(one("[data-koala-name-save]"));
    expect(save).toHaveBeenCalledExactlyOnceWith(picked);
    expect(close).toHaveBeenCalledOnce();
  });

  it("saves a written name without its spaces, and nothing when the name is the same", async () => {
    const save = vi.fn(async (_name: string) => {});
    const close = vi.fn();
    await render(<KoalaNameDialog bot={agent} onSave={save} onClose={close} />);
    await typeIn(nameInput(), "   ");
    expect(one<HTMLButtonElement>("[data-koala-name-save]").disabled).toBe(true);
    await typeIn(nameInput(), "  Coordinatore sito web ");
    await click(one("[data-koala-name-save]"));
    expect(save).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    await typeIn(nameInput(), "  Ottavia ");
    await click(one("[data-koala-name-save]"));
    expect(save).toHaveBeenCalledExactlyOnceWith("Ottavia");
  });

  it("stays open and says why when the server refuses", async () => {
    const close = vi.fn();
    await render(
      <KoalaNameDialog
        bot={agent}
        onSave={async () => {
          throw new Error("Not allowed");
        }}
        onClose={close}
      />,
    );
    await click(all("[data-koala-name-choice]")[0]!);
    await click(one("[data-koala-name-save]"));
    expect(one('[role="alert"]').textContent).toBe("Not allowed");
    expect(close).not.toHaveBeenCalled();
  });

  it("proposes nothing until the server has said which names are used", async () => {
    client.removeQueries({ queryKey: TAKEN_KEY });
    await render(<KoalaNameDialog bot={agent} onSave={async () => {}} onClose={() => {}} />);
    expect(nameInput().value).toBe("Coordinatore sito web");
    expect(names()).toEqual([]);
    expect(document.querySelector("[data-koala-more-names]")).toBeNull();
  });
});

describe("«Give it a name» under the name on the card", () => {
  it("shows three names for an agent whose name says a job", async () => {
    await render(<KoalaNameHint bot={agent} onName={async () => {}} />);
    expect(one("[data-koala-name-hint-label]").textContent).toBe("Give it a name");
    const shown = names();
    expect(shown).toHaveLength(3);
    for (const name of shown) expect(["Giulia", "Mario", "Sara"]).not.toContain(name);
  });

  it("is not there for an agent with a person's name", async () => {
    for (const name of ["Giulia", "Jack"]) {
      await render(<KoalaNameHint bot={{ ...agent, name }} onName={async () => {}} />);
      expect(document.querySelector("[data-koala-name-hint]"), name).toBeNull();
    }
  });

  it("opens the sheet with the touched name written, and renames only on «Save»", async () => {
    const rename = vi.fn(async (_name: string) => {});
    await render(<KoalaNameHint bot={agent} onName={rename} />);
    const picked = names()[1]!;
    await click(all("[data-koala-name-choice]")[1]!);
    expect(nameInput().value).toBe(picked);
    expect(rename).not.toHaveBeenCalled();
    await click(one("[data-koala-name-save]"));
    expect(rename).toHaveBeenCalledExactlyOnceWith(picked);
    expect(document.querySelector("[data-koala-name-input]")).toBeNull();
  });
});

describe("the name and role rows of the card", () => {
  // A person's name: only the description speaks of the job.
  const described = {
    ...agent,
    name: "Giulia",
    koalaRole: "",
    description: "Scrive gli articoli del blog e la newsletter",
    instructions: "",
  };
  const roleInput = () => one<HTMLInputElement>("[data-koala-role-input]");
  const suggested = () =>
    all('[data-koala-role-choice="suggested"]').map((key) => key.textContent ?? "");

  it("opens the name sheet from the row «Name», for who may change the agent", async () => {
    const rename = vi.fn(async (_name: string) => {});
    await render(<KoalaCardIdentity bot={agent} onRole={async () => {}} onName={rename} />);
    const row = one<HTMLButtonElement>('[data-koala-card-row="name"]');
    expect(row.tagName).toBe("BUTTON");
    await click(row);
    expect(nameInput().value).toBe("Coordinatore sito web");
    await click(all("[data-koala-name-choice]")[0]!);
    const picked = nameInput().value;
    await click(one("[data-koala-name-save]"));
    expect(rename).toHaveBeenCalledExactlyOnceWith(picked);
  });

  it("leaves the row «Name» a value for who may not change the agent", async () => {
    await render(<KoalaCardIdentity bot={agent} />);
    const row = one('[data-koala-card-row="name"]');
    expect(row.tagName).toBe("DIV");
    await click(row);
    expect(document.querySelector("[data-koala-name-input]")).toBeNull();
  });

  it("proposes roles read from the description, at the top of the role sheet", async () => {
    const role = vi.fn(async (_role: string) => {});
    await render(<KoalaCardIdentity bot={described} onRole={role} onName={async () => {}} />);
    await click(one('[data-koala-card-row="role"]'));
    expect(one("[data-koala-choices-label]").textContent).toBe("Suggested for this agent");
    expect(suggested()).toEqual(["Redattore", "Marketing"]);
    // Under them, the field and every common role, as before.
    expect(all('[data-koala-role-choice="common"]')).toHaveLength(13);
    await click(all('[data-koala-role-choice="suggested"]')[0]!);
    expect(roleInput().value).toBe("Redattore");
    await click(one("[data-koala-role-save]"));
    expect(role).toHaveBeenCalledExactlyOnceWith("Redattore");
  });

  it("shows no suggestion when no word is found, and never the role the agent has", async () => {
    await render(
      <KoalaCardIdentity
        bot={{ ...described, description: "Fa compagnia" }}
        onRole={async () => {}}
      />,
    );
    await click(one('[data-koala-card-row="role"]'));
    expect(document.querySelector("[data-koala-role-suggested]")).toBeNull();
    expect(all('[data-koala-role-choice="common"]')).toHaveLength(13);
    await click(one('button[aria-label="Close"]'));
    await render(
      <KoalaCardIdentity bot={{ ...described, koalaRole: "Redattore" }} onRole={async () => {}} />,
    );
    await click(one('[data-koala-card-row="role"]'));
    expect(suggested()).toEqual(["Marketing"]);
  });

  it("offers a name once the role is chosen, and saves it only if the person takes one", async () => {
    const role = vi.fn(async (_role: string) => {});
    const rename = vi.fn(async (_name: string) => {});
    await render(<KoalaCardIdentity bot={described} onRole={role} onName={rename} />);
    await click(one('[data-koala-card-row="role"]'));
    expect(document.querySelector("[data-koala-role-name-offer]")).toBeNull();
    await click(all('[data-koala-role-choice="suggested"]')[0]!);
    expect(one("[data-koala-role-name-offer] [data-koala-choices-label]").textContent).toBe(
      "Want a name too?",
    );
    const offered = names();
    expect(offered).toHaveLength(2);
    expect(new Set(offered.map((name) => koalaNameGender(name))).size).toBe(2);
    await click(one("[data-koala-role-save]"));
    expect(role).toHaveBeenCalledExactlyOnceWith("Redattore");
    expect(rename).not.toHaveBeenCalled();
  });

  it("saves the role and the name together when a name is taken", async () => {
    const calls: string[] = [];
    const role = vi.fn(async (value: string) => void calls.push(`role:${value}`));
    const rename = vi.fn(async (value: string) => void calls.push(`name:${value}`));
    await render(<KoalaCardIdentity bot={described} onRole={role} onName={rename} />);
    await click(one('[data-koala-card-row="role"]'));
    await typeIn(roleInput(), "Redattrice");
    const offered = names();
    // A role that names a woman is offered a woman's name first.
    expect(koalaNameGender(offered[0]!)).toBe("female");
    await click(all("[data-koala-name-choice]")[0]!);
    expect(all("[data-koala-name-choice]")[0]!.getAttribute("aria-pressed")).toBe("true");
    await click(one("[data-koala-role-save]"));
    expect(calls).toEqual(["role:Redattrice", `name:${offered[0]}`]);
  });

  it("leaves the name alone after a second touch on the chosen name", async () => {
    const rename = vi.fn(async (_name: string) => {});
    await render(<KoalaCardIdentity bot={described} onRole={async () => {}} onName={rename} />);
    await click(one('[data-koala-card-row="role"]'));
    await click(all('[data-koala-role-choice="common"]')[0]!);
    await click(all("[data-koala-name-choice]")[0]!);
    await click(all("[data-koala-name-choice]")[0]!);
    expect(all("[data-koala-name-choice]")[0]!.getAttribute("aria-pressed")).toBe("false");
    await click(one("[data-koala-role-save]"));
    expect(rename).not.toHaveBeenCalled();
  });

  it("offers no name to who may not change the name, nor for a role taken away", async () => {
    await render(<KoalaCardIdentity bot={described} onRole={async () => {}} />);
    await click(one('[data-koala-card-row="role"]'));
    await click(all('[data-koala-role-choice="common"]')[0]!);
    expect(document.querySelector("[data-koala-role-name-offer]")).toBeNull();
    await click(one('button[aria-label="Close"]'));
    await render(
      <KoalaCardIdentity
        bot={{ ...described, koalaRole: "Designer" }}
        onRole={async () => {}}
        onName={async () => {}}
      />,
    );
    await click(one('[data-koala-card-row="role"]'));
    await typeIn(roleInput(), "");
    expect(document.querySelector("[data-koala-role-name-offer]")).toBeNull();
  });
});
