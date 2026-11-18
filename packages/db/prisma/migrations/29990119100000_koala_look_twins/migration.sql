-- Koala fork: twins after the conversion of the old shapes (owner's rule of 17 November 2026).
-- Old shapes are converted when read; two agents of one company can then look the same.
-- This adds ONLY the key "fur":"medio" to the later twin (by creation time, then id), and only
-- when its color is allowed on medium fur. Ears, nose, color and every other column stay as
-- they are; twins whose color medium fur does not take stay equal; agents with a photo are
-- left out. Rows that already carry a fur are never changed, so running this again changes
-- nothing. It reads nothing outside the company (organization) of each agent.
-- Agents saved with the original's figure set are included: the fork draws them as koalas.
--
-- The agent guard (koala_access_guard_bot_update) refuses every change that does not come
-- from a company owner or administrator, and a migration has no such person. Only that
-- trigger is switched off, inside this transaction, by the table owner that runs the
-- migrations; it is switched back on before the commit, and a failure rolls both back.
BEGIN;
ALTER TABLE bots DISABLE TRIGGER koala_access_guard_bot_update;
WITH looks AS (
  SELECT
    b.id,
    s."organizationId" AS company,
    b."createdAt" AS created,
    b."koalaAppearance" ? 'fur' AS has_fur,
    CASE b."koalaAppearance" ->> 'ears'
      WHEN 'grandi' THEN 'ciuffo'
      WHEN 'punta' THEN 'piegate'
      WHEN 'basse' THEN 'piegate'
      WHEN 'piccole' THEN 'alte'
      ELSE b."koalaAppearance" ->> 'ears'
    END AS ears,
    CASE b."koalaAppearance" ->> 'nose'
      WHEN 'rombo' THEN 'classico'
      WHEN 'esagono' THEN 'classico'
      WHEN 'scudo' THEN 'triangolo'
      ELSE b."koalaAppearance" ->> 'nose'
    END AS nose,
    b."koalaAppearance" ->> 'fur' AS saved_fur,
    -- A color saved as its earlier value is shown as, and so counts as, its palette color.
    CASE lower(split_part(b.color, '::', 1))
      WHEN '#8b5cf6' THEN '#a97efe'
      WHEN '#10b981' THEN '#00c972'
      WHEN '#f97316' THEN '#ff781c'
      WHEN '#06b6d4' THEN '#1cc3b0'
      WHEN '#3b82f6' THEN '#2a92fe'
      WHEN '#eab308' THEN '#ffaf38'
      WHEN '#8d6e63' THEN '#a27952'
      WHEN '#ef4444' THEN '#ff3e51'
      WHEN '#ec4899' THEN '#ff5eb1'
      WHEN '#64748b' THEN '#94a3b8'
      ELSE lower(split_part(b.color, '::', 1))
    END AS tint
  FROM bots b
  JOIN spaces s ON s.id = b."spaceId"
  WHERE jsonb_typeof(b."koalaAppearance") = 'object'
    AND b."koalaAppearance" ->> 'ears' IN
      ('classiche', 'piegate', 'ciuffo', 'alte', 'grandi', 'punta', 'basse', 'piccole')
    AND b."koalaAppearance" ->> 'nose' IN
      ('classico', 'largo', 'lungo', 'triangolo', 'piccolo', 'rombo', 'esagono', 'scudo')
    AND b.color NOT LIKE 'data:image/%'
),
shown AS (
  -- Gray, green and aqua are not allowed on medium fur: there the fur is light.
  SELECT
    *,
    tint IN ('#94a3b8', '#00c972', '#1cc3b0') AS light_only,
    CASE
      WHEN saved_fur = 'medio' AND tint NOT IN ('#94a3b8', '#00c972', '#1cc3b0') THEN 'medio'
      ELSE 'chiaro'
    END AS fur
  FROM looks
),
placed AS (
  SELECT
    *,
    ROW_NUMBER() OVER (PARTITION BY company, ears, nose, fur, tint ORDER BY created, id) AS place
  FROM shown
),
later AS (
  SELECT
    *,
    ROW_NUMBER() OVER (PARTITION BY company, ears, nose, tint ORDER BY created, id) AS turn
  FROM placed
  WHERE place > 1 AND NOT has_fur AND NOT light_only
),
chosen AS (
  -- One twin moves; a third one would only meet the second again, so it stays as it is.
  SELECT later.id
  FROM later
  WHERE later.turn = 1
    AND NOT EXISTS (
      SELECT 1
      FROM shown taken
      WHERE taken.company = later.company
        AND taken.ears = later.ears
        AND taken.nose = later.nose
        AND taken.tint = later.tint
        AND taken.fur = 'medio'
    )
)
UPDATE bots
SET "koalaAppearance" = bots."koalaAppearance" || '{"fur":"medio"}'::jsonb
FROM chosen
WHERE bots.id = chosen.id;
ALTER TABLE bots ENABLE TRIGGER koala_access_guard_bot_update;
COMMIT;
