-- Run with psql -X as memory_owner while both services are stopped.
-- Supply -v tenant=UUID -v direction=forward (or reverse). Add -v apply=on to commit.
\set ON_ERROR_STOP on
\if :{?apply}
\else
  \set apply off
\endif
BEGIN;
SET LOCAL row_security = off;
CREATE TEMP TABLE label_change ON COMMIT DROP AS
SELECT :'tenant'::uuid AS tenant_id,
       CASE :'direction' WHEN 'forward' THEN 'koala-' WHEN 'reverse' THEN 'secondfire-' END AS source,
       CASE :'direction' WHEN 'forward' THEN 'secondfire-' WHEN 'reverse' THEN 'koala-' END AS destination,
       '(note$|note-scope:|note-bot:|team-learning$|entry$|rule$|sheet$)' AS suffix;
ALTER TABLE label_change ALTER COLUMN source SET NOT NULL;

-- Count families, not the bot identifiers inside labels.
CREATE TEMP VIEW label_counts AS
SELECT split_part(label, ':', 1) AS family, count(*) AS occurrences
FROM memory.document_revisions r JOIN label_change c USING (tenant_id),
     LATERAL unnest(r.labels) AS u(label)
WHERE label ~ ('^(' || c.source || '|' || c.destination || ')' || c.suffix)
GROUP BY 1 ORDER BY 1;
\echo Before
TABLE label_counts;

-- Only an import that could be undone before this operation may remain undoable.
CREATE TEMP TABLE aligned ON COMMIT DROP AS
SELECT g.tenant_id, g.import_key, g.document_id
FROM memory.document_import_generations g
JOIN label_change c USING (tenant_id)
JOIN memory.documents d ON (d.tenant_id,d.id)=(g.tenant_id,g.document_id)
WHERE g.change_generation = d.change_generation;

UPDATE memory.document_revisions r
SET labels = ARRAY(
  SELECT CASE WHEN label ~ ('^' || c.source || c.suffix)
              THEN regexp_replace(label, '^' || c.source, c.destination) ELSE label END
  FROM unnest(r.labels) WITH ORDINALITY AS u(label,n) ORDER BY n)
FROM label_change c
WHERE r.tenant_id = c.tenant_id AND EXISTS (
  SELECT FROM unnest(r.labels) AS u(label) WHERE label ~ ('^' || c.source || c.suffix)
);

UPDATE memory.document_import_generations g SET change_generation = d.change_generation
FROM memory.documents d, aligned a
WHERE (d.tenant_id,d.id)=(g.tenant_id,g.document_id)
  AND (a.tenant_id,a.import_key,a.document_id)=(g.tenant_id,g.import_key,g.document_id)
  AND g.change_generation <> d.change_generation;

\echo After
TABLE label_counts;
DROP VIEW label_counts;
\if :apply
  COMMIT;
\else
  ROLLBACK;
\endif
