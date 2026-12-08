-- Build without blocking chat writes. The predicate matches pilotThreadVoiceFields.
-- Keep this as the only statement so it runs outside an implicit transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_thread_voice_candidates_idx
  ON messages ("threadId") INCLUDE (id)
  WHERE blocks @? '$[*].artifactId'
    OR "replyToMessageId" IS NOT NULL
    OR "replyQuotes" <> '[]'::jsonb;
