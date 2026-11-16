-- Koala fork: ticket references obey the same visibility barrier as chat references.
BEGIN;
DROP POLICY IF EXISTS koala_access_visibility ON tickets;
CREATE POLICY koala_access_visibility ON tickets AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (
    ("assigneeBotId" IS NULL OR (SELECT koala_can_see_bot("assigneeBotId")))
    AND ("createdByBotId" IS NULL OR (SELECT koala_can_see_bot("createdByBotId")))
  )
);
DROP POLICY IF EXISTS koala_access_visibility ON ticket_comments;
CREATE POLICY koala_access_visibility ON ticket_comments AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (
    EXISTS (SELECT 1 FROM tickets t WHERE t.id="ticketId")
    AND ("authorBotId" IS NULL OR (SELECT koala_can_see_bot("authorBotId")))
  )
);
COMMIT;
