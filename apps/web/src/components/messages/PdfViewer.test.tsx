// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(), render: vi.fn() }));
vi.mock("../../lib/pages/koala-pdf-document", () => ({ openPdfDocument: mocks.open }));
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { PdfViewer } from "./PdfViewer";

function fakeDocument(numPages: number) {
  return {
    numPages,
    getPage: vi.fn(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
      render: mocks.render,
    })),
  };
}

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.open.mockReset();
  mocks.close.mockReset();
  mocks.render.mockReset().mockReturnValue({ promise: Promise.resolve(), cancel: vi.fn() });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("draws every page on a canvas instead of an iframe", async () => {
  const document = fakeDocument(2);
  mocks.open.mockReturnValue({ document: Promise.resolve(document), close: mocks.close });
  const bytes = new Uint8Array([37, 80, 68, 70]);
  await act(async () => root?.render(<PdfViewer bytes={bytes} title="relazione.pdf" />));
  await vi.waitFor(() => expect(container.querySelectorAll("canvas")).toHaveLength(2));
  expect(mocks.open).toHaveBeenCalledExactlyOnceWith(bytes);
  expect(container.querySelector("iframe")).toBeNull();
  expect(container.querySelector('[role="document"]')?.getAttribute("aria-label")).toBe(
    "relazione.pdf",
  );
  const labels = [...container.querySelectorAll("canvas")].map((canvas) =>
    canvas.getAttribute("aria-label"),
  );
  expect(labels).toEqual(["Page 1 of 2", "Page 2 of 2"]);
  await vi.waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(2));
  const { canvas, viewport } = mocks.render.mock.calls[0]![0];
  expect(canvas).toBe(container.querySelector("canvas"));
  // A page never asks for more than the phone canvas budget.
  expect(viewport.width * viewport.height).toBeLessThanOrEqual(4_000_000);
});

it("shows a loading state, then an error the person can read", async () => {
  const opening = deferred<never>();
  mocks.open.mockReturnValue({ document: opening.promise, close: mocks.close });
  await act(async () => root?.render(<PdfViewer bytes={new Uint8Array([1])} title="rotto.pdf" />));
  expect(container.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => opening.reject(new Error("Invalid PDF structure")));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Could not load this file.");
  expect(container.querySelector("canvas")).toBeNull();
});

it("frees the PDF worker when the preview closes, even while it is still opening", async () => {
  const opening = deferred<ReturnType<typeof fakeDocument>>();
  mocks.open.mockReturnValue({ document: opening.promise, close: mocks.close });
  await act(async () => root?.render(<PdfViewer bytes={new Uint8Array([1])} title="lento.pdf" />));
  await act(async () => root?.unmount());
  root = undefined;
  expect(mocks.close).toHaveBeenCalledTimes(1);
  await act(async () => opening.resolve(fakeDocument(1)));
  expect(mocks.render).not.toHaveBeenCalled();
});
