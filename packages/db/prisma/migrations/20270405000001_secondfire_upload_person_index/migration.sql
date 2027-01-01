-- SECONDFIRE: upload-quota
-- Sole statement so the index can be built while attachment writes continue.
CREATE INDEX CONCURRENTLY "artifact_upload_parts_userId_idx" ON public.artifact_upload_parts ("userId");
