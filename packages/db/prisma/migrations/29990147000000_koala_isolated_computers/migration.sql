-- Koala: keep the old disks and their snapshots intact. Old leases and jobs cannot open them.
BEGIN;
ALTER TABLE computers ADD COLUMN "koalaQuarantined" boolean NOT NULL DEFAULT false,
  ADD COLUMN "koalaBaseId" text REFERENCES computers(id) ON DELETE CASCADE,
  ADD COLUMN "koalaAudienceKey" text;
CREATE UNIQUE INDEX koala_computer_audience ON computers ("koalaBaseId","koalaAudienceKey");
CREATE TEMP TABLE koala_computer_replacements ON COMMIT DROP AS
  SELECT id AS original, gen_random_uuid()::text AS replacement,"scopeKey" AS scope FROM computers;
UPDATE computers c SET "koalaQuarantined"=true,"scopeKey"='koala-archive:'||c.id,
  "screenGeneration"="screenGeneration"+1,"controlLeaseId"=NULL,"controlLeaseExpiresAt"=NULL,
  "controlHolder"='none',"controlFence"="controlFence"+1;
INSERT INTO computers (id,"spaceId","userId",scope,"scopeKey","homeKey",kind,size,"updatedAt")
  SELECT r.replacement,c."spaceId",c."userId",c.scope,r.scope,'new-'||r.replacement,c.kind,c.size,clock_timestamp()
  FROM koala_computer_replacements r JOIN computers c ON c.id=r.original;
-- The migration owner holds the table lock until commit. No application session may
-- update an agent while its disk reference is rewritten. A rollback restores the trigger.
ALTER TABLE bots DISABLE TRIGGER koala_access_guard_bot_update;
UPDATE bots b SET "computerId"=r.replacement,"screenGeneration"="screenGeneration"+1
  FROM koala_computer_replacements r WHERE b."computerId"=r.original;
ALTER TABLE bots ENABLE TRIGGER koala_access_guard_bot_update;
ALTER TABLE computers ENABLE ROW LEVEL SECURITY;
-- computers already has the space/system policies from the original application.
CREATE POLICY koala_archive_disconnect ON computers AS RESTRICTIVE USING (NOT "koalaQuarantined")
  WITH CHECK (NOT "koalaQuarantined");
CREATE POLICY koala_archive_history ON computer_home_versions AS RESTRICTIVE FOR SELECT USING (
  EXISTS (SELECT 1 FROM computers c WHERE c.id="computerId" AND NOT c."koalaQuarantined"));
-- The cleanup worker needs only a yes/no answer; listing the archived disks stays impossible.
CREATE FUNCTION koala_retains_quarantined_machine(provider text,machine text,home text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.app_rls_bypass() AND EXISTS (SELECT 1 FROM public.computers c WHERE c."koalaQuarantined"
   AND ((c.kind=provider AND c."providerRef"=machine) OR c."homeKey"=home))
$$;
REVOKE ALL ON FUNCTION koala_retains_quarantined_machine(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_retains_quarantined_machine(text,text,text) TO rakazo_app;
COMMIT;
