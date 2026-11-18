// @vitest-environment jsdom
import type { ComposerMention } from "@rakazo/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query/query";
import { MentionPicker } from "./composer/composer-parts";
import { personMentionSubtitles } from "./koala-composer-mentions";
import { COMPOSER_PEOPLE_KEY, setComposerPeopleScope } from "./koala-person-call-view";
import { PersonMentionAvatar } from "./koala-person-calls";

const bot: ComposerMention = { kind: "bot", id: "legal", name: "Legale", subtitle: "Agent" };
const group: ComposerMention = { kind: "group", id: "team", name: "Vendite", subtitle: "Group" };
const elena: ComposerMention = { kind: "user", id: "elena", name: "Elena", subtitle: "Person" };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The menu sizes its koalas for a phone or a wide screen (comparison v3, point C).
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  setComposerPeopleScope(undefined, undefined);
  vi.unstubAllGlobals();
});
const show = (options: ComposerMention[]) =>
  act(async () =>
    root.render(
      <MentionPicker
        listboxId="mentions"
        options={options}
        activeIndex={0}
        onPick={() => {}}
        onHighlight={() => {}}
      />,
    ),
  );
/** The list from top to bottom: headings as «…», options by name, the failure row as "!". */
const rows = () =>
  [
    ...host.querySelectorAll(
      '[data-mention-heading], [role="option"], [data-testid="mention-people-failed"]',
    ),
  ].map((row) =>
    row.matches("[data-mention-heading]")
      ? `«${row.textContent}»`
      : row.matches('[role="option"]')
        ? row.getAttribute("aria-label")
        : "!",
  );

it("titles the people and the agents, in the order the options arrive", async () => {
  await show([elena, bot]);
  expect(rows()).toEqual(["«People»", "@Elena", "«Agents»", "@Legale"]);
  await show([bot, elena]);
  expect(rows()).toEqual(["«Agents»", "@Legale", "«People»", "@Elena"]);
});

it("does not call a group, a routine or an app an agent", async () => {
  // The original keeps them in one list with the agents, in order of match.
  await show([elena, bot, group]);
  expect(rows()).toEqual(["«People»", "@Elena", "«Agents and more»", "@Legale", "@Vendite"]);
  await show([elena, group]);
  expect(rows()).toEqual(["«People»", "@Elena", "«Agents and more»", "@Vendite"]);
});

it("keeps a list without people as the original draws it, with no headings", async () => {
  await show([bot, group]);
  expect(rows()).toEqual(["@Legale", "@Vendite"]);
});

it("says that the people could not be loaded, and loads them again on a tap", async () => {
  const load = vi.fn(async (): Promise<{ members: unknown[] }> => {
    throw new Error("offline");
  });
  setComposerPeopleScope("me", "space");
  await queryClient
    .fetchQuery({ queryKey: [COMPOSER_PEOPLE_KEY, "me", "space"], queryFn: load, retry: false })
    .catch(() => undefined);
  await show([bot]);
  expect(rows()).toEqual(["«Agents»", "@Legale", "«People»", "!"]);
  const failed = host.querySelector<HTMLButtonElement>('[data-testid="mention-people-failed"]')!;
  expect(failed.textContent).toBe("Could not load people. Try again.");

  load.mockResolvedValueOnce({ members: [] });
  await act(async () => failed.click());
  expect(load).toHaveBeenCalledTimes(2);
  // Loaded: the silent agents-only list is honest again, so the row goes.
  expect(rows()).toEqual(["@Legale"]);
});

it("calls an agent «Agent», never «Bot», under its name", () => {
  const labels = {
    bot: "Agente",
    group: "Gruppo",
    everyone: "Tutti in questo gruppo",
    connected: "Collegato",
    needsAuth: "Serve l'accesso",
  };
  const options = personMentionSubtitles(
    [
      { kind: "everyone", id: "everyone", name: "everyone", subtitle: "Everyone in this group" },
      { kind: "bot", id: "legal", name: "Legale", subtitle: "Bot" },
      { kind: "group", id: "team", name: "Vendite", subtitle: "Group" },
      { kind: "routine", id: "r", name: "Rapporto", subtitle: "Ogni lunedì" },
      {
        kind: "connector",
        id: "c1",
        name: "Posta",
        subtitle: "Connected",
        authStatus: "connected",
      },
      {
        kind: "connector",
        id: "c2",
        name: "Agenda",
        subtitle: "Needs auth",
        authStatus: "needs_auth",
      },
      { kind: "user", id: "elena", name: "Elena" },
    ],
    "Persona",
    labels,
  );
  expect(options.map((option) => option.subtitle)).toEqual([
    "Tutti in questo gruppo",
    "Agente",
    "Gruppo",
    "Ogni lunedì",
    "Collegato",
    "Serve l'accesso",
    "Persona",
  ]);
});

it("centres the initial of a person in the small disc of the message field", async () => {
  await act(async () => root.render(<PersonMentionAvatar mention={elena} size={12} />));
  const disc = host.querySelector("span")!;
  expect(disc.textContent).toBe("E");
  // A line as tall as the text's own put the 9px letter off the centre of a 12px disc.
  expect(disc.className).toContain("leading-none");
  expect(disc.className).toContain("place-items-center");
  expect(Number.parseInt(disc.style.fontSize, 10)).toBeLessThan(12 - 2);
});
