import type { MentionTargetInput } from "@secondfire/contracts";
import { threadSendInput } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { pageReply } from "../messages/page-links.js";
import { composerMentionsForPrompt } from "./composer-mention-bindings.js";
import type { ComposerMention } from "./composer-mentions.js";
import { resolveComposerSendPlan } from "./composer-mentions.js";
import { resolveGroupTargets } from "./group-mentions.js";
import { finalSend, selectedPeopleAfterEdit } from "./secondfire-selected-people.js";

const members = [
  { id: "bot", name: "Giulia Prova" },
  { id: "beta", name: "Beta" },
];
const giulia = { id: "giulia", name: "Giulia" };
const targets = (text: string, person = giulia, explicitMentions: string[] = []) => {
  const { botIds, alertUserIds } = resolveGroupTargets({
    text,
    members,
    people: [person],
    explicitPeople: [person.id],
    explicitMentions,
  });
  return { botIds, alertUserIds };
};

describe("a person selected from the list", () => {
  it.each(["@Giulia Prova a controllare", "(@giulia prova a controllare)", "@Giulia"])(
    "wakes no bot with %s",
    (text) => {
      expect(targets(text)).toEqual({ botIds: [], alertUserIds: ["giulia"] });
    },
  );

  it("keeps the other mentions of the message", () => {
    expect(targets("@Giulia Prova a sentire @Beta").botIds).toEqual(["beta"]);
    expect(targets("@Giulia Prova e @Giulia Prova", giulia, ["bot"]).botIds).toEqual(["bot"]);
    expect(targets("@Giulia Prova a dirlo a @everyone").botIds).toEqual(["bot", "beta"]);
  });

  it("wakes nobody when the person is called Everyone, unless the message also says it", () => {
    const person = { id: "person", name: "Everyone" };
    expect(targets("@Everyone can you check?", person)).toEqual({
      botIds: [],
      alertUserIds: ["person"],
    });
    expect(targets("@Everyone tell @everyone", person).botIds).toEqual(["bot", "beta"]);
  });

  it("leaves a longer name alone when no person was selected", () => {
    expect(
      resolveGroupTargets({ text: "@Giulia Prova a controllare", members, people: [giulia] })
        .botIds,
    ).toEqual(["bot"]);
  });
});

/** What the server resolves for `text`, with Giulia (called `name` today) picked at `ranges`. */
const placed = (
  text: string,
  name: string,
  ranges: { start: number; end: number }[] | undefined,
  bots: string[] = [],
) => {
  const mentions: MentionTargetInput[] = [{ kind: "person", id: "giulia", ranges }];
  return resolveGroupTargets({
    text,
    members,
    people: [{ id: "giulia", name }],
    explicitPeople: ["giulia"],
    explicitMentions: bots,
    mentions,
  }).botIds;
};
const at = (text: string, stretch: string) => {
  const start = text.indexOf(stretch);
  return [{ start, end: start + stretch.length }];
};

describe("where the picked person stands", () => {
  it.each(["Giulia @Beta", "Giulia @everyone"])("covers the whole name %s", (name) => {
    const text = `Ciao @${name} controlla`;
    expect(placed(text, name, at(text, `@${name}`))).toEqual([]);
    // An app that does not say where falls back on the name, inner "@" included.
    expect(placed(text, name, undefined)).toEqual([]);
  });

  it.each([
    ["@Everyone", "Anna"],
    ["@everyone", "Anna"],
    ["@Giulia Prova", "Giulia B."],
    ["@Giulia @Beta", "Giulia"],
  ])("still covers %s after the person is renamed %s", (picked, name) => {
    expect(placed(`${picked} controlla`, name, at(picked, picked))).toEqual([]);
  });

  it("reads every mention outside it", () => {
    const range = at("@Giulia", "@Giulia");
    expect(placed("@Giulia Prova a sentire @Beta", "Giulia", range)).toEqual(["beta"]);
    expect(placed("@Giulia senti @Giulia Prova", "Giulia", range)).toEqual(["bot"]);
    expect(placed("@everyone dillo a @everyone", "everyone", at("@everyone", "@everyone"))).toEqual(
      ["bot", "beta"],
    );
  });

  it.each([
    ["outside the text", [{ start: 0, end: 900 }]],
    ["before the text", [{ start: -5, end: 5 }]],
    ["not a position", [{ start: 0.5, end: 5 }]],
    ["not on an @", [{ start: 1, end: 15 }]],
    ["ending inside a word", [{ start: 0, end: 3 }]],
    ["over several lines", [{ start: 0, end: 20 }]],
  ])("ignores a range %s", (_, ranges) => {
    expect(placed("@Beta controlla\ne poi scrivi", "Giulia", ranges)).toEqual(["beta"]);
  });

  it("ignores a range longer than any name", () => {
    const text = `@Beta ${"x".repeat(300)}`;
    expect(placed(text, "Giulia", [{ start: 0, end: text.length }])).toEqual(["beta"]);
  });

  it.each([
    ["is not a list", "0-5"],
    ["is not made of positions", [{ start: "0", end: null }]],
    ["is too long", Array(65).fill({ start: 0, end: 5 })],
  ])("accepts the message and drops a field that %s", (_, ranges) => {
    const mention = { kind: "person", id: "giulia" };
    const { mentions } = threadSendInput.parse({
      groupId: "group",
      text: "@Beta controlla",
      mentions: [{ ...mention, ranges }],
    });
    expect(mentions).toEqual([mention]);
  });

  it("never hides a bot picked from the list", () => {
    expect(placed("@Beta controlla", "Giulia", at("@Beta", "@Beta"), ["beta"])).toEqual(["beta"]);
  });
});

