import { expect, vi } from "vitest";

export async function dropCallDuringLookup(call: {
  session: { hear(text: string): void; emit(event: { type: "delegation"; callId: string }): void };
  client: { terminate(): void };
  newestRun(count: number): Promise<{ id: string }>;
  chat(): Promise<string[]>;
  finish(id: string, text: string): Promise<void>;
  runs(): Promise<unknown[]>;
}) {
  call.session.hear("Nuovi lead?");
  call.session.emit({ type: "delegation", callId: "check" });
  call.client.terminate();
  const run = await call.newestRun(1);
  await vi.waitFor(async () =>
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "bot: voice_call"]),
  );
  await call.finish(run.id, "Due.");
  expect(await call.runs()).toHaveLength(1);
  expect(await call.chat()).toEqual(["user: Nuovi lead?", "bot: voice_call", "bot: Due."]);
}
