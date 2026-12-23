import { afterEach, describe, expect, it, vi } from "vitest";

const updates = vi.hoisted(() => ({
  isEnabled: true,
  createdAt: new Date("2026-12-19T10:00:00Z") as Date | null,
  checkForUpdateAsync: vi.fn<
    () => Promise<{ isAvailable: boolean; isRollBackToEmbedded?: boolean }>
  >(async () => ({ isAvailable: false, isRollBackToEmbedded: false })),
  fetchUpdateAsync: vi.fn<() => Promise<{ isNew: boolean; isRollBackToEmbedded?: boolean }>>(
    async () => ({ isNew: true, isRollBackToEmbedded: false }),
  ),
  reloadAsync: vi.fn<() => Promise<void>>(async () => {}),
}));

const rn = vi.hoisted(() => ({
  Alert: { alert: vi.fn() },
  AppState: { currentState: "active", addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  Linking: { openURL: vi.fn(async () => true) },
  Platform: { OS: "ios" },
}));

vi.mock("expo-updates", () => updates);
vi.mock("react-native", () => rn);
vi.mock("./api", () => ({ configureClientBuild: vi.fn() }));

import {
  checkForManualUpdate,
  isSignatureFailure,
  restartForManualUpdate,
  showManualUpdateControl,
} from "./secondfire-mobile-update";

const originalSecondfirePilot = process.env.EXPO_PUBLIC_SECONDFIRE_PILOT;
const originalPilot = process.env.EXPO_PUBLIC_KOALA_PILOT;

afterEach(() => {
  rn.Platform.OS = "ios";
  updates.isEnabled = true;
  updates.checkForUpdateAsync
    .mockReset()
    .mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: false });
  updates.fetchUpdateAsync
    .mockReset()
    .mockResolvedValue({ isNew: true, isRollBackToEmbedded: false });
  updates.reloadAsync.mockReset().mockResolvedValue(undefined);
  if (originalSecondfirePilot === undefined) delete process.env.EXPO_PUBLIC_SECONDFIRE_PILOT;
  else process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = originalSecondfirePilot;
  if (originalPilot === undefined) delete process.env.EXPO_PUBLIC_KOALA_PILOT;
  else process.env.EXPO_PUBLIC_KOALA_PILOT = originalPilot;
  vi.clearAllMocks();
});

describe("secondfire manual mobile updates", () => {
  it("shows the update control only on pilot iOS builds with expo-updates enabled", () => {
    delete process.env.EXPO_PUBLIC_SECONDFIRE_PILOT;
    process.env.EXPO_PUBLIC_KOALA_PILOT = "1";
    rn.Platform.OS = "ios";
    updates.isEnabled = true;
    expect(showManualUpdateControl()).toBe(true);

    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "0";
    expect(showManualUpdateControl()).toBe(false);

    delete process.env.EXPO_PUBLIC_SECONDFIRE_PILOT;
    updates.isEnabled = false;
    expect(showManualUpdateControl()).toBe(false);
    updates.isEnabled = true;

    rn.Platform.OS = "android";
    expect(showManualUpdateControl()).toBe(false);

    rn.Platform.OS = "ios";
    delete process.env.EXPO_PUBLIC_KOALA_PILOT;
    expect(showManualUpdateControl()).toBe(false);

    process.env.EXPO_PUBLIC_SECONDFIRE_PILOT = "1";
    expect(showManualUpdateControl()).toBe(true);
  });

  it("reports up-to-date when no update is available", async () => {
    expect(await checkForManualUpdate()).toEqual({ status: "up-to-date" });
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("stages an available update without reloading until the user taps restart", async () => {
    updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true });
    expect(await checkForManualUpdate()).toEqual({ status: "ready" });
    expect(updates.fetchUpdateAsync).toHaveBeenCalledOnce();
    expect(updates.reloadAsync).not.toHaveBeenCalled();

    expect(await restartForManualUpdate()).toBe(true);
    expect(updates.reloadAsync).toHaveBeenCalledOnce();
  });

  it("stages a rollback directive as ready to restart", async () => {
    updates.checkForUpdateAsync.mockResolvedValueOnce({
      isAvailable: false,
      isRollBackToEmbedded: true,
    });
    updates.fetchUpdateAsync.mockResolvedValueOnce({
      isNew: false,
      isRollBackToEmbedded: true,
    });
    expect(await checkForManualUpdate()).toEqual({ status: "ready" });
  });

  it("treats disabled expo-updates as up-to-date without calling native APIs", async () => {
    updates.isEnabled = false;
    expect(await checkForManualUpdate()).toEqual({ status: "up-to-date" });
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it("classifies code-signing failures separately from network errors and keeps the current bundle", async () => {
    updates.checkForUpdateAsync.mockRejectedValueOnce(
      new Error("Code signing signature verification failed"),
    );
    expect(await checkForManualUpdate()).toEqual({ status: "error", reason: "signature" });
    expect(isSignatureFailure(new Error("Invalid certificate chain"))).toBe(true);

    updates.checkForUpdateAsync.mockRejectedValueOnce(new Error("Network request failed"));
    expect(await checkForManualUpdate()).toEqual({ status: "error", reason: "network" });
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("returns false when reload fails so the app stays on the current version", async () => {
    updates.reloadAsync.mockRejectedValueOnce(new Error("Reload failed"));
    expect(await restartForManualUpdate()).toBe(false);
  });
});
