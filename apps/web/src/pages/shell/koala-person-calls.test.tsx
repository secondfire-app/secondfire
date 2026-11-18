// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MentionPicker } from "./composer/composer-parts";
import { PersonCallIndicator, PersonCallText } from "./koala-person-call-view";
import { PersonMentionAvatar } from "./koala-person-calls";

it("highlights saved occurrences, distinguishing people and an agent with identical names", () => {
  const html = renderToStaticMarkup(
    <PersonCallText
      text="@Ada @Ada @Ada"
      meId="second"
      calls={[
        { userId: "first", ranges: [{ start: 0, end: 4 }] },
        { userId: "second", ranges: [{ start: 5, end: 9 }] },
      ]}
    />,
  );
  const node = document.createElement("div");
  node.innerHTML = html;
  expect(node.querySelectorAll("[data-person-call]")).toHaveLength(2);
  expect(node.querySelector('[data-person-call="second"]')?.getAttribute("data-call-self")).toBe(
    "true",
  );
  expect(node.textContent).toBe("@Ada @Ada @Ada");
});
it("keeps a called person in the bubble's own text colour so the name stays legible", () => {
  const node = document.createElement("div");
  node.innerHTML = renderToStaticMarkup(
    <PersonCallText
      calls={[
        { userId: "first", ranges: [{ start: 0, end: 5 }] },
        { userId: "second", ranges: [{ start: 6, end: 11 }] },
      ]}
      meId="first"
      text="@Luca @Anna ciao"
    />,
  );
  for (const call of node.querySelectorAll("[data-person-call]")) {
    expect(call.className).toContain("text-inherit");
    expect(call.className).not.toContain("text-foreground");
    expect(call.className).not.toContain("bg-primary");
  }
});

it("shows the call marker only while the chat and call are unread", () => {
  expect(renderToStaticMarkup(<PersonCallIndicator unread hasCall />)).toContain("@");
  expect(renderToStaticMarkup(<PersonCallIndicator unread={false} hasCall />)).toBe("");
  expect(renderToStaticMarkup(<PersonCallIndicator unread hasCall={false} />)).toBe("");
});
it("uses equal person rows without a section heading and renders a member image", () => {
  const html = renderToStaticMarkup(
    <MentionPicker
      listboxId="people"
      options={[
        { kind: "bot", id: "a", name: "Agent" },
        { kind: "user", id: "u", name: "Ada", subtitle: "Persona", image: "/ada.png" },
      ]}
      activeIndex={1}
      onPick={() => {}}
      onHighlight={() => {}}
    />,
  );
  expect(html).not.toContain("Persone");
  expect(html).toContain("Persona");
  expect(html).toContain("/ada.png");
});

it("uses a 16px inverse-color call badge with 10px semibold text", () => {
  const html = renderToStaticMarkup(<PersonCallIndicator unread hasCall badge />);
  const node = document.createElement("div");
  node.innerHTML = html;
  const classes = node.firstElementChild!.classList;
  for (const value of [
    "size-4",
    "bg-foreground",
    "text-background",
    "text-[10px]",
    "font-semibold",
  ])
    expect(classes.contains(value)).toBe(true);
});
it("uses the same neutral initial circle for every person without an image", () => {
  const nodes = ["Ada", "Giorgio"].map((name) => {
    const node = document.createElement("div");
    node.innerHTML = renderToStaticMarkup(
      <PersonMentionAvatar mention={{ kind: "user", id: name, name }} size={24} />,
    );
    return node.firstElementChild as HTMLElement;
  });
  expect(nodes.map((node) => node.textContent)).toEqual(["A", "G"]);
  expect(nodes[0]!.className).toBe(nodes[1]!.className);
  for (const node of nodes) {
    expect(node.classList.contains("bg-accent")).toBe(true);
    expect(node.style.backgroundColor).toBe("");
  }
});
it("uses the product group symbol and keeps initials only for people", () => {
  const node = document.createElement("div");
  node.innerHTML = renderToStaticMarkup(
    <MentionPicker
      listboxId="calls"
      options={[
        { kind: "group", id: "group", name: "Group" },
        { kind: "user", id: "person", name: "Giulia" },
      ]}
      activeIndex={0}
      onPick={() => {}}
      onHighlight={() => {}}
    />,
  );
  const options = node.querySelectorAll('[role="option"]');
  expect(options[0]?.querySelector(".rakazo-group-avatar svg")).not.toBeNull();
  expect(options[1]?.querySelector(".rounded-full")?.textContent).toBe("G");
});
it("uses email only for names shared by two people, not an agent", async () => {
  const { personMentionSubtitles } = await import("./koala-composer-mentions");
  const options = personMentionSubtitles(
    [
      { kind: "bot", id: "bot", name: "Ada", subtitle: "Bot" },
      { kind: "user", id: "ada", name: "Ada", subtitle: "ada@koala.test" },
      { kind: "user", id: "gio-1", name: "Giorgio", subtitle: "giorgio.uno@koala.test" },
      { kind: "user", id: "gio-2", name: "Giorgio", subtitle: "giorgio.due@koala.test" },
    ],
    "Persona",
  );
  expect(options.map((option) => option.subtitle)).toEqual([
    "Bot",
    "Persona",
    "giorgio.uno@koala.test",
    "giorgio.due@koala.test",
  ]);
});
