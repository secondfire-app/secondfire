import { vi } from "vitest";

/** Existing executor fixtures start without personal chat preferences, as existing accounts do. */
export function withEmptyChatModelPreferences<T>(client: T): T {
  const target = client as T & { chatModelPreference?: unknown };
  target.chatModelPreference ??= { findFirst: vi.fn(async () => null) };
  return client;
}
