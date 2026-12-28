import { deferred } from "@secondfire/core/test-async";
import { expect, it } from "vitest";
import { createMotionPreference } from "./secondfire-reduced-motion";

it("shares the current OS setting and ignores a late initial read after a change", async () => {
  const initial = deferred<boolean>();
  const callbacks = new Set<(value: boolean) => void>();
  const preference = createMotionPreference(() => ({
    isReduceMotionEnabled: () => initial.promise,
    addEventListener(_, callback) {
      callbacks.add(callback);
      return { remove: () => callbacks.delete(callback) };
    },
  }));
  expect(preference.snapshot()).toBeUndefined();
  const first: (boolean | undefined)[] = [];
  const second: (boolean | undefined)[] = [];
  const leave = preference.subscribe(() => first.push(preference.snapshot()));
  const finish = preference.subscribe(() => second.push(preference.snapshot()));
  expect(callbacks.size).toBe(1);
  for (const change of callbacks) change(false);
  leave();
  for (const change of callbacks) change(true);
  initial.resolve(false);
  await initial.promise;
  expect(preference.snapshot()).toBe(true);
  expect(first).toEqual([false]);
  expect(second).toEqual([false, true]);
  finish();
  expect(callbacks.size).toBe(0);
  const close = preference.subscribe(() => first.push(preference.snapshot()));
  await initial.promise;
  expect(preference.snapshot()).toBe(false);
  close();
});
