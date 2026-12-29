// @vitest-environment jsdom
import { flameArt, portraitValue } from "@secondfire/core";
import { GroupAvatar } from "@secondfire/ui-web";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { bot, endWindow, startWindow } from "./look.test-support";

afterEach(endWindow);

it("uses the first two members, keeping an uploaded photo and the other member's expression", () => {
  startWindow();
  const photo = "/api/v1/bot-avatars/office/assistant/0123456789abcdef0123456789abcdef";
  const members = [
    bot("first", "Agenda", { color: photo }),
    bot("second", "Posta"),
    bot("last", "HR"),
  ];
  const roster = new Map(
    members.map((member) => [
      member.id,
      {
        source: member.color,
        value: portraitValue(member),
        status: "idle",
        paused: member.id === "second",
      },
    ]),
  );
  const html = renderToStaticMarkup(
    <Portraits value={roster}>
      <GroupAvatar members={members.map((member) => ({ ...member, botId: member.id }))} />
    </Portraits>,
  );
  const dom = new DOMParser().parseFromString(html, "text/html");
  expect(dom.querySelector("img")?.getAttribute("src")).toBe(photo);
  expect(dom.querySelectorAll("svg")).toHaveLength(1);
  const { body } = flameArt(roster.get("second")!.value, "second", 32);
  expect(dom.querySelector(`svg[data-gaze="paused"] path[d="${body}"]`)).toBeTruthy();
});
