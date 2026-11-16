-- Koala fork: an interrupted concurrent build can leave an index that IF NOT EXISTS skips.
DO $$ DECLARE entry RECORD;
BEGIN
  FOR entry IN SELECT c.oid::regclass AS name FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE c.relnamespace='public'::regnamespace AND NOT i.indisvalid
      AND c.relname IN ('threads_primaryBotId_key','koala_chats_primary_bot_key','threads_botId_idx')
  LOOP EXECUTE format('REINDEX INDEX %s',entry.name); END LOOP;
END $$;
