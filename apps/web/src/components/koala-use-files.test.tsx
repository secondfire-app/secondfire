// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  files: vi.fn(),
  readFile: vi.fn(),
  downloadFile: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock("../lib/query/space-rpc", () => {
  const rpc = { computer: mocks };
  return { useSpaceRpc: () => rpc };
});
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return { Trans: ({ children }: { children: ReactNode }) => children, useLingui: () => ({ t }) };
});
vi.mock("@rakazo/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  Dialog: ({ children }: { children: ReactNode }) => children,
  DialogContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));

import { KoalaUseFilesControl } from "./koala-use-files";

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function render(shared = true) {
  await act(async () =>
    root.render(<KoalaUseFilesControl botId="bot" shared={shared} running hasControl />),
  );
}
async function click(text: string) {
  const button = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes(text),
  );
  if (!button) throw new Error(`Missing ${text}`);
  await act(async () => button.click());
}
it("adds nothing for a one-person company", async () => {
  await render(false);
  expect(container.textContent).toBe("");
  expect(mocks.files).not.toHaveBeenCalled();
});
it("shows the authorized chat name and uses its opaque path only for requests", async () => {
  mocks.files
    .mockResolvedValueOnce([
      {
        path: "@chats/opaque",
        name: "A customer draft",
        chatTitle: "A customer draft",
        kind: "dir",
        size: 0,
      },
    ])
    .mockResolvedValueOnce([{ path: "@chats/opaque/draft.txt", kind: "file", size: 10 }]);
  await render();
  await click("Files");
  expect(container.textContent).toContain("A customer draft");
  expect(container.textContent).not.toContain("opaque");
  await click("A customer draft");
  expect(mocks.files).toHaveBeenLastCalledWith({ botId: "bot", path: "@chats/opaque" });
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.filter((button) => button.className.includes("min-h-11")).length).toBeGreaterThan(
    2,
  );
});
it("discards a stale preview when access changes and renders the missing result", async () => {
  mocks.files.mockResolvedValue([{ path: "draft.txt", kind: "file", size: 10 }]);
  let answer!: (value: unknown) => void;
  mocks.readFile.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await render();
  await click("Files");
  await click("draft.txt");
  mocks.files.mockRejectedValue(new Error("File not found"));
  await act(async () => {
    window.dispatchEvent(new Event("koala-access:changed"));
  });
  await act(async () => answer({ content: "Revoked private content" }));
  expect(container.textContent).not.toContain("Revoked private content");
  expect(container.textContent).toContain("File not found");
});
