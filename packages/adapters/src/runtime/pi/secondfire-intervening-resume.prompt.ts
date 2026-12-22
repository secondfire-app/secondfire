/**
 * Short continuation prompt used when a checkpointed run resumes after another turn completed in
 * the same chat, so the model keeps the intervening reply in context without repeating work.
 */
export const INTERVENING_HISTORY_RESUME_PROMPT =
  "Continue from the messages above without repeating questions or actions already done.";
