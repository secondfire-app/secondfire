-- One transaction including the foreign keys, tenant policies and privileges.
DO $$
BEGIN
  CREATE TABLE pilot_record_progress (
    operation_id uuid PRIMARY KEY,
    run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    fence integer NOT NULL,
    space_id text NOT NULL,
    user_id text NOT NULL,
    done integer NOT NULL,
    total integer NOT NULL,
    expires_at timestamptz NOT NULL,
    CHECK (0 < done AND done < total AND total <= 50),
    FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
  );
  CREATE INDEX record_progress_by_run ON pilot_record_progress (run_id);
  ALTER TABLE pilot_record_progress ENABLE ROW LEVEL SECURITY;
  ALTER TABLE pilot_record_progress FORCE ROW LEVEL SECURITY;
  CREATE POLICY record_progress_tenant ON pilot_record_progress
    USING (space_id = NULLIF(current_setting('app.space_id', true), '')
           AND user_id = NULLIF(current_setting('app.user_id', true), ''));
  CREATE POLICY record_progress_system ON pilot_record_progress
    USING ((SELECT app_rls_bypass()));
  GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_record_progress TO rakazo_app;
END
$$;
