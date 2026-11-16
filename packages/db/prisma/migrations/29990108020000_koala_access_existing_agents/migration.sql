-- Koala fork: preserve existing access once. Replaying never grants access to later agents.
BEGIN;
DO $$ BEGIN
  INSERT INTO koala_access_installation (id) VALUES (true) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
      SELECT 'koala-existing-'||id,"spaceId",id,'everyone','full' FROM bots
      ON CONFLICT DO NOTHING;
  END IF;
END $$;
COMMIT;
