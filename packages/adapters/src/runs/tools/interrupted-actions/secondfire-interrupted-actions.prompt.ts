export type EarlierCall = { outcome: "completed" | "failed" | "unknown"; request: string };

export function earlierCallsNotice(toolName: string, calls: readonly EarlierCall[]): string {
  return [
    `This turn restarted after ${toolName} had already been called, so nothing was done now. Calls before the restart:`,
    ...calls.map(({ outcome, request }) => `- ${outcome}: ${request}`),
    `Do not repeat a completed call, even in other words. If an outcome is unknown, check the destination first. Call ${toolName} again only for what is still missing.`,
  ].join("\n");
}
