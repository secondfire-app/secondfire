// @vitest-environment jsdom
import type { ComponentProps, PropsWithChildren } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConsultantConversationChoice, useConversationSelection } from "./ConsultantConversations";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  DropdownMenu: ({ children }: PropsWithChildren) => <div>{children}</div>,
  DropdownMenuTrigger: (props: ComponentProps<"button">) => <button type="button" {...props} />,
  DropdownMenuContent: ({ children }: PropsWithChildren) => <div role="menu">{children}</div>,
  DropdownMenuItem: ({ children, onClick }: ComponentProps<"button">) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));
afterEach(() => document.body.replaceChildren());
const people = [
  { consultantId: "a", name: "Giulia Ferri", unread: false },
  { consultantId: "b", name: "Paolo Conti", unread: true },
  { consultantId: "c", name: "Anna Rossi", unread: true },
  { consultantId: "d", name: "Luca Bianchi", unread: false },
];
function Probe({ rows = people.slice(0, 2), initial }: { rows?: typeof people; initial?: string }) {
  const [selected, choose] = useConversationSelection(rows, initial);
  return (
    <>
      <output>{selected?.name}</output>
      <ConsultantConversationChoice people={rows} selected={selected!} onSelect={choose} />
    </>
  );
}
it("selects the first unread conversation and keeps it after its unread marker clears", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe />));
  expect(document.querySelector("output")?.textContent).toBe("Paolo Conti");
  expect(document.querySelectorAll("fieldset button")).toHaveLength(2);
  expect(document.querySelectorAll('[aria-label="Unread questions"]')).toHaveLength(1);
  await act(async () =>
    root.render(
      <Probe rows={people.slice(0, 3).map((p) => ({ ...p, unread: p.consultantId === "c" }))} />,
    ),
  );
  expect(document.querySelector("output")?.textContent).toBe("Paolo Conti");
  await act(async () => (document.querySelector("fieldset button") as HTMLButtonElement).click());
  expect(document.querySelector("output")?.textContent).toBe("Giulia Ferri");
  await act(async () => root.unmount());
});
it("uses an explicit conversation link and falls back when that share disappears", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe rows={people.slice(0, 3)} initial="a" />));
  expect(document.querySelector("output")?.textContent).toBe("Giulia Ferri");
  await act(async () => root.render(<Probe rows={people.slice(1, 3)} initial="a" />));
  expect(document.querySelector("output")?.textContent).toBe("Paolo Conti");
  await act(async () => root.unmount());
});
it("hides the choice for one consultant and uses the first when nobody is unread", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe rows={people.slice(0, 1)} />));
  expect(document.querySelector("output")?.textContent).toBe("Giulia Ferri");
  expect(document.querySelector("button")).toBeNull();
  await act(async () => root.unmount());
});
it("uses a dropdown above three consultants with names and unread markers", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Probe rows={people} />));
  expect(document.querySelector("fieldset")).toBeNull();
  const menu = document.querySelector('[role="menu"]')!;
  for (const person of people) expect(menu.textContent).toContain(person.name);
  expect(menu.querySelectorAll('[aria-label="Unread questions"]')).toHaveLength(2);
  await act(async () => (menu.querySelectorAll("button")[3] as HTMLButtonElement).click());
  expect(document.querySelector("output")?.textContent).toBe("Luca Bianchi");
  await act(async () => root.unmount());
});
