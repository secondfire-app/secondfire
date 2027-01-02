import { describe, expect, it } from "vitest";
import { readBar } from "./bar-preferences";
import { arrangeSections, changePin, sectionAt, showsChats } from "./section";

const at = (address: string) => {
  const { pathname, searchParams } = new URL(address, "https://example.com");
  return [sectionAt(pathname, searchParams), showsChats(pathname, searchParams)];
};

describe("sectionAt", () => {
  it("keeps Home for the bare address, also with a panel open over it", () => {
    expect(at("/app")).toEqual(["home", false]);
    expect(at("/app?settings=general")).toEqual(["home", false]);
  });

  it("leaves to the chats every address that names something they open", () => {
    expect(["/app?chat", "/app?m=1", "/app?plans", "/app/quotes", "/app/g/team"].map(at)).toEqual(
      Array.from({ length: 5 }, () => ["chat", true]),
    );
  });

  it("finds the section of the other pages, where no chat is open", () => {
    expect(at("/app/dashboard?card=1")).toEqual(["home", false]);
    expect(at("/app?automations")).toEqual(["automations", false]);
    expect(at("/app?computers")).toEqual(["computer", false]);
    expect(at("/app?calls")).toEqual(["phone", false]);
    expect(at("/app/quotes?computers=quotes")).toEqual(["chat", true]);
    expect(at("/app/artifacts/file-1")).toEqual(["files", false]);
    expect(at("/app/board/list-1")).toEqual(["collections", false]);
    expect(at("/app/x/secondfire-memoria")).toEqual(["secondfire-memoria", false]);
    expect(at("/app/c/team-1")).toEqual(["chat", false]);
  });
});

describe("arrangeSections", () => {
  const first = ["home", "chat", "automations", "mail"];
  const few = [...first, "calendar", "files"];
  const full = [...first.slice(0, 3), "computer", "phone", ...few.slice(3)];
  const other = ["collections", "memory", "people"];
  const all = [...full, ...other];

  it("grows after the first job and the third bot, and remembers the largest stage", () => {
    expect(arrangeSections(all, "home", 1).bar).toEqual(first);
    expect(arrangeSections(all, "home", 1, { stage: 6 }).bar).toEqual(few);
    expect(arrangeSections(all, "home", 2).bar).toEqual(few);
    expect(arrangeSections(all, "home", 3).bar).toEqual(full);
    expect(arrangeSections(all, "home", 1, { stage: 8 }).bar).toEqual(full);
  });

  it("keeps all enabled sections reachable without adding unavailable ones", () => {
    const current = all.filter((id) => !["phone", "mail", "calendar"].includes(id));
    expect(arrangeSections(current, "home", 4)).toMatchObject({
      bar: ["home", "chat", "automations", "computer", "files"],
      more: other,
    });
  });

  it("borrows a ninth place while a page from More is open, without pinning it", () => {
    const result = arrangeSections(all, "people", 14);
    expect(result.bar).toEqual([...full, "people"]);
    expect(result.more).toEqual(["collections", "memory"]);
    expect(result.fixed).toEqual(full);
  });

  it("pins up to eight, keeps Home, and preserves the design order after customization", () => {
    expect(changePin(full, "memory")).toEqual(full);
    expect(changePin(full, "home")).toEqual(full);
    const chosen = changePin(changePin(full, "chat"), "memory");
    expect(arrangeSections(all, "home", 1, { chosen }).bar).toEqual([
      ...full.filter((id) => id !== "chat"),
      "memory",
    ]);
    expect(
      arrangeSections(all, "home", 3, { chosen: ["files", "automations", "retired"] }).bar,
    ).toEqual(["home", "automations", "files"]);
  });

  it("keeps the active page and the full menu on narrow windows", () => {
    expect(arrangeSections(all, "people", 14, {}, true).bar).toEqual(["home", "chat", "people"]);
    expect(arrangeSections(all, "home", 14, {}, true).more).toEqual(all.slice(2));
  });

  it("ignores damaged local settings, including unknown section names", () => {
    expect(readBar("[")).toEqual({});
    const saved = readBar(
      '{"stage":99,"symbols":"false","chosen":["people",false,"old-section","people"]}',
    );
    expect(saved.symbols).toBe(false);
    expect(arrangeSections(all, "home", 1, saved).bar).toEqual(["home", "people"]);
  });
});
