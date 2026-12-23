BEGIN;

CREATE TABLE koala_pilot_memory_entries (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sheet', 'rule')),
  exception_of uuid,
  UNIQUE (space_id, id),
  FOREIGN KEY (space_id, exception_of) REFERENCES koala_pilot_memory_entries(space_id, id),
  CHECK (exception_of IS NULL OR (kind = 'rule' AND exception_of <> id))
);

CREATE TABLE koala_pilot_memory_revisions (
  id uuid PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES koala_pilot_memory_entries(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  title text NOT NULL,
  body text NOT NULL,
  state text NOT NULL CHECK (state IN ('active', 'review', 'archived')),
  editor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entry_id, revision)
);

CREATE TABLE koala_pilot_memory_settings (
  space_id text PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  writer boolean NOT NULL DEFAULT false,
  keeper boolean NOT NULL DEFAULT false
);

CREATE TABLE koala_pilot_memory_receipts (
  message_id uuid PRIMARY KEY REFERENCES koala_pilot_chat_messages(id) ON DELETE CASCADE,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  revision_id uuid UNIQUE REFERENCES koala_pilot_memory_revisions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX koala_pilot_memory_receipts_space ON koala_pilot_memory_receipts(space_id, created_at);

ALTER TABLE koala_pilot_memory_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_entries_read ON koala_pilot_memory_entries FOR SELECT
  USING (koala_pilot_insider(space_id) AND (exception_of IS NULL OR author_id = koala_pilot_actor_user()));
CREATE POLICY koala_memory_entries_add ON koala_pilot_memory_entries FOR INSERT
  WITH CHECK (koala_pilot_insider(space_id) AND author_id = koala_pilot_actor_user());

ALTER TABLE koala_pilot_memory_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_revisions_read ON koala_pilot_memory_revisions FOR SELECT
  USING (EXISTS (SELECT 1 FROM koala_pilot_memory_entries e WHERE e.id = entry_id));
CREATE POLICY koala_memory_revisions_add ON koala_pilot_memory_revisions FOR INSERT
  WITH CHECK (editor_id = koala_pilot_actor_user() AND EXISTS (
    SELECT 1 FROM koala_pilot_memory_entries e
    WHERE e.id = entry_id AND (e.author_id = editor_id OR koala_pilot_manages(e.space_id))
  ));

ALTER TABLE koala_pilot_memory_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_settings_read ON koala_pilot_memory_settings FOR SELECT
  USING (koala_pilot_insider(space_id));
CREATE POLICY koala_memory_settings_manage ON koala_pilot_memory_settings
  USING (koala_pilot_manages(space_id)) WITH CHECK (koala_pilot_manages(space_id));

ALTER TABLE koala_pilot_memory_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_receipts_read ON koala_pilot_memory_receipts FOR SELECT
  USING (koala_pilot_insider(space_id)
    AND (author_id = koala_pilot_actor_user() OR koala_pilot_manages(space_id))
    AND EXISTS (SELECT 1 FROM koala_pilot_chat_messages m WHERE m.id = message_id));
CREATE POLICY koala_memory_receipts_add ON koala_pilot_memory_receipts FOR INSERT
  WITH CHECK (
    author_id = koala_pilot_actor_user()
    AND EXISTS (SELECT 1 FROM koala_pilot_memory_settings s WHERE s.space_id = koala_pilot_memory_receipts.space_id AND s.writer)
    AND EXISTS (
      SELECT 1 FROM koala_pilot_chat_messages m JOIN koala_pilot_chats c ON c.id = m.chat_id
      WHERE m.id = message_id AND m.author_id = koala_pilot_memory_receipts.author_id
        AND c.space_id = koala_pilot_memory_receipts.space_id AND NOT c.practice
    )
    AND (revision_id IS NULL OR EXISTS (
      SELECT 1 FROM koala_pilot_memory_revisions r JOIN koala_pilot_memory_entries e ON e.id = r.entry_id
      WHERE r.id = revision_id AND r.revision = 1 AND e.kind = 'sheet'
        AND e.space_id = koala_pilot_memory_receipts.space_id
        AND e.author_id = koala_pilot_memory_receipts.author_id
    ))
  );

CREATE VIEW koala_pilot_memory_current WITH (security_invoker = true) AS
  SELECT e.*, r.id AS revision_id, r.revision, r.title, r.body, r.state, r.created_at
  FROM koala_pilot_memory_entries e
  JOIN LATERAL (
    SELECT * FROM koala_pilot_memory_revisions r WHERE r.entry_id = e.id
    ORDER BY r.revision DESC LIMIT 1
  ) r ON true;

GRANT SELECT ON koala_pilot_memory_current TO rakazo_app;

COMMIT;
