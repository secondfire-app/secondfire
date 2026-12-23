import { expect, it } from "vitest";
import { grantedLocalCatalogModels } from "./secondfire-routine-models";

const local = { provider: "local", id: "cedro", placeholder: false, label: "Cedro" };
const placeholder = {
  provider: "local",
  id: "local-placeholder",
  placeholder: true,
  label: "Local",
};
const personal = { provider: "anthropic", id: "claude", label: "Claude" };

it("adds a granted company model that a connection-only routine list omitted", () => {
  const connected = [{ provider: "anthropic", id: "claude" }];
  expect(grantedLocalCatalogModels(connected, [local, placeholder, personal])).toEqual([local]);
});

it("does not add a local model the routine list already has", () => {
  expect(grantedLocalCatalogModels([{ provider: "local", id: "cedro" }], [local])).toEqual([]);
});
