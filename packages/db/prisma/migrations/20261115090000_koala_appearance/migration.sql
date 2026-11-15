-- Koala fork: additive appearance storage. Preserve colors, photos and legacy metadata.
ALTER TABLE bots ADD COLUMN "koalaAppearance" JSONB;
ALTER TABLE bots ALTER COLUMN "avatarSet" SET DEFAULT 'rakazo';

-- Persist the initial rank once: filtering, pinning, renaming and deletion cannot change it.
-- The id resolves equal creation timestamps identically for every viewer.
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "spaceId" ORDER BY "createdAt", id) - 1 AS n
  FROM bots
)
UPDATE bots SET "koalaAppearance" = jsonb_build_object(
  'ears', (ARRAY['classiche', 'punta', 'piccole', 'grandi', 'basse'])[(ranked.n % 5)::int + 1],
  'nose', (ARRAY['classico', 'rombo', 'largo', 'lungo', 'triangolo', 'esagono', 'scudo', 'piccolo'])[(ranked.n % 8)::int + 1]
)
FROM ranked WHERE bots.id = ranked.id AND bots."koalaAppearance" IS NULL;
