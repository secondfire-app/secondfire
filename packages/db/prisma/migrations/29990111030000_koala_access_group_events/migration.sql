-- Koala fork: upstream group-only events use threadId as their neutral botId (there is no FK).
-- An actual agent event still requires both its agent and the entire chat to be visible.
BEGIN;
DROP POLICY IF EXISTS koala_access_visibility ON events;
CREATE POLICY koala_access_visibility ON events AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (
    (SELECT koala_can_see_thread("threadId")) AND (
      (SELECT koala_can_see_bot("botId")) OR (
        "botId"="threadId" AND "runId" IS NULL
        AND EXISTS (SELECT 1 FROM threads t WHERE t.id=events."threadId" AND t."groupId" IS NOT NULL)
      )
    )
  )
);
COMMIT;
