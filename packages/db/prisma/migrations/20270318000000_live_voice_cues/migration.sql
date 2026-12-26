-- Additive. A null clip reserves a paid attempt even across a crash.
CREATE TABLE pilot_voice_cues (
  "userId" text NOT NULL,
  credential text NOT NULL,
  variant text NOT NULL,
  attempts smallint NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  pcm text CHECK (length(pcm) BETWEEN 1 AND 256000),
  PRIMARY KEY (credential, variant),
  FOREIGN KEY (credential, "userId") REFERENCES user_voice_credentials(id, "userId") ON DELETE CASCADE
);
ALTER TABLE pilot_voice_cues ENABLE ROW LEVEL SECURITY;
CREATE POLICY pilot_voice_cues_owner ON pilot_voice_cues
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY pilot_voice_cues_system ON pilot_voice_cues USING ((SELECT app_rls_bypass()));
