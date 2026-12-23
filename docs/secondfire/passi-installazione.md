# Combined installation and rollback steps (Stages 3–6)

Single ordered runbook to install Stages 3 (3a, 3b, 3c), 4, 5, and 6 together on a single host, and a single ordered procedure to roll back without losing writes.

Tags on each step:
- **[Server]** — executed by the Server operator / Server bot.
- **[Arkbrain]** — involves the Arkbrain service or Arkbrain database.
- **[Site closed]** — ingress is closed and users cannot work during this step.

Rules that apply throughout:
- Never print `.env` values, secrets, credentials, or `docker compose config` output.
- Never run `docker compose down -v`, `docker volume rm`, or `docker rm -v` on production or legacy volumes.
- Keep the existing PostgreSQL database name, roles, and passwords unchanged.
- **No new `secondfire_` database objects while the rollback window is open.** Any migration added on an open branch must carry a timestamp after `20270309000000` and use the new `secondfire_` names; do not merge or apply any migration creating new `secondfire_` objects before the rollback window closes, because the Stage 5 rollback inventory rejects unexpected `secondfire_` objects.
- Rehearse the full forward, rollback, and second-forward sequence on an isolated copy with invented data before touching the live host.

---

## Install (Stages 3–6 together)

1. **[Server]** Obtain explicit owner approval for the maintenance window. Record the current Compose project name (`$PREVIOUS_PROJECT`), current app image and digest, current computer image (`RAKAZO_COMPUTER_IMAGE` and `RAKAZO_COMPUTER_IMAGE_TAG`) and digest, current checkout commit, and free disk space on `/` and the backup filesystem.
2. **[Server]** Audit the host image-cleanup script before building any new image: it must recognize both the previous image names and `secondfire/app` / `secondfire/computer`, keep every image referenced by configuration or by any container (including stopped ones), and keep the previous images until the cutover is accepted. Dry-run the cleanup script or pause it if it cannot be updated first.
3. **[Server]** Build and load the new images locally **before** changing configuration:
   - App image: `secondfire/app:<commit>` via `node apps/secondfire/server-dockerfile.mjs | docker buildx build --load --file - --build-arg "GIT_SHA=<commit>" --tag "secondfire/app:<commit>" .`
   - Computer image: `secondfire/computer:<commit>` (requires ~2.8 GB free).
4. **[Server] [Arkbrain]** Verify the Arkbrain version, schema, `memory_owner` role, and the exact Arkbrain tenant UUID for every linked installation (never substitute a Space or Organization ID). Confirm that `apps/secondfire/docker-compose.stack-caddy.yml` is in the Compose file list so the stack's Caddy answers as `stack-caddy`.
5. **[Server]** Prepare the updated `.env` file (mode `0600`, outside the checkout) with `SECONDFIRE_*` variable names, `RAKAZO_IMAGE=secondfire/app`, `RAKAZO_IMAGE_TAG=<commit>`, `RAKAZO_COMPUTER_IMAGE=secondfire/computer`, `RAKAZO_COMPUTER_IMAGE_TAG=<commit>`, and `COMPOSE_PROJECT_NAME=secondfire` (keeping `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_APP_PASSWORD` unchanged). Run read-only pre-flight checks:
   ```sh
   node scripts/secondfire/cutover-preflight.mjs \
     --source-project "$PREVIOUS_PROJECT" \
     --target-project secondfire \
     --env-file "$SECONDFIRE_ENV_FILE" \
     -f infra/compose/docker-compose.prod.yml \
     -f apps/secondfire/docker-compose.pilot.yml \
     -f apps/secondfire/docker-compose.stack-caddy.yml \
     --front-door-dir infra/secondfire-app
   ```
   Confirm `Pre-flight checks passed` and inspect the reported container, volume, and computer inventory.
