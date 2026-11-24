// @vitest-environment jsdom

import type { KoalaMemoryWriterPreviewDto, KoalaMemoryWriterSwitchDto } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts ? parts.message : parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "it" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
  };
});
vi.mock("@rakazo/ui-web", () => ({
  Switch: ({
    checked,
    disabled,
    onCheckedChange,
    id,
  }: {
    checked: boolean;
    disabled?: boolean;
    onCheckedChange: (value: boolean) => void;
    id: string;
  }) => (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
  Button: ({
    children,
    disabled,
    onClick,
  }: {
    children: import("react").ReactNode;
    disabled?: boolean;
    onClick: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}));
type Preview = { preview: KoalaMemoryWriterPreviewDto | null };
const api = vi.hoisted(() => ({
  status: { data: undefined as KoalaMemoryWriterSwitchDto | undefined },
  preview: { data: undefined as Preview | undefined },
  set: vi.fn(),
  request: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { which: string }) => (options.which === "get" ? api.status : api.preview),
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaMemoryWriter: {
      get: { queryOptions: () => ({ which: "get" }), queryKey: () => ["writer"] },
      preview: { queryOptions: () => ({ which: "preview" }), queryKey: () => ["writer-preview"] },
    },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaMemoryWriter: { set: api.set, requestPreview: api.request } }),
}));

const { KoalaMemoryWriterSettings } = await import("./koala-memory-writer-settings");

const COUNTS = {
  documents: 14,
  agentDocuments: 6,
  chatDocuments: 7,
  companyDocuments: 1,
  lines: 128,
  kept: 109,
  merged: 12,
  superseded: 7,
  toConfirm: 3,
  paragraphs: 4,
  bytesBefore: 17764,
  bytesAfter: 15210,
  incomplete: 0,
  modelCalls: 21,
  model: "prova/modello",
};
const finished: KoalaMemoryWriterPreviewDto = {
  status: "finished",
  counts: COUNTS,
  error: null,
  createdAt: "2026-11-24T10:00:00.000Z",
  finishedAt: "2026-11-24T10:02:00.000Z",
};

const cleanups: (() => void)[] = [];
beforeEach(() => {
  api.set.mockReset();
  api.request.mockReset();
  api.setQueryData.mockReset();
  api.preview = { data: { preview: null } };
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(<KoalaMemoryWriterSettings />));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;
const button = (container: HTMLElement) => container.querySelector("button") as HTMLButtonElement;

it("shows nothing to who is not the owner or an administrator", async () => {
  api.status = { data: undefined };
  expect((await render()).textContent).toBe("");
  api.status = { data: { enabled: true, canManage: false, lentByMe: false } };
  expect((await render()).textContent).toBe("");
});

it("is off until a manager turns it on, and says plainly what it reads and with whose model", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  const container = await render();
  expect(box(container).checked).toBe(false);
  expect(container.textContent).toContain("(experimental)");
  expect(container.textContent).toContain("also the private ones of other people");
  expect(container.textContent).toContain("the model connected by the person who turns this on");
  expect(container.textContent).not.toContain("It is using your model.");
});

it("saves the change and says when the model in use is the reader's own", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  const saved = { enabled: true, canManage: true, lentByMe: true };
  api.set.mockResolvedValue(saved);
  const container = await render();
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["writer"], saved);
  api.status = { data: saved };
  expect((await render()).textContent).toContain("It is using your model.");
});

it("says so when the change is refused", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  api.set.mockRejectedValue(new Error("no"));
  const container = await render();
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Could not change the writer of the memory",
  );
});

it("asks for the count from the same screen, and waits while it runs", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  const running: Preview = {
    preview: {
      status: "running",
      counts: null,
      error: null,
      createdAt: finished.createdAt,
      finishedAt: null,
    },
  };
  api.request.mockResolvedValue(running);
  const container = await render();
  expect(button(container).disabled).toBe(false);
  await act(async () => button(container).click());
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(api.setQueryData).toHaveBeenCalledWith(["writer-preview"], running);
  api.preview = { data: running };
  const waiting = await render();
  expect(button(waiting).disabled).toBe(true);
  expect(waiting.textContent).toContain("Counting");
});

it("shows the count as numbers only, with no field to type in", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  api.preview = { data: { preview: finished } };
  const container = await render();
  const list = container.querySelector('[data-testid="koala-memory-writer-counts"]')!;
  const text = list.textContent ?? "";
  for (const expected of [
    "Documents read14",
    "Lines128",
    "Lines that stay109",
    "Duplicates merged12",
    "Outdated lines removed7",
    "Pairs to confirm3",
    "Model calls21",
  ])
    expect(text).toContain(expected);
  expect(text).toContain("17.764 → 15.210 byte");
  expect(text).not.toContain("Documents not finished");
  // Nothing to type: a switch and a button.
  expect(container.querySelectorAll("input:not([type=checkbox]), textarea, select")).toHaveLength(
    0,
  );
});

it("says when the count failed or had no model", async () => {
  api.status = { data: { enabled: false, canManage: true, lentByMe: false } };
  api.preview = {
    data: {
      preview: {
        ...finished,
        status: "failed",
        counts: null,
        error: "Il conteggio non è riuscito. Chiedilo di nuovo.",
      },
    },
  };
  expect((await render()).querySelector('[role="alert"]')?.textContent).toContain(
    "Chiedilo di nuovo",
  );
  api.preview = {
    data: { preview: { ...finished, counts: { ...COUNTS, model: null, incomplete: 2 } } },
  };
  const text = (await render()).textContent ?? "";
  expect(text).toContain("No model connected");
  expect(text).toContain("Documents not finished2");
});
