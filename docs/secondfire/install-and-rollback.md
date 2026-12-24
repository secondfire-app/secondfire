# Install and roll back stages 3 to 6 together

One ordered list to install stages 3, 4, 5 and 6 on a host, and two short lists to go back. Follow the steps in order. When a command prints `STOPPED`, or a check gives another result, stop there and read [If something stops](#if-something-stops).

Rules that always apply:

- Never print the environment files or the output of `docker compose config`: they hold secrets.
- Never use `docker compose down -v`, `docker volume rm`, `docker volume prune` or `docker rm -v`. The previous volumes and the `secondfire-aside-*` volumes are the safety copies.
- Between steps 11 and 18, start and stop the new project only with the commands written here.
- Keep the database name, roles and passwords as they are.
- Add no new `secondfire_` database object until the owner ends the return window. A migration of an open branch needs a date after `20270309000000`. The stage 5 rollback refuses objects it does not know.
- Migrations of the original product dated from `20270309000000` on may be in place before or after the rename, and stay in place when you go back: the previous version ignores them. `scripts/secondfire/check-database.mjs` rehearses both orders, the way back and the new install, and fails when one of them changes a column that the previous version uses.
- `scripts/secondfire/cutover-*.mjs` only check until you add `--apply`. They remember their progress in the Docker volume `secondfire-cutover`, so they refuse a step that comes too early or too late.

## Checks on the server, before the day

These facts are only on the host. Write the answers down.

1. **Project, files, profiles.** `docker compose ls -a` gives the project name. For the API container, `docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' <container>` gives the Compose files and their order. Note every file, including the ones for computers, downloads, phone updates and the Arkbrain socket, and any `COMPOSE_PROFILES`.
2. **Versions.** Docker Engine must support the bridge mode `isolated` and Compose must support `!reset` and `!override`. Rehearse on this host with `node scripts/secondfire/check-cutover.mjs`: it uses only invented data and its own names, and takes about two minutes.
3. **What stands in front.** Find what sends visitors to the front door and to ports 80 and 443: host proxy, tunnel, firewall or DNS. Decide where to close it and how to see from outside that it is closed.
4. **Scheduled jobs.** List the timers and cron jobs that name the project, its volumes, its network or its images: backups, monitoring (`RAKAZO_MONITOR_COMPOSE_PROJECT`), image cleanup, restarts. Write the new line for each. A backup that keeps the old name would save the old volume and look healthy.
5. **Space.** Every volume is copied once. The preflight measures it.
6. **Installed stages.** Note the running commit, the image tags, and whether stage 4 is already installed. It decides steps 6 and 10. Keep the checkout of the running commit in its own folder.
7. **Host folders.** Every folder named in the environment file (downloads, phone updates, Arkbrain socket) must exist. Find the folder of the public site: `docker inspect -f '{{range .Mounts}}{{.Source}} {{.Destination}}{{println}}{{end}}' secondfire-app` prints it next to `/srv/static`. Add `SECONDFIRE_SITE_DIR=<that folder>` to the environment file in use today, because the scripts read it only from there. They stop before they open the site when the folder is missing or empty.

## Prepare the shell

Use one `bash` session for the whole day. List **every** file from check 1, in the same order. A checkout from before stage 3 has the preset in another folder.

```bash
PREVIOUS=<project name from check 1>
NEW=<folder of the new checkout>
OLD=<folder of the checkout that runs today>
NEW_ENV=<new environment file>
OLD_ENV=<environment file in use today>
DB_OWNER=<POSTGRES_USER>
DB_NAME=<POSTGRES_DB>

NEW_FILES=(
  -f "$NEW/infra/compose/docker-compose.prod.yml"
  -f "$NEW/infra/compose/docker-compose.prod.docker.yml"
  -f "$NEW/apps/secondfire/docker-compose.pilot.yml"
  -f "$NEW/apps/secondfire/docker-compose.stack-caddy.yml"
)
OLD_FILES=(<the same list, from "$OLD">)
DOOR_NEW=(--front-door-file "$NEW/infra/secondfire-app/docker-compose.yml")
DOOR_OLD=(--front-door-file "$OLD/infra/secondfire-app/docker-compose.yml")

NAMES=(--source-project "$PREVIOUS" --target-project secondfire)
FORWARD=("${NAMES[@]}" --env-file "$NEW_ENV" "${NEW_FILES[@]}" "${DOOR_NEW[@]}")
BACK=("${NAMES[@]}" --env-file "$OLD_ENV" "${OLD_FILES[@]}")
new() { docker compose -p secondfire --env-file "$NEW_ENV" "${NEW_FILES[@]}" "$@"; }
old() { docker compose -p "$PREVIOUS" --env-file "$OLD_ENV" "${OLD_FILES[@]}" "$@"; }
SQL=(exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "$DB_OWNER" -d "$DB_NAME")
cd "$NEW"
```

PostgreSQL publishes no port, so every query goes through `old "${SQL[@]}"` or `new "${SQL[@]}"`.

## Install

Before the window, with the site open:

1. Get the owner's approval for the window. Record the project, image tags and digests, commit and free space.
2. Pause the image cleanup until the owner ends the return window. It must not remove the previous images.
3. Build the images and pull the helper image. The computer image needs about 3 GB.

   ```bash
   revision=$(git rev-parse HEAD)
   node apps/secondfire/server-dockerfile.mjs |
     docker buildx build --load --file - --build-arg "GIT_SHA=$revision" --tag "secondfire/app:$revision" .
   docker buildx build --load --tag "secondfire/computer:$revision" infra/sandboxes/computer
   docker pull debian:trixie-slim
   ```
4. **Arkbrain.** Check its version, its schema, the `memory_owner` role, and the exact tenant UUID of every linked organization. A space or organization id is not a tenant UUID.
5. Write the new environment file, mode `0600`, outside the checkout: the current values, `SECONDFIRE_*` names, `RAKAZO_IMAGE=secondfire/app`, `RAKAZO_COMPUTER_IMAGE=secondfire/computer`, both tags equal to the commit, the same `SECONDFIRE_SITE_DIR`, and `COMPOSE_PROJECT_NAME=secondfire`. Then run the preflight while the site is up:

   ```bash
   node scripts/secondfire/cutover-preflight.mjs "${FORWARD[@]}"
   ```

   It must end with `Pre-flight checks passed`. Read the list of services and volumes, and fix names it calls old.

In the window:

6. Tell people, have computer control sessions released, and start no new work. Run the memory check on the version that is still running. Every number must be `0`; a permission error is not zero. Let that version finish what is pending: never delete rows by hand.

   ```bash
   # Stage 4 not installed yet:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | old "${SQL[@]}"
   ```

   On Arkbrain, `GET /v1/admin/imports` must list nothing.
7. **Close the site** where check 3 says, and check from outside that it is closed. It stays closed until step 18. Pause the jobs from check 4. Wait for running work, then stop everything that writes, and repeat both checks of step 6.

   ```bash
   docker compose -f "$OLD/infra/secondfire-app/docker-compose.yml" stop
   old stop caddy web api worker
   ```
8. **Arkbrain.** Stop the service. Leave its database running.
9. Back up both databases and restore each backup into a new empty database, as in [CUTOVER.md](CUTOVER.md#update-and-return). Go on only when both restores work, then remove the trial databases. Files are safe without a backup here: the previous volumes are never changed.
10. **Arkbrain, only when stage 4 is not installed yet.** As `memory_owner` on the Arkbrain database, for each tenant UUID, first as a trial and then for real:

    ```bash
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -f scripts/secondfire/memory-labels.sql
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -v apply=on -f scripts/secondfire/memory-labels.sql
    ```

    The totals before and after must match, with no old label left. All zeros means a wrong UUID. Write down that this step was done: going back needs it.
11. Stop the previous project. Never add `-v`.

    ```bash
    old --profile '*' down
    ```
12. Copy the volumes. The first command shows the plan, the second does it.

    ```bash
    node scripts/secondfire/cutover-copy-volumes.mjs "${FORWARD[@]}"
    node scripts/secondfire/cutover-copy-volumes.mjs "${FORWARD[@]}" --apply
    ```

    This also removes the containers of this installation's bot computers, running or stopped. Compose does not know them, and they would keep writing to the previous volume. Their files stay in the volume and are copied. It must end with `All volumes copied and verified`. When it stops halfway, fix the cause and repeat it.
13. Start PostgreSQL and migrate.

    ```bash
    new up -d --no-build --pull never --wait postgres
    new up --no-deps --no-build --pull never --exit-code-from migrate migrate
    ```
14. Run the memory check of the new version. Every number must be `0`.

    ```bash
    new "${SQL[@]}" < scripts/secondfire/memory-preflight.sql
    ```
15. **Arkbrain.** Start the service. Then start the new project, still closed:

    ```bash
    node scripts/secondfire/cutover-switch.mjs "${FORWARD[@]}" --apply
    ```

    Every published port is now a random port on `127.0.0.1`, printed as `For tests only`. Optional profiles are off, because one of them could be a tunnel.
16. The front door must reach the stack. An HTTP error is fine; `bad address` is not.

    ```bash
    docker exec secondfire-app wget -q -O /dev/null http://stack-caddy:5173/
    ```
17. Test with invented accounts, through an SSH tunnel to the ports of step 15:
    - the web app, `/internal/health`, old links and redirects;
    - private and group notes, privacy between spaces and guests, the chat send queue, the audit log;
    - an existing bot computer and a new one: saved logins, files, screen, control, terminal. Open a computer that Pilot's Stop had turned off. It says that the computer is no longer there: **Restart** creates it again with its files;
    - the checks of step 14 and `GET /v1/admin/imports` again, all zero.

    The worker already runs scheduled routines here. What they write is not kept if you go back before reopening.
18. **Open the site.** This is the only step that publishes the real ports. After it, only [the second way back](#roll-back-after-reopening) is allowed.

    ```bash
    node scripts/secondfire/cutover-open.mjs "${FORWARD[@]}" --apply
    ```

    Open the layer of step 7, check from outside, and start the jobs of check 4 with their new names. Run each backup once and check that it holds today's data. Then update the Johnny bridge scripts.

Keep the previous volumes, the `secondfire-aside-*` volumes, the previous images and the previous checkout until the owner ends the return window. Only a person removes them.

## Roll back before reopening

Use this when step 18 has not run, at whatever step you stopped. The previous volumes still hold everything, with the previous names, so **do not run the database rollback**. It works also when the migration failed or PostgreSQL is off.

1. Keep the site closed. Stop the Arkbrain service; leave its database running.
2. **If step 10 was done, reverse it.** Arkbrain's database is not copied, so it has the new labels. Run the two commands of step 10 with `direction=reverse`. The totals must match.
3. Start the previous version on its own volumes. It must end with `is running with the version you passed`.

   ```bash
   node scripts/secondfire/cutover-rollback.mjs --mode before-reopen "${BACK[@]}" "${DOOR_OLD[@]}" --apply
   ```

   When you stopped before step 11, `old up -d --no-build --pull never --wait` is enough, and step 5 opens the front door with `docker compose -f "$OLD/infra/secondfire-app/docker-compose.yml" start`. Do not use `up` there: it would look for the public site in another folder.
4. Start Arkbrain. Test as in step 17.
5. Open the site, then the layer of step 7, and start the jobs of check 4 with their previous names.

   ```bash
   node scripts/secondfire/cutover-open.mjs "${BACK[@]}" "${DOOR_OLD[@]}" --apply
   ```

To try again later, start from step 5. The copy of the first attempt is set aside, not overwritten.

## Roll back after reopening

Use this when step 18 has run. People have written on the new project, so the previous version starts **on the same `secondfire` volumes**. Nothing is copied back, and the project keeps its new name. The volumes of the previous project are older: do not start it.

1. Close the site as in step 7. Pause the jobs. Wait for running work.
2. The memory check of step 14 and `GET /v1/admin/imports` must be zero. Then stop what writes and check again.

   ```bash
   docker compose -f "$NEW/infra/secondfire-app/docker-compose.yml" stop
   new stop caddy web api worker
   ```
3. Stop the Arkbrain service. Back up both databases and prove both restores, as in step 9. Save the files too, because this volume is the only one with the latest ones:

   ```bash
   docker run --rm -v secondfire_appdata:/files:ro -v "<backup folder>":/backup debian:trixie-slim \
     tar -C /files --numeric-owner -cpf /backup/appdata.tar .
   ```
4. Give the database its previous names. It is one transaction: it changes everything or nothing.

   ```bash
   node scripts/secondfire/database-rollback.mjs > rollback.sql
   new "${SQL[@]}" < rollback.sql
   ```

   When it fails, do not start the previous version: read the error. The new version can start again with step 6 of [Go forward again](#go-forward-again-after-that). Never use `prisma migrate resolve` here.
5. **If the previous version is older than stage 4,** reverse the Arkbrain labels: the two commands of step 10 with `direction=reverse`.
6. Start the previous version. The front door is the new one, because it joins the network of the project `secondfire`. If the previous checkout has no `docker-compose.stack-caddy.yml`, add the new one to `OLD_FILES` and `BACK`.

   ```bash
   node scripts/secondfire/cutover-rollback.mjs --mode after-reopen "${BACK[@]}" "${DOOR_NEW[@]}" --apply
   ```
7. Start Arkbrain. Test as in step 17. Then open:

   ```bash
   node scripts/secondfire/cutover-open.mjs "${BACK[@]}" "${DOOR_NEW[@]}" --apply
   ```

   Open the layer of step 7 and start the jobs with the **new** names: project and volumes did not change.
8. **Put the old project name out of reach.** The environment file in use, `$OLD_ENV`, still names the previous project. A later command that reads it would start the older volumes. In that file set `COMPOSE_PROJECT_NAME=secondfire`, then check it and remove the old function. The check must print `1`.

   ```bash
   grep -c '^COMPOSE_PROJECT_NAME=secondfire$' "$OLD_ENV"
   unset -f old
   ```

   From here on use `new` to look at the project or stop it. To start the previous version again, repeat steps 6 and 7.

## Go forward again after that

No copy is needed: it is an ordinary update of the project `secondfire`. Do not repeat steps 6 to 12 of [Install](#install), because their commands name the previous project. Use these.

1. Tell people, have computer control sessions released, and start no new work. Run the memory check. Every number must be `0`, and `GET /v1/admin/imports` on Arkbrain must list nothing.

   ```bash
   # Only if the version that is running is older than stage 4:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | new "${SQL[@]}"
   ```
2. Close the site as in step 7 of Install, and check from outside. Pause the jobs. Wait for running work, stop what writes, and repeat both checks.

   ```bash
   docker compose -f "$NEW/infra/secondfire-app/docker-compose.yml" stop
   new stop caddy web api worker
   ```
3. Stop the Arkbrain service. Back up both databases and the files again, as in step 3 of the way back, in a new folder.
4. If you reversed the Arkbrain labels on the way back, run step 10 of Install again.
5. Stop the project, never with `-v`. Then migrate and run the memory check of the new version. Every number must be `0`.

   ```bash
   new --profile '*' down
   new up -d --no-build --pull never --wait postgres
   new up --no-deps --no-build --pull never --exit-code-from migrate migrate
   new "${SQL[@]}" < scripts/secondfire/memory-preflight.sql
   ```
6. Start Arkbrain. Start the new version, still closed. The mode is `after-reopen` here too: it starts the version you pass on the `secondfire` volumes.

   ```bash
   node scripts/secondfire/cutover-rollback.mjs --mode after-reopen "${FORWARD[@]}" --apply
   ```
7. Test as in step 17 of Install, then open.

   ```bash
   node scripts/secondfire/cutover-open.mjs "${FORWARD[@]}" --apply
   ```

   Open the layer of step 7 of Install and start the jobs. The environment file in use is `$NEW_ENV` again.

## If something stops

- **`An earlier helper is still running`**: a script was killed, but its copy goes on. Wait, or run the `docker rm -f` it prints, then repeat.
- **`changed after the copy`**, **`is not the one that was copied`** or **`record of the copy is incomplete`**: before step 18, repeat step 12, then 13 and 14. After step 18, change nothing and ask for help.
- **`already exists and was left alone`**: a safety copy with that name exists. Repeat the command; it uses a new name.
- **`started from`**: `PREVIOUS` is not the project this cutover began with. Correct it.
- **`which is missing or empty`**: set `SECONDFIRE_SITE_DIR` in the environment file it names to the folder from check 7.
- **`already hold data that no cutover put there`**: someone started a project called `secondfire` on this host. Find out what it is before anything else.
- **`would lose what people wrote`** or **`already opened`**: you are on the wrong list. Use [Roll back after reopening](#roll-back-after-reopening).
- **The migration fails** with `current transaction is aborted`: the tables still have their previous names.
  1. `new logs postgres` shows the real cause, such as an unknown table or a lock timeout.
  2. Remove the cause, then mark the failed attempt so it can run again. Only for a failed migration:

     ```bash
     new run --rm --no-deps migrate pnpm --filter @rakazo/db exec \
       prisma migrate resolve --rolled-back 20270309000000_secondfire_database
     ```
  3. Repeat step 13. If it fails again, roll back before reopening.
- **A computer says `is not this computer's own desktop folder`**: remove only that container with `docker rm -f <container>`, never with `-v`, and open it again from the app.
