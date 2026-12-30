/** What a voice model reads of a tool call that has no result of its own. */
export const TOOL_CALL_REPLIES = {
  failed:
    "This broke off, and it may have been done all the same. Say so, and do not repeat it unless they ask.",
  conflict:
    "Nothing was done: this call has the id of an earlier, different one. Make it again as a new call.",
} as const;
