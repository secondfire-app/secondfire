/**
 * Koala fork, memoria fase 5 (decisione del 19/11): an email with an attachment sent from a
 * practice is an important outcome. A tool that sends, replies or forwards mail, with a non-empty
 * argument for attachments or files. The same test as koala_attachment_email in the database.
 */
const EMPTY = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === false ||
  value === "" ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0);

export function koalaIsAttachmentEmail(toolName: string, args: unknown): boolean {
  const request = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const name = String(
    typeof request.toolName === "string" ? request.toolName : toolName,
  ).toLowerCase();
  if (!/(mail|gmail|outlook)/.test(name) || !/(send|reply|forward)/.test(name)) return false;
  const inner =
    request.args && typeof request.args === "object" && !Array.isArray(request.args)
      ? (request.args as Record<string, unknown>)
      : request.arguments &&
          typeof request.arguments === "object" &&
          !Array.isArray(request.arguments)
        ? (request.arguments as Record<string, unknown>)
        : request;
  return Object.entries(inner).some(([key, value]) => /(attach|file)/i.test(key) && !EMPTY(value));
}
