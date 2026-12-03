import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { BUILTIN_TOOL_NAMES } from "@rakazo/contracts";
import { messages as italian } from "@rakazo/i18n/locales/it/messages.po";
import { afterEach, expect, it } from "vitest";
import { koalaToolLabel } from "./koala-tool-labels";

afterEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
});

it("keeps the original's wording in English, also for a tool it does not know", () => {
  i18n.load("en", {});
  i18n.activate("en");
  expect(koalaToolLabel("save_shared_memory")).toBe("Save shared memory");
  expect(koalaToolLabel("remember")).toBe("Remember");
  expect(koalaToolLabel("tool_from_a_newer_server")).toBe("Tool from a newer server");
  // A name that is also a property of every object is still only a name.
  expect(koalaToolLabel("constructor")).toBe("Constructor");
});

it("names every built-in tool in Italian", () => {
  const english = BUILTIN_TOOL_NAMES.map((name) => [name, koalaToolLabel(name)] as const);
  i18n.load("it", italian as Messages);
  i18n.activate("it");
  expect(koalaToolLabel("remember")).toBe("Ricordare");
  expect(koalaToolLabel("installation_propose")).toBe("Proporre un’installazione");
  expect(koalaToolLabel("save_shared_memory")).toBe("Salvare nella memoria condivisa");
  // None is left as the English technical name.
  expect(english.filter(([name, label]) => koalaToolLabel(name) === label)).toEqual([]);
});
