import { expect, it } from "vitest";
import { changeChoice, readChoices } from "./choice";

it("requires a choice on this server and account and cannot enable a signed-out session", () => {
  const here = JSON.stringify(["https://example.test", "one"]);
  const second = JSON.stringify(["https://example.test", "two"]);
  const another = JSON.stringify(["https://example.invalid", "one"]);
  const saved = changeChoice(readChoices(null), here, true);
  expect(changeChoice(saved, "", true)).toBe(saved);
  expect(saved).not.toContain(another);
  expect(saved).not.toContain(second);
  const loaded = readChoices(JSON.stringify(changeChoice(saved, second, true)));
  expect(changeChoice(loaded, here, false)).toEqual([second]);
  expect(readChoices(JSON.stringify([here, {}]))).toEqual([]);
  expect(readChoices("unreadable")).toEqual([]);
});
