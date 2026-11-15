import { beforeEach, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => disk.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    disk.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    disk.delete(key);
  }),
}));
vi.mock("./ui-direction", () => ({ applyMobileUiDirection: vi.fn() }));
vi.mock("./live-notifications", () => ({ stopLiveNotifications: vi.fn(async () => undefined) }));
vi.mock("./network-cache", () => ({ clearNetworkCache: vi.fn() }));
vi.mock("./thread-feedback", () => ({ clearFailedSends: vi.fn() }));

import * as locale from "./i18n";

beforeEach(() => {
  disk.clear();
  locale.resetI18nForTests("it");
});

it("isolates two people and the same user identifier on different servers", async () => {
  await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
  await locale.setUiLocale("es");
  await locale.adoptAccountUiLocale(null, "bob", "https://one.test");
  expect(locale.getActiveUiLocale()).toBe("it");
  expect(locale.getExplicitUiLocale()).toBeNull();
  await locale.adoptAccountUiLocale(null, "alice", "https://two.test");
  expect(locale.getActiveUiLocale()).toBe("it");
  await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
  expect(locale.getActiveUiLocale()).toBe("es");
});

it("starts sign-in in Italian despite an old device-wide choice", async () => {
  disk.set("rakazo.uiLocale", "es");
  await locale.bootstrapI18n();
  expect(locale.getActiveUiLocale()).toBe("it");
  expect(locale.getExplicitUiLocale()).toBeNull();
});

it("adopts the server language before an older choice on this device", async () => {
  await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
  await locale.setUiLocale("es");
  locale.resetI18nForTests("it");
  await locale.adoptAccountUiLocale("de", "alice", "https://one.test");
  expect(locale.getActiveUiLocale()).toBe("de");
  expect(locale.getExplicitUiLocale()).toBeNull();
});

it.each([false, true])(
  "returns to Italian when the session ends, including expiry (%s)",
  async (expired) => {
    const { clearSessionToken } = await import("./session");
    await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
    await locale.setUiLocale("es");
    await clearSessionToken({ keepUnsent: expired });
    expect(locale.getActiveUiLocale()).toBe("it");
    expect(locale.getExplicitUiLocale()).toBeNull();
    await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
    expect(locale.getActiveUiLocale()).toBe("es");
  },
);

it("keeps a queued picker write with its original user after session expiry", async () => {
  const { setItemAsync } = await import("expo-secure-store");
  const { clearSessionToken } = await import("./session");
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(setItemAsync).mockImplementationOnce(async (key, value) => {
    await wait;
    disk.set(key, value);
  });
  await locale.adoptAccountUiLocale(null, "alice", "https://one.test");
  const pending = locale.setUiLocale("es");
  await vi.waitFor(() => expect(setItemAsync).toHaveBeenCalled());
  await clearSessionToken({ keepUnsent: true });
  await locale.adoptAccountUiLocale(null, "bob", "https://one.test");
  release();
  await pending;
  expect(locale.getActiveUiLocale()).toBe("it");
  expect(locale.getExplicitUiLocale()).toBeNull();
});
