// @vitest-environment ctrl-dom
import { Toaster } from "@secondfire/ui-web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest"; // SECONDFIRE: brand
import { recordMessageSent } from "./github-star-prompt";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  // SECONDFIRE: brand
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Toaster />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("never asks for a star when the pilot flag is off", async () => {
  // SECONDFIRE: brand
  expect(import.meta.env.SECONDFIRE_PILOT).toBeFalsy();
  for (let i = 0; i < 6; i++) await act(async () => recordMessageSent());
  expect(document.querySelector('[aria-label="Star on GitHub"]')).toBeNull();
});