6. **[Server] [Arkbrain]** Notify users, have any open computer control sessions released, and stop starting new work. While the previous version is still running, run the memory preflight against the Secondfire database with full visibility. **If Stage 4 is not already installed, extract `scripts/secondfire/memory-preflight.sql` from commit `614346b99d`** (earlier commits do not contain it, and Stage 5's copy already queries the renamed tables):
   ```sh
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | psql -X -f -
   ```
   Every counter (in-flight/interrupted transfers, unsynced state, pending space/bot seeds, pending purges) must be `0` (a permission error is not zero). On Arkbrain, check `GET /v1/admin/imports` and confirm the list is empty. Finish or resolve any remaining items with the running version; never delete rows or jobs by hand and never change idempotency keys.
7. **[Server] [Site closed]** Close public ingress (front door / reverse proxy) so no new requests arrive. Wait for running bot turns, imports, proposals, writes, and recovery jobs to finish. Stop `api`, `worker`, and any other writers, then repeat the Step 6 preflight query and `GET /v1/admin/imports` check to confirm everything is still zero.
8. **[Server] [Arkbrain] [Site closed]** Stop the Arkbrain service while leaving both PostgreSQL databases running.
9. **[Server] [Arkbrain] [Site closed]** Take verified backups of both the Secondfire database and the Arkbrain database (GNU tar / `pg_dump -Fc`), and prove each backup restores cleanly into a separate empty database according to [CUTOVER.md](CUTOVER.md). Do not proceed if either restore test fails.
10. **[Arkbrain] [Site closed]** If Stage 4 is not already installed, connect to the Arkbrain database as `memory_owner` and migrate the memory labels for each verified tenant UUID — first as a dry-run (rolled back automatically), then with `-v apply=on`:
    ```sh
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -f scripts/secondfire/memory-labels.sql
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -v apply=on -f scripts/secondfire/memory-labels.sql
    ```
    Confirm before/after totals match and zero legacy-prefixed labels remain. (If all counts are zero, stop and re-verify the tenant UUID before continuing.)
11. **[Server] [Site closed]** Stop the remaining containers of `$PREVIOUS_PROJECT` with `docker compose -p "$PREVIOUS_PROJECT" ... down` (**without `-v` / `--volumes`**). Leave all `$PREVIOUS_PROJECT` volumes intact.
12. **[Server] [Site closed]** Create the `secondfire` Compose volumes (with proper Compose labels) and copy every volume from `$PREVIOUS_PROJECT` to `secondfire` with file-count, byte-size, and SHA-256 verification. Run the default dry-run first, then `--apply`:
    ```sh
    node scripts/secondfire/cutover-copy-volumes.mjs \
      --source-project "$PREVIOUS_PROJECT" \
      --target-project secondfire \
      --env-file "$SECONDFIRE_ENV_FILE" \
      -f infra/compose/docker-compose.prod.yml \
      -f apps/secondfire/docker-compose.pilot.yml \
      -f apps/secondfire/docker-compose.stack-caddy.yml
    ```
    Re-run with `--apply`. If the copy is interrupted mid-way, re-running with `--apply` safely cleans only the target volume and copies again from the untouched read-only source volume.
13. **[Server] [Site closed]** Start `postgres` on the `secondfire` project and run the Stage 5 database rename migration (`20270309000000_secondfire_database`) through the image's normal migration service (`docker compose -p secondfire ... up --no-deps --no-build --pull never --exit-code-from migrate migrate`, or `pnpm db:migrate` from a source checkout). Never apply the forward SQL outside Prisma.
    - **If the migration fails:** Prisma prints only `current transaction is aborted, commands ignored until end of transaction block` and leaves its error field empty. Recover as follows:
      1. Read the PostgreSQL server log to see the real cause (for example an unexpected table or a 5-second lock timeout).
      2. Remove the cause and verify that the tables still have their previous names (all 48 tables are rolled back untouched).
      3. Mark the **failed** attempt rolled back so Prisma allows a retry (the project's automatic retry skips migrations containing `COMMIT`):
         ```sh
         pnpm --filter @rakazo/db exec prisma migrate resolve --rolled-back 20270309000000_secondfire_database
         ```
         *(Use `prisma migrate resolve --rolled-back` **only** for a failed migration — never for a succeeded one.)*
      4. Re-run the normal migration command.
14. **[Server] [Site closed]** From the new checkout, run `psql -X -f scripts/secondfire/memory-preflight.sql` against the migrated Secondfire database (it now queries the `secondfire_*` tables) and confirm all counts are `0`.
15. **[Server] [Arkbrain] [Site closed]** Start the Arkbrain service. Then switch to the `secondfire` Compose project and recreate the front door (`infra/secondfire-app`) on `secondfire_edge` — dry-run first, then `--apply`:
    ```sh
    node scripts/secondfire/cutover-switch.mjs \
      --source-project "$PREVIOUS_PROJECT" \
      --target-project secondfire \
      --env-file "$SECONDFIRE_ENV_FILE" \
      -f infra/compose/docker-compose.prod.yml \
      -f apps/secondfire/docker-compose.pilot.yml \
      -f apps/secondfire/docker-compose.stack-caddy.yml \
      --front-door-dir infra/secondfire-app \
      --apply
    ```
    If the optional `updater` profile is enabled on the host, recreate it now as well so it picks up `COMPOSE_PROJECT_NAME=secondfire` and `RAKAZO_IMAGE=secondfire/app`.
16. **[Server] [Site closed]** Verify from the front-door container that `stack-caddy:5173` resolves (`docker exec secondfire-app wget -q -O /dev/null http://stack-caddy:5173/` — an HTTP status is fine; a DNS / bad-address error means stop and check the network).
17. **[Server] [Site closed]** Smoke-test with invented accounts only:
    - Web app and API `/internal/health`, legacy route aliases and page redirects.
    - Mixed audit log entries, private/group notes, revisions, privacy isolation between spaces/guests, chat send queue, and memory notifications.
    - One existing bot computer and one new bot computer (saved logins, files, screen view, take/release control, terminal). If a computer container exits with `is not this computer's own desktop folder ... Recreate the computer`, remove only that container (`docker rm -f <container>`, never `-v`) and reopen it from the app.
    - Re-run `scripts/secondfire/memory-preflight.sql` and `GET /v1/admin/imports` (all zero).
18. **[Server]** Reopen public ingress only after every check in Step 17 passes. Update the Johnny bridge scripts after the server is live. Keep `$PREVIOUS_PROJECT` volumes and previous app/computer images intact until the owner closes the rollback window.

---

## Rollback (Stages 3–6 together)

Choose the matching volume branch at Step 6 depending on whether users wrote data after reopening:
- **Before reopen** (no new user writes): restore `$PREVIOUS_PROJECT` on its untouched original volumes.
- **After reopen** (new user writes exist): copy volumes back from `secondfire` to `$PREVIOUS_PROJECT` with verification, then reverse the database and Arkbrain label changes so no writes are lost. Never restore an old backup over new writes.

1. **[Server] [Site closed]** Close public ingress, release any open computer control sessions (confirm screens stop accepting commands), and wait for running bot turns, imports, proposals, and writes to finish.
2. **[Server] [Arkbrain] [Site closed]** Run `psql -X -f scripts/secondfire/memory-preflight.sql` (from the new checkout) and `GET /v1/admin/imports` on Arkbrain; confirm all counts are `0`.
3. **[Server] [Site closed]** Stop `api`, `worker`, and any other writers on `secondfire`, repeat Step 2, and take a fresh backup of the current Secondfire and Arkbrain databases so the new state is preserved.
4. **[Server] [Site closed]** If rolling back the Stage 5 database rename while preserving writes made after reopen, generate and inspect the inverse SQL from the Stage 5/6 checkout and apply it as the migration owner on the Secondfire database:
   ```sh
   node scripts/secondfire/database-rollback.mjs > rollback.sql
   psql -X -v ON_ERROR_STOP=1 -f rollback.sql
   ```
   This restores all table, view, index, constraint, policy, trigger, function, and type names and sets `rolled_back_at` on `20270309000000_secondfire_database` in one transaction. Do **not** run `prisma migrate resolve --rolled-back` on a succeeded migration. If `rollback.sql` fails, stop and do not start the previous version.
5. **[Arkbrain] [Site closed]** Stop the Arkbrain service (leaving its database up). If rolling back to before Stage 4, reverse the Arkbrain memory labels for each tenant UUID as `memory_owner` — dry-run first, then `-v apply=on`:
   ```sh
   psql -X -v tenant="<TENANT_UUID>" -v direction=reverse -f scripts/secondfire/memory-labels.sql
   psql -X -v tenant="<TENANT_UUID>" -v direction=reverse -v apply=on -f scripts/secondfire/memory-labels.sql
   ```
   *(If rolling back only to Stage 4, skip this step.)*
6. **[Server] [Site closed]** Restore the previous `.env` settings (`RAKAZO_IMAGE`, `RAKAZO_IMAGE_TAG`, `RAKAZO_COMPUTER_IMAGE`, `RAKAZO_COMPUTER_IMAGE_TAG`, `COMPOSE_PROJECT_NAME=$PREVIOUS_PROJECT`) and previous front-door Compose file pointing at `${PREVIOUS_PROJECT}_edge`. Run the rollback script — dry-run first, then `--apply` — choosing `--mode before-reopen` (uses untouched `$PREVIOUS_PROJECT` volumes) or `--mode after-reopen` (copies `secondfire_*` volumes back to `${PREVIOUS_PROJECT}_*` with SHA-256 verification before starting):
   ```sh
   node scripts/secondfire/cutover-rollback.mjs \
     --mode before-reopen \
     --source-project "$PREVIOUS_PROJECT" \
     --target-project secondfire \
     --env-file "$PREVIOUS_ENV_FILE" \
     -f infra/compose/docker-compose.prod.yml \
     -f apps/secondfire/docker-compose.pilot.yml \
     -f apps/secondfire/docker-compose.stack-caddy.yml \
     --front-door-dir infra/secondfire-app \
     --apply
   ```
   *(Replace `--mode before-reopen` with `--mode after-reopen` if writes occurred after reopening.)* Always revert the app image and computer image together.
7. **[Server] [Arkbrain] [Site closed]** Restart Arkbrain, confirm the previous API, worker, web, Caddy, and front door are healthy, verify `stack-caddy` reachability, open a bot computer to confirm it recreates cleanly, and verify data and privacy with invented accounts.
8. **[Server]** Reopen public ingress once all checks pass. Both `$PREVIOUS_PROJECT` and `secondfire` volumes remain preserved on disk. To attempt the forward cutover again later, repeat the Install procedure from Step 5.
