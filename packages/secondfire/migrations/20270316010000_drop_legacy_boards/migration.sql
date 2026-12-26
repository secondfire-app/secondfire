-- deferred
-- One statement keeps verification and removal atomic. An explicit outer transaction
-- would also abort Prisma's attempt to record the original failure.
DO $check$
DECLARE
  pending text;
BEGIN
  SET LOCAL row_security = off;
  LOCK TABLE boards, tickets, ticket_comments IN ACCESS EXCLUSIVE MODE;
  LOCK TABLE collections, collection_records, collection_record_keys IN SHARE MODE;

  SELECT string_agg(t.id, ', ' ORDER BY t.id) INTO pending
  FROM tickets t JOIN boards b ON b.id = t."boardId"
  WHERE b."spaceId" <> t."spaceId" OR EXISTS (
    SELECT FROM ticket_comments c WHERE c."ticketId" = t.id AND c."spaceId" <> t."spaceId"
  ) OR NOT EXISTS (
    SELECT FROM collection_record_keys k
    JOIN collection_records r ON r.id = k."recordId" AND r."collectionId" = k."collectionId"
    JOIN collections l ON l.id = k."collectionId"
    WHERE k.kind = 'secondfire_board_ticket' AND k.value = t.id
      AND k."spaceId" = t."spaceId" AND r."spaceId" = t."spaceId" AND l."spaceId" = t."spaceId"
      AND l.kind = 'migrated_board' AND l."memberUserId" IS NULL
      AND k.id = 'board:' || md5(jsonb_build_array(
          t.id, b."ticketPrefix", t.number, t.title, t.status, t.priority, t.description,
          t."archivedAt", (
            SELECT jsonb_agg(jsonb_build_array(date_trunc('minute', c."createdAt"), c.body)
                             ORDER BY c."createdAt", c.id)
            FROM ticket_comments c WHERE c."ticketId" = t.id
          )
        )::text)
  );
  IF pending IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy boards have uncopied or changed tickets: %. Restart the current worker only with the site open. Follow docs/secondfire/update-and-return.md before retrying.', pending;
  END IF;

  DROP TABLE ticket_comments, tickets, boards;
END
$check$;
