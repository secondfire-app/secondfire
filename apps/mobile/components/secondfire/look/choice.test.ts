import * as SecureStore from "expo-secure-store";
import { expect, it, vi } from "vitest";
import { changeChoice, phoneChoices, readChoices } from "./choice";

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

it("keeps the switch unavailable until it can preserve other accounts after unlocking", async () => {
  vi.mocked(SecureStore.getItemAsync)
    .mockRejectedValueOnce(new Error("locked"))
    .mockResolvedValueOnce(JSON.stringify(["other"]));
  expect((await phoneChoices.load()).ready).toBe(false);
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  const saved = await phoneChoices.load();
  expect(saved.ready).toBe(true);
  await phoneChoices.set({ ...saved, keys: changeChoice(saved.keys, "here", true) });
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
    "secondfire.look.ios",
    JSON.stringify(["other", "here"]),
  );
});
