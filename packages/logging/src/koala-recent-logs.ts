import { redactSensitiveText } from "./redaction.js";
import type { LogEvent, LogSink } from "./types.js";

/**
 * Koala fork, Johnny (20/11/2026): the last warnings and errors of this process that name a
 * company, kept in memory so Johnny can read the lines of one turn without access to the
 * server's console. Only a few safe fields are kept, each cut short; nothing is written to disk
 * and nothing leaves the process. A restart empties it.
 */
export type KoalaRecentLogLine = {
  at: string;
  level: string;
  service: string;
  message: string;
  runId?: string;
  error?: { name: string; code?: string; message: string };
};

const MAX_LINES = 2_000;
const MAX_TEXT = 300;
const KEPT_LEVELS = new Set(["warn", "error"]);

type Stored = KoalaRecentLogLine & { spaceId: string };
const lines: Stored[] = [];

function cut(value: unknown): string {
  const text = redactSensitiveText(typeof value === "string" ? value : String(value ?? ""));
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function koalaRecentLogSink(): LogSink {
  return {
    write(event: LogEvent) {
      if (!KEPT_LEVELS.has(event.level)) return;
      const spaceId = text(event["space.id"]);
      if (!spaceId) return;
      const runId = text(event["run.id"]);
      const error = event.error
        ? {
            name: cut(event.error.name),
            ...(event.error.code ? { code: cut(event.error.code) } : {}),
            message: cut(event.error.message),
          }
        : undefined;
      lines.push({
        at: event.timestamp,
        level: event.level,
        service: cut(event["service.name"]),
        message: cut(event.message),
        spaceId,
        ...(runId ? { runId } : {}),
        ...(error ? { error } : {}),
      });
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
    },
  };
}

/** The kept lines of one company, optionally of one turn, newest last. */
export function koalaRecentLogLines(filter: {
  spaceId: string;
  runId?: string;
  limit?: number;
}): KoalaRecentLogLine[] {
  const limit = Math.min(Math.max(filter.limit ?? 30, 1), 100);
  const matching = lines.filter(
    (line) => line.spaceId === filter.spaceId && (!filter.runId || line.runId === filter.runId),
  );
  return matching.slice(-limit).map(({ spaceId: _space, ...line }) => line);
}

/** Tests only. */
export function clearKoalaRecentLogLines() {
  lines.length = 0;
}
