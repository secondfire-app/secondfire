-- Koala fork: cover complete per-space indexes, including already read calls.
CREATE INDEX IF NOT EXISTS koala_person_calls_space_thread_idx
  ON koala_person_calls ("spaceId", "threadId");
