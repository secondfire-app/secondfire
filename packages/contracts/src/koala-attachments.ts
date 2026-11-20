/**
 * Koala fork, 20/11/2026: the agent reads and searches a chat attachment without a computer. The
 * tools work the same with or without a computer and reach only the run's own chat.
 */
export const KOALA_READ_ATTACHMENT_TOOL = "read_attachment";
export const KOALA_SEARCH_ATTACHMENT_TOOL = "search_attachment";
export const KOALA_ATTACHMENT_TOOL_NAMES = [
  KOALA_READ_ATTACHMENT_TOOL,
  KOALA_SEARCH_ATTACHMENT_TOOL,
] as const;
