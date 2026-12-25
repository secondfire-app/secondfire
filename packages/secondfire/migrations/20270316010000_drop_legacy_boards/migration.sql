-- deferred
-- The schema container runs before the worker and cannot rely on its last exit status.
-- Keep proof and deletion in the same transaction, including during a direct deploy.
BEGIN;
SET LOCAL row_security = off;
LOCK TABLE boards, tickets, ticket_comments IN ACCESS EXCLUSIVE MODE;
LOCK TABLE collections, collection_records, collection_record_keys IN SHARE MODE;

DO $check$
BEGIN
  IF EXISTS (
    SELECT FROM tickets t JOIN boards b ON b.id = t."boardId"
    WHERE NOT EXISTS (
      SELECT FROM collection_record_keys k
      JOIN collection_records r ON r.id = k."recordId" AND r."collectionId" = k."collectionId"
      JOIN collections l ON l.id = k."collectionId"
      WHERE k.kind = 'secondfire_board_ticket' AND k.value = t.id
        AND k."spaceId" = t."spaceId" AND r."spaceId" = t."spaceId" AND l."spaceId" = t."spaceId"
        AND l.kind = 'migrated_board' AND l."memberUserId" IS NULL
        AND k.id = 'board:' || md5(jsonb_build_array(t, b, (
          SELECT jsonb_agg(c ORDER BY c.id) FROM ticket_comments c WHERE c."ticketId" = t.id
        ))::text)
    )
  ) THEN
    RAISE EXCEPTION 'Legacy boards have uncopied or changed tickets. Keep the tables and reconcile the worker copy.';
  END IF;
END
$check$;

DROP TABLE ticket_comments, tickets, boards;
COMMIT;
