ALTER TABLE koala_organization_memory_migrations
  ADD COLUMN import_keys text[],
  ADD COLUMN restart_import boolean NOT NULL DEFAULT false;
