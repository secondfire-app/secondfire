-- Build without blocking chat writes. The predicate matches pilotThreadVoiceFields.
CREATE INDEX CONCURRENTLY koala_thread_voice_candidates_idx
  ON messages ("threadId") INCLUDE (id)
  WHERE blocks @? '$[*].artifactId'
    OR "replyToMessageId" IS NOT NULL
    OR "replyQuotes" <> '[]'::jsonb;
