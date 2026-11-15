// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MentionPicker } from "./composer-parts";
import { PersonCallIndicator, PersonCallText } from "./koala-person-call-view";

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
it("shows the call marker only while the chat and call are unread", () => {
  expect(renderToStaticMarkup(<PersonCallIndicator unread hasCall />)).toContain("@");
  expect(renderToStaticMarkup(<PersonCallIndicator unread={false} hasCall />)).toBe("");
  expect(renderToStaticMarkup(<PersonCallIndicator unread hasCall={false} />)).toBe("");
});
it("labels the person group and renders a member image", () => {
  const html = renderToStaticMarkup(
    <MentionPicker
      listboxId="people"
      options={[
        { kind: "bot", id: "a", name: "Agent" },
        { kind: "user", id: "u", name: "Ada", image: "/ada.png" },
      ]}
      activeIndex={1}
      onPick={() => {}}
      onHighlight={() => {}}
    />,
  );
  expect(html).toContain("Persone");
  expect(html).toContain("/ada.png");
});
