-- Koala fork: idempotent backfill of existing agents and historical names proven by receipts.
BEGIN;
INSERT INTO koala_access_memory_folders ("spaceId",folder,"agentKey","botId")
  SELECT "spaceId",lower(normalize(name,NFC)),id,id FROM bots WHERE name<>''
  ON CONFLICT DO NOTHING;
-- A receipt can concern company memory. Only its own matching first folder proves an agent folder.
INSERT INTO koala_access_memory_folders ("spaceId",folder,"agentKey","botId")
  SELECT r."spaceId",lower(normalize(r."botName",NFC)),r."botId",b.id
  FROM koala_memory_receipts r LEFT JOIN bots b ON b.id=r."botId" AND b."spaceId"=r."spaceId"
  WHERE r."botId" IS NOT NULL AND r."botName"<>''
    AND lower(normalize(split_part(r.path,'/',1),NFC))=lower(normalize(r."botName",NFC))
  ON CONFLICT DO NOTHING;
COMMIT;
