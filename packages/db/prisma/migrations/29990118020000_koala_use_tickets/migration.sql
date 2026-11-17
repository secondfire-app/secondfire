-- Koala fork: tickets and comments each retain their conversation origin.
BEGIN;
DROP POLICY IF EXISTS koala_use_visibility ON tickets;
CREATE POLICY koala_use_visibility ON tickets AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_use_hidden_items('ticket',NULLIF(current_setting('app.space_id',true),''))));
DROP POLICY IF EXISTS koala_use_visibility ON ticket_comments;
CREATE POLICY koala_use_visibility ON ticket_comments AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (
    id NOT IN (SELECT koala_use_hidden_items('comment',NULLIF(current_setting('app.space_id',true),'')))
    AND "ticketId" NOT IN (SELECT koala_use_hidden_items('ticket',NULLIF(current_setting('app.space_id',true),'')))));
CREATE OR REPLACE FUNCTION koala_use_delete_ticket_origin() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.koala_use_origins WHERE kind=TG_ARGV[0] AND "itemId"=OLD.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_ticket_origin ON tickets;
CREATE TRIGGER koala_use_delete_ticket_origin AFTER DELETE ON tickets
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_ticket_origin('ticket');
DROP TRIGGER IF EXISTS koala_use_delete_comment_origin ON ticket_comments;
CREATE TRIGGER koala_use_delete_comment_origin AFTER DELETE ON ticket_comments
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_ticket_origin('comment');
CREATE OR REPLACE FUNCTION koala_use_delete_thread_tickets() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.ticket_comments WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='comment' AND "sourceThreadId"=OLD.id AND "chatScoped");
  DELETE FROM public.tickets WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='ticket' AND "sourceThreadId"=OLD.id AND "chatScoped");
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_thread_tickets ON threads;
CREATE TRIGGER koala_use_delete_thread_tickets BEFORE DELETE ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_thread_tickets();
REVOKE ALL ON FUNCTION koala_use_delete_ticket_origin(),koala_use_delete_thread_tickets() FROM PUBLIC;
COMMIT;
