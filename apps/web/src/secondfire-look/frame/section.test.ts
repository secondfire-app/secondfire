import { describe, expect, it } from "vitest";
import { arrangeSections, sectionAt, showsChats } from "./section";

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
    expect(at("/app/artifacts/file-1")).toEqual(["files", false]);
    expect(at("/app/board/list-1")).toEqual(["collections", false]);
    expect(at("/app/x/secondfire-memoria")).toEqual(["secondfire-memoria", false]);
    expect(at("/app/c/team-1")).toEqual(["chat", false]);
  });
});

describe("arrangeSections", () => {
  const available = ["mail", "files", "collections", "secondfire-memoria", "secondfire-teams"];

  it("grows with the company, and keeps the rest one step away", () => {
    expect(arrangeSections(available, "home", 2)).toEqual({
      bar: ["mail", "files"],
      more: ["collections", "secondfire-memoria", "secondfire-teams"],
    });
    expect(arrangeSections(available, "home", 14)).toEqual({
      bar: ["mail", "files", "collections", "secondfire-memoria"],
      more: ["secondfire-teams"],
    });
  });

  it("keeps the active page and all other sections reachable on the bottom bar", () => {
    expect(arrangeSections(available, "home", 14, true)).toEqual({
      bar: [],
      more: available,
    });
    expect(arrangeSections(available, "secondfire-teams", 14, true)).toEqual({
      bar: ["secondfire-teams"],
      more: available.slice(0, -1),
    });
  });

  it("always shows the section that is open", () => {
    expect(arrangeSections(available, "secondfire-teams", 2).bar).toEqual([
      "mail",
      "files",
      "secondfire-teams",
    ]);
  });
});
