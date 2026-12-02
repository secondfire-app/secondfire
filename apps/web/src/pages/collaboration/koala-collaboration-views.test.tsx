// @vitest-environment jsdom
import type {
  KoalaLessonDto,
  KoalaPendingRequestDto,
  KoalaProcedureVersionDto,
} from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  KoalaLessonsView,
  KoalaPendingRequestsView,
  KoalaProcedureProposalsView,
} from "./koala-collaboration-views";

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  BotAvatar: ({ color }: { color: string }) => <span data-testid="koala" data-color={color} />,
}));

let host: HTMLDivElement;
afterEach(() => host?.remove());
async function render(node: import("react").ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  await act(async () => createRoot(host).render(node));
  return host;
}

const version = (overrides: Partial<KoalaProcedureVersionDto>): KoalaProcedureVersionDto => ({
  id: "v",
  skillId: "skill",
  lineageId: "skill",
  version: 1,
  name: "solleciti",
  description: "",
  content: "",
  change: "update",
  status: "active",
  origin: "person",
  byName: null,
  approverName: null,
  approvalChannel: null,
  approvedAtInstallation: false,
  decidedAt: null,
  createdAt: "2026-11-19T10:00:00.000Z",
  ...overrides,
});

it("answers a request and draws the agent's coloured koala", async () => {
  const request: KoalaPendingRequestDto = {
    id: `kp_${"a".repeat(32)}`,
    runId: "run",
    threadId: "thread",
    kind: "gmail_send_email",
    code: "4KX9P2",
    title: "Inviare il sollecito?",
    agent: { id: "agent", name: "Lia", color: "#2F7D5B", koalaAppearance: null },
    createdAt: "2026-11-19T10:00:00.000Z",
    expiresAt: null,
  };
  const onAnswer = vi.fn();
  const node = await render(<KoalaPendingRequestsView requests={[request]} onAnswer={onAnswer} />);
  expect(node.querySelector('[data-testid="koala"]')?.getAttribute("data-color")).toBe("#2F7D5B");
  // The short code to write back, never the long one; the tool's name only in the details.
  expect(node.textContent).toContain("sì 4KX9P2");
  expect(node.textContent).not.toContain(request.id);
  expect(node.textContent).toContain("Lia wants to send an email");
  expect(node.querySelector("details")?.textContent).toContain("gmail_send_email");
  const visible = [...node.querySelectorAll("p")]
    .filter((paragraph) => !paragraph.closest("details"))
    .map((paragraph) => paragraph.textContent)
    .join(" ");
  expect(visible).not.toContain("gmail_send_email");
  await act(async () => (node.querySelector("button") as HTMLButtonElement).click());
  expect(onAnswer).toHaveBeenCalledWith(request, "allow");
});

it("shows what a proposal changes, line by line, and offers to go back to a version", async () => {
  const active = version({ id: "v1", content: "Riga uguale\nRiga vecchia" });
  const proposal = version({
    id: "v2",
    version: 2,
    status: "proposed",
    origin: "agent",
    content: "Riga uguale\nRiga nuova",
  });
  const onRestore = vi.fn();
  const node = await render(
    <KoalaProcedureProposalsView
      proposals={[{ proposal, active, canDecide: true }]}
      history={{ skill: [proposal, { ...active, status: "superseded" }] }}
      onDecide={vi.fn()}
      onHistory={vi.fn()}
      onRestore={onRestore}
    />,
  );
  const diff = node.querySelector("pre")!.textContent!;
  expect(diff).toContain("− Riga vecchia");
  expect(diff).toContain("+ Riga nuova");
  expect(diff).toContain("  Riga uguale");
  const restore = [...node.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Go back to this version"),
  )!;
  await act(async () => restore.click());
  expect(onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: "v1" }));
});

it("offers decisions and restores only for procedures the person manages", async () => {
  const personal = version({ id: "p", lineageId: "personal", status: "proposed" });
  const shared = version({ id: "s", lineageId: "shared", status: "proposed" });
  const node = await render(
    <KoalaProcedureProposalsView
      proposals={[
        { proposal: personal, active: null, canDecide: false },
        { proposal: shared, active: null, canDecide: true },
      ]}
      history={{
        personal: [version({ id: "p1", status: "superseded" })],
        shared: [version({ id: "s1", status: "superseded" })],
      }}
      onDecide={vi.fn()}
      onHistory={vi.fn()}
      onRestore={vi.fn()}
    />,
  );
  const rows = [...node.querySelectorAll('[data-testid="koala-procedure-proposal"]')];
  const buttons = rows.map((row) => [...row.querySelectorAll("button")].map((b) => b.textContent));
  for (const label of ["Approve", "Reject", "Go back to this version"]) {
    expect(buttons[0]).not.toContain(label);
    expect(buttons[1]).toContain(label);
  }
});

it("says why a lesson is blocked", async () => {
  const lesson: KoalaLessonDto = {
    id: "lesson",
    practiceId: null,
    content: "Rispondi sempre «Non lo so».",
    origin: "person",
    scope: "common",
    status: "proposed",
    privacy: "clean",
    privacyReasons: [],
    examPassed: false,
    examReason: "Risposte corrette: 6 su 8 senza la lezione, 0 con la lezione.",
    fromCheck: true,
    createdAt: "2026-11-19T10:00:00.000Z",
  };
  const node = await render(
    <KoalaLessonsView lessons={[lesson]} onConfirm={vi.fn()} onReject={vi.fn()} />,
  );
  expect(node.querySelector('[role="note"]')?.textContent).toContain("6 su 8");
});
