import type { Bot } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { pendingModel } from "./secondfire-pending-model";

it("finds the model picked but not saved, and nothing where there is none to save", () => {
  const bot = { modelProvider: "acme", modelId: "acme-1", modelCredentialId: null } as Bot;
  const same = { provider: "acme", modelId: "acme-1" };
  const other = { provider: "other", modelId: "other-1", credentialId: "connection-1" };
  const shown = (selected: typeof same | null, editable = true) =>
    pendingModel(bot, { selected, thinkingLevel: "", editable });
  expect(shown(same)).toBeNull();
  expect(shown(other)).toEqual({
    modelProvider: "other",
    modelId: "other-1",
    modelCredentialId: "connection-1",
    thinkingLevel: null,
  });
  // Back to the account's default is a choice too.
  expect(shown(null)).toMatchObject({ modelProvider: null, modelId: null });
  expect(shown(other, false)).toBeNull();
});