describe("the places a composer sends", () => {
  const person: ComposerMention = { kind: "person", id: "giulia", name: "Giulia @Beta" };
  const group: ComposerMention = { kind: "group", id: "g", name: "Vendite" };
  const routine: ComposerMention = { kind: "routine", id: "r", name: "Report" };

  it("follow the text that is sent, after skills and other chips", () => {
    const draft = "  @Vendite @Giulia @Beta e @Report @Giulia @Beta ok ";
    const bindings = [group, person, routine].flatMap((mention) =>
      [...draft.matchAll(new RegExp(`@${mention.name}`, "g"))].map(({ index }) => ({
        start: index,
        end: index + mention.name.length + 1,
        mention,
      })),
    );
    const mentions = composerMentionsForPrompt(draft, [{ name: "Write" }], bindings);
    const plan = resolveComposerSendPlan({
      text: `/Write\n${draft.trim()}`,
      mentions,
      hasAttachments: false,
    });
    expect(plan.trimmed).toBe("/Write\n@Giulia @Beta e @Giulia @Beta ok");
    expect(plan.mentionPayload).toEqual([
      {
        kind: "person",
        id: "giulia",
        ranges: [
          { start: 7, end: 20 },
          { start: 23, end: 36 },
        ],
      },
    ]);
  });
});

describe("the text and the places of a send about an open page", () => {
  /** The bots a composer's message starts, with `picked` chosen from the list and then renamed. */
  const started = (text: string, picked: string, now: string, title: string) => {
    const mention: ComposerMention = { kind: "person", id: "giulia", name: picked };
    const bindings = at(text, `@${picked}`).map((range) => ({ ...range, mention }));
    const plan = resolveComposerSendPlan({
      text,
      mentions: composerMentionsForPrompt(text, [], bindings),
      hasAttachments: false,
    });
    const sent = finalSend(plan, (words) => pageReply(words, [], { id: "p1", title }));
    expect(sent.text).toBe(`> [${title}](page:p1)\n\n${text}`);
    return resolveGroupTargets({
      text: sent.text,
      members,
      people: [{ id: "giulia", name: now }],
      explicitPeople: ["giulia"],
      mentions: sent.mentions,
    }).botIds;
  };

  it.each(["Everyone", "Giulia @Beta", "Giulia @everyone"])(
    "start no bot for %s after a rename",
    (picked) => {
      expect(started(`@${picked} controlla`, picked, "Anna", "Sales")).toEqual([]);
    },
  );

  it("start a bot named apart, whatever the page is called", () => {
    const text = "@Beta controlla ora @Luca";
    for (const title of ["Sales", "Per Luca", "\uE000".repeat(5)])
      expect(started(text, "Luca", "Luca", title)).toEqual(["beta"]);
  });

  it("stay together when text is added on both sides and trimmed", () => {
    const person = { kind: "person" as const, id: "luca" };
    const plan = {
      trimmed: "@Luca ok",
      mentionPayload: ["bot", { ...person, ranges: [{ start: 0, end: 5 }] }],
    };
    expect(finalSend(plan, (words) => ({ text: `  Ciao ${words}, @Luca  ` }))).toEqual({
      text: "Ciao @Luca ok, @Luca",
      mentions: ["bot", { ...person, ranges: [{ start: 5, end: 10 }] }],
    });
  });
});

describe("the places after an edit of a waiting message", () => {
  const edited = (before: string, after: string) => {
    const ranges = [...before.matchAll(/@Everyone/g)].map(({ index }) => ({
      start: index,
      end: index + 9,
    }));
    const [mention] = selectedPeopleAfterEdit(
      [{ kind: "person", id: "giulia", ranges }],
      before,
      after,
    );
    return typeof mention === "object" && mention.kind === "person" ? mention.ranges : null;
  };

  it("move with the name and go with it", () => {
    expect(edited("@Everyone guarda", "Ciao @Everyone guarda")).toEqual([{ start: 5, end: 14 }]);
    expect(edited("@Everyone guarda", "Ciao @Everyone, guarda bene!")).toEqual([
      { start: 5, end: 14 },
    ]);
    expect(edited("a @Everyone b @Everyone c", "b @Everyone c")).toEqual([{ start: 2, end: 11 }]);
    expect(edited("@Everyone guarda", "guarda")).toBeUndefined();
  });
});
