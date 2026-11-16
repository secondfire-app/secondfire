-- Koala fork: a batch sharing one timestamp must not rewrite the same chat for every row.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_latest_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    UPDATE public.koala_chats SET "latestMessageAt"=NEW."createdAt" WHERE "threadId"=NEW."threadId"
      AND ("latestMessageAt" IS NULL OR "latestMessageAt"<NEW."createdAt");
  ELSE
    UPDATE public.koala_chats c SET "latestMessageAt"=(SELECT max(m."createdAt") FROM public.messages m WHERE m."threadId"=c."threadId")
    WHERE c."threadId"=OLD."threadId" AND c."latestMessageAt"<=OLD."createdAt";
    IF TG_OP='UPDATE' THEN
      UPDATE public.koala_chats SET "latestMessageAt"=NEW."createdAt" WHERE "threadId"=NEW."threadId"
        AND ("latestMessageAt" IS NULL OR "latestMessageAt"<NEW."createdAt");
    END IF;
  END IF;
  RETURN NULL;
END $$;
COMMIT;
