import { expect, it } from "vitest";
import { pixelMenu } from "./menu.js";

const links = [
  "guida",
  "koala-news",
  "koala-aspetto",
  "koala-models",
  "koala-permissions",
  "koala-projects",
  "koala-chats",
  "koala-teams",
  "koala-officina",
  "custom",
].map((id) => ({ id, label: id }));

it("keeps work and help independent of the bulletin and leaves custom links alone", () => {
  for (const available of [links, links.filter((link) => link.id !== "koala-news")]) {
    const menu = pixelMenu(available, { hasNews: false, pendingDeliveries: false });
    expect(menu.work.map((item) => item.id)).toEqual([
      "koala-projects",
      "koala-chats",
      "koala-teams",
    ]);
    expect(menu.help.map((item) => item.id)).toEqual(["guida"]);
    expect(menu.other.map((item) => item.id)).toEqual(["custom"]);
  }
});

it("only surfaces pending requests, news and connected memory when offered", () => {
  const status = { hasNews: true, pendingDeliveries: true };
  const enabled = pixelMenu([...links, { id: "koala-memoria", label: "Memory" }], status);
  expect(enabled.help.map((item) => item.id)).toEqual(["guida", "koala-news"]);
  expect(enabled.work.map((item) => item.id)).toContain("koala-memoria");
  expect(enabled.work[0]?.id).toBe("koala-permissions");
  expect(pixelMenu([], status)).toEqual({ work: [], help: [], other: [] });
});
