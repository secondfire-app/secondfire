# Install and roll back stages 3 to 6 together

One ordered list to install stages 3, 4, 5 and 6 on a host, and two short lists to go back. Follow the steps in order. The commands with a name after `bash` are the ones `.github/workflows/secondfire-full-rehearsal.yml` runs, exactly as written, on an invented install. When a command prints `STOPPED`, or a check gives another result, stop there and read [If something stops](#if-something-stops).

Rules that always apply:

- Never print the environment files or the output of `docker compose config`: they hold secrets.
- Never use `docker compose down -v`, `docker volume rm`, `docker volume prune` or `docker rm -v`, and never remove the previous front door, until the owner ends the return window. The previous volumes and the `secondfire-aside-*` volumes are the safety copies.
- Between steps 11 and 18, start and stop the new project only with the commands written here.
- Keep the database name, roles and passwords as they are.
- Add no new `secondfire_` database object until the owner ends the return window. A migration of an open branch needs a date after `20270309000000`. The stage 5 rollback refuses objects it does not know.
- Migrations of the original product dated from `20270309000000` on may be in place before or after the rename, and stay in place when you go back: the previous version ignores them. `scripts/secondfire/check-database.mjs` rehearses both orders, the way back and the new install, and fails when one of them changes a column that the previous version uses. Two of them turn on notification sounds for everybody, and the confirmation of recipients for agent email except where an administrator turned it off: both stay on when you go back.
- Do not connect Caura as the memory service until the owner ends the return window. The previous version does not know it, so after going back every reply in a space connected to it would fail.
- Going back also changes what people see until the new version returns. Tell them before you start:
  - Routines that start only from a space event stay still, because the previous version does not send events.
  - Muted chats ring again.
  - Questions that accept more than one answer accept only one.
  - Rules saved for tools with a new name do not work. `message_group` replaces `post_to_group` and `handoff_to_bot`, and `skill_manage` replaces `skill_create` and `skill_update`. A tool that somebody blocked under the new name works again under the old ones until it is blocked there too.
- `scripts/secondfire/cutover-*.mjs` only check until you add `--apply`. They print which Docker they reach and stop when it is not the one named in `DOCKER_NAME`. They remember their progress in the Docker volume `secondfire-cutover`, so they refuse a step that comes too early or too late.
- A script that was interrupted can be repeated, and says which command to repeat. Until that command ends well, the site does not open.

## Rehearsals, never on the server

The programs that try things on invented data never run on a server that runs the real site: they start, stop and remove containers there. Run them on GitHub, which starts them on every pull request that needs them, or on a separate machine. On the server, before the day, run only `cutover-preflight.mjs`, which changes nothing.

On a separate machine, put the name that `docker info --format '{{.Name}}'` prints in `EXPECT_DOCKER`. The images must already be there. All need Docker Engine 28 and Compose 2.24.4 or later.

| Rehearsal, in `scripts/secondfire/` | Local images | Free space |
| --- | --- | --- |
| `check-cutover.mjs` and `check-cutover-interruptions.mjs` (Linux) | `postgres:18`, `debian:trixie-slim`, `debian:bookworm-slim` | 10 GB |
| `check-front-door.mjs` | the Caddy of `infra/secondfire-app/docker-compose.yml` | 1 GB |
| `check-memory-labels.mjs` and `check-database.mjs` | `postgres:18` | 1 GB |
| `rehearsal/run.mjs`, the full one | the app and the computer of both versions, and the ones that `secondfire-full-rehearsal.yml` pulls | 30 GB with the images |

The full one uses the real names and ports, so it needs a machine for itself, and refuses to start where an install already exists.

## Checks on the server, before the day

These facts are only on the host. Reading them changes nothing. Write the answers down.

1. **Project, files, profiles.** `docker compose ls -a` gives the project name. For the API container, `docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' <container>` gives the Compose files and their order. Note every file, including those outside the checkout, and any `COMPOSE_PROFILES`. Order matters: a later file wins.
2. **Versions and name.** `docker version --format '{{.Server.Version}}'` must print 28 or later, for the bridge mode `isolated`. `docker compose version --short` must print 2.24.4 or later, for `!reset` and `!override`. `docker info --format '{{.Name}}'` prints the name for `DOCKER_NAME`.
3. **What stands in front.** Find what sends visitors to the front door and to ports 80 and 443: host proxy, tunnel, firewall or DNS. If the front door is the only way in, closing it closes the site, and the tunnel or proxy needs no change: from outside you then see its error page. Find out how the front door was started. `docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' secondfire-app` prints nothing when it was started by hand with `docker run`: Compose can then neither stop it nor make it again. The scripts set such a container aside and put it back, and never remove it.
4. **Scheduled jobs.** List the timers and cron jobs that name the project, its volumes, its network or its images: backups, monitoring (`RAKAZO_MONITOR_COMPOSE_PROJECT`), image cleanup, restarts. Write the new line for each. A backup that keeps the old name would save the old volume and look healthy.
5. **Space.** Every volume is copied once. The preflight measures it.
6. **Installed stages.** Note the running commit, the image tags, and which of stages 4 and 5 are already installed. Stage 4 decides step 10, stage 5 decides step 6. Keep the checkout of the running commit in its own folder.
7. **Host folders.** Every folder named in the environment file (downloads, phone updates, Arkbrain socket) must exist. Find the folder of the public site: `docker inspect -f '{{range .Mounts}}{{.Source}} {{.Destination}}{{println}}{{end}}' secondfire-app` prints it next to `/srv/static`. Add `SECONDFIRE_SITE_DIR=<that folder>` to the environment file in use today, because the scripts read it only from there. They stop before they open the site when the folder is missing or empty.
8. **Services that are off.** Compare `docker compose -p <project> ps --services --status running` with the services in the files. A service that is off on purpose must stay off: the scripts start one only when you name it. Note each one for `KEEP_OFF`.
9. **Fixed addresses.** `docker network inspect` shows the addresses of each network. When a Compose file sets them, the new networks cannot exist until the old ones are gone, and an old one goes only when nothing is on it. The preflight lists what must be freed and stops when a container it does not know is in the way.

### Files outside the checkout

A host usually has some. List them with the others, at the same place in the order. The previous files stay as they are, because both ways back read them.

| File | What changes |
| --- | --- |
| Compose file with the differences of this host | A copy for the new project. Only its first line changes: `name: secondfire`. It comes after the preset, so with the old name every command without `-p` would touch the old project. Keep the same addresses under `networks:`, and the services that are off |
| Compose file for the mail key, and its key file | Nothing. A key file under `/run` is gone after a restart of the host: check that it is there |
| Compose file for the mail filter, and its credentials | Nothing |
| Caddyfile of the stack (`CADDYFILE_PATH`) | Nothing, if it reaches the services as `api` and `web`. The folder it imports the downloads from is a path inside the container, and the new Compose files still use the old spelling, so do not rename it |
| Caddyfile of the front door | Replaced by `infra/secondfire-app/Caddyfile`, which reaches the stack as `stack-caddy` instead of by the name of the old container. If yours differs in anything else, bring the difference here first |
| Environment file | A copy, see step 5. If `TRUSTED_PROXIES` names an old container, change it too |

For example, the copy of the first file:

```yaml
name: secondfire
services:
  caddy:
    ports: !override ["127.0.0.1:5173:5173"]
networks:
  edge:
    ipam: { config: [{ subnet: 192.0.2.0/24 }] }
```

## Prepare the shell

Use one `bash` session for the whole day. First the values of this host:

```bash
DOCKER_NAME=<name of the Docker of this host, from check 2>
PREVIOUS=<project name from check 1>
NEW=<folder of the new checkout>
OLD=<folder of the checkout that runs today>
OLD_PRESET=<folder of the preset in "$OLD">
NEW_HOST=<folder with the new copies of the files outside the checkout>
OLD_HOST=<folder of the files outside the checkout in use today>
NEW_ENV=<new environment file>
OLD_ENV=<environment file in use today>
DB_OWNER=<POSTGRES_USER, or rakazo when it is not set>
DB_NAME=<POSTGRES_DB>
BACKUP=<empty folder for the backups, mode 0700>
```

Then the names built from them. List **every** file from check 1, in the same order: this is the list of a host with nine files. `docker-compose.stack-caddy.yml` is the tenth, in both lists. The front door needs it, and it changes nothing else.

```bash shell
NEW_FILES=(
  -f "$NEW/infra/compose/docker-compose.prod.yml"
  -f "$NEW/apps/secondfire/docker-compose.pilot.yml"
  -f "$NEW/infra/compose/docker-compose.prod.docker.yml"
  -f "$NEW_HOST/compose.override.yml"
  -f "$NEW/apps/secondfire/docker-compose.desktop-downloads.yml"
  -f "$NEW/apps/secondfire/docker-compose.arkbrain-socket.yml"
  -f "$NEW_HOST/mail-key.compose.yml"
  -f "$NEW_HOST/mail-filter.compose.yml"
  -f "$NEW/apps/secondfire/docker-compose.mobile-updates.yml"
  -f "$NEW/apps/secondfire/docker-compose.stack-caddy.yml"
)
OLD_FILES=(
  -f "$OLD/infra/compose/docker-compose.prod.yml"
  -f "$OLD_PRESET/docker-compose.pilot.yml"
  -f "$OLD/infra/compose/docker-compose.prod.docker.yml"
  -f "$OLD_HOST/compose.override.yml"
  -f "$OLD_PRESET/docker-compose.desktop-downloads.yml"
  -f "$OLD_PRESET/docker-compose.arkbrain-socket.yml"
  -f "$OLD_HOST/mail-key.compose.yml"
  -f "$OLD_HOST/mail-filter.compose.yml"
  -f "$OLD_PRESET/docker-compose.mobile-updates.yml"
  -f "$NEW/apps/secondfire/docker-compose.stack-caddy.yml"
)
# The services from check 8, and the front door that was started by hand.
KEEP_OFF=(--keep-off model-api --keep-off model-worker)
DOORS=(--front-door-file "$NEW/infra/secondfire-app/docker-compose.yml" --previous-door secondfire-app)

NAMES=(--expect-docker "$DOCKER_NAME" --source-project "$PREVIOUS" --target-project secondfire "${DOORS[@]}" "${KEEP_OFF[@]}")
FORWARD=("${NAMES[@]}" --env-file "$NEW_ENV" "${NEW_FILES[@]}")
BACK=("${NAMES[@]}" --env-file "$OLD_ENV" "${OLD_FILES[@]}")
new() { docker compose -p secondfire --env-file "$NEW_ENV" "${NEW_FILES[@]}" "$@"; }
old() { docker compose -p "$PREVIOUS" --env-file "$OLD_ENV" "${OLD_FILES[@]}" "$@"; }
# The containers that can still write to the files of the new project.
writers() { docker ps -q --filter volume=secondfire_appdata "$@"; }
SQL=(exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "$DB_OWNER" -d "$DB_NAME")
cd "$NEW"
# From here on, a switch of the Docker context in another terminal does not reach this one.
[ -n "${DOCKER_HOST:-}" ] || export DOCKER_CONTEXT="$(docker context show)"
# This must print OK. Anything else means that this shell reaches another Docker: go no further.
[ "$(docker info --format '{{.Name}}')" = "$DOCKER_NAME" ] && echo OK
```

Never start the previous project with `old up`: it would also start the services that are off. The scripts do it.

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
5. Write the new environment file, mode `0600`, outside the checkout: the current values, `SECONDFIRE_*` names, `RAKAZO_IMAGE=secondfire/app`, `RAKAZO_COMPUTER_IMAGE=secondfire/computer`, both tags equal to the commit, the same `SECONDFIRE_SITE_DIR`, and `COMPOSE_PROJECT_NAME=secondfire`. When a setting already had both spellings, keep one line: the preflight refuses a name written twice. Make the copies of the files outside the checkout. Then run the preflight while the site is up:

   ```bash preflight
   node scripts/secondfire/cutover-preflight.mjs "${FORWARD[@]}"
   ```

   It must end with `Pre-flight checks passed`. Read every list: the services that will run and those that stay off, the networks to free, the front door to set aside, the volumes. Fix the names it calls old.

In the window:

6. Tell people, have computer control sessions released, and start no new work. Run the memory check on the version that is still running. Every number must be `0`; a permission error is not zero. Let that version finish what is pending: never delete rows by hand.

   ```bash memory-before
   # Stage 5 not installed yet, so the tables still have their previous names:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | old "${SQL[@]}"
   ```

   It reads an earlier commit, so `$NEW` needs the full Git history, not a shallow clone. When stage 5 is installed, use the command of step 14 with `old`.

   On Arkbrain, `GET /v1/admin/imports` must list nothing.
7. **Close the site** and check from outside that it is closed. Stopping the front door is enough when check 3 says that it is the only way in. It stays closed until step 18. Pause the jobs from check 4. Wait for running work, then stop everything that writes, and repeat both checks of step 6. The worker waits up to 50 minutes for work it has begun.

   ```bash close
   docker stop secondfire-app
   old stop caddy web api worker
   ```
8. **Arkbrain.** Stop the service. Leave its database running.
9. Back up both databases and restore each backup into a new empty database. For this one:

   ```bash backup
   old exec -T postgres pg_dump -U "$DB_OWNER" -d "$DB_NAME" -Fc > "$BACKUP/before.dump"
   old exec -T postgres createdb -U "$DB_OWNER" -T template0 restore_trial
   old exec -T postgres pg_restore -U "$DB_OWNER" -d restore_trial --exit-on-error < "$BACKUP/before.dump"
   old exec -T postgres dropdb -U "$DB_OWNER" restore_trial
   ```

   Go on only when both restores work. Files are safe without a backup here: the previous volumes are never changed.
10. **Arkbrain, only when stage 4 is not installed yet.** As `memory_owner` on the Arkbrain database, for each tenant UUID, first as a trial and then for real:

    ```bash
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -f scripts/secondfire/memory-labels.sql
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -v apply=on -f scripts/secondfire/memory-labels.sql
    ```

    The totals before and after must match, with no old label left. All zeros means a wrong UUID. Write down that this step was done: going back needs it.
11. Stop the previous project. The first command shows the plan, the second does it.

    ```bash stop
    node scripts/secondfire/cutover-stop.mjs "${FORWARD[@]}"
    node scripts/secondfire/cutover-stop.mjs "${FORWARD[@]}" --apply
    ```

    It sets the previous front door aside as `secondfire-app-before-secondfire`: stopped, off the old network, and never removed. That frees its name and the network. Then it removes the containers of this installation's bot computers, running or stopped, and stops the project, which frees the addresses. Compose does not know those computers, and they would keep writing to the previous volume. Their files stay in the volume. It must end with `is stopped`. When it stops halfway, fix the cause and repeat it.
12. Copy the volumes. The first command shows the plan, the second does it.

    ```bash copy
    node scripts/secondfire/cutover-copy-volumes.mjs "${FORWARD[@]}"
    node scripts/secondfire/cutover-copy-volumes.mjs "${FORWARD[@]}" --apply
    ```

    It must end with `All volumes copied and verified`. When it stops halfway, fix the cause and repeat it.
13. Start PostgreSQL and migrate.

    ```bash migrate
    new up -d --no-build --pull never --wait postgres
    new up --no-deps --no-build --pull never --exit-code-from migrate migrate
    ```
14. Run the memory check of the new version. Every number must be `0`.

    ```bash memory-after
    new "${SQL[@]}" < scripts/secondfire/memory-preflight.sql
    ```
15. **Arkbrain.** Start the service. Then start the new project, still closed:

    ```bash switch
    node scripts/secondfire/cutover-switch.mjs "${FORWARD[@]}" --apply
    ```

    Every published port is now a random port on `127.0.0.1`, printed as `For tests only`. Optional profiles are off, because one of them could be a tunnel.
16. The app must answer through the front door. The command prints nothing when it does; any error means stop here.

    ```bash door-check
    docker exec secondfire-app wget -q -O /dev/null --header "Host: secondfire.app" http://127.0.0.1:8080/app
    ```
17. Test with invented accounts, through an SSH tunnel to the ports of step 15:
    - the public pages and the web app, `/health` on the port of the stack's Caddy, old links and redirects;
    - private and group notes, privacy between spaces and guests, the chat send queue, the audit log;
    - an existing bot computer and a new one: saved logins, files, screen, control, terminal. Open the screen of a computer that was on at the closing: it says that the computer is no longer there, and **Restart** creates it again with its files. One that Pilot's Stop had turned off starts again at once, with its files;
    - the checks of step 14 and `GET /v1/admin/imports` again, all zero.

    The worker already runs scheduled routines here. What they write is not kept if you go back before reopening.
18. **Open the site.** This is the only step that publishes the real ports. After it, only [the second way back](#roll-back-after-reopening) is allowed.

    ```bash open
    node scripts/secondfire/cutover-open.mjs "${FORWARD[@]}" --apply
    ```

    Check from outside, and start the jobs of check 4 with their new names. Run each backup once and check that it holds today's data. Then update the Johnny bridge scripts.

Keep the previous volumes, the `secondfire-aside-*` volumes, the previous front door, the previous images, the previous checkout and the previous files outside it until the owner ends the return window. Only a person removes them.

## Roll back before reopening

Use this when step 18 has not run, at whatever step you stopped. The previous volumes still hold everything, with the previous names, so **do not run the database rollback**. It works also when the migration failed or PostgreSQL is off.

1. Keep the site closed. Stop the Arkbrain service; leave its database running.
2. **If step 10 was done, reverse it.** Arkbrain's database is not copied, so it has the new labels. Run the two commands of step 10 with `direction=reverse`. The totals must match.
3. Start the previous version on its own volumes. It must end with `is running with the version you passed`.

   ```bash rollback-before
   node scripts/secondfire/cutover-rollback.mjs --mode before-reopen "${BACK[@]}" --apply
   ```

   This works also when you stopped before step 11. It takes the new project and its front door away first, which frees the addresses. Then it starts the services that ran before, without those of `KEEP_OFF`, and puts the previous front door back on its network under its own name, still stopped.
4. Start Arkbrain. Test as in step 17, on the port of the stack's Caddy. The previous front door is still stopped, so the public pages can be tested only after step 5.
5. Open the site. This starts the previous front door. Start the jobs of check 4 with their previous names.

   ```bash open-before
   node scripts/secondfire/cutover-open.mjs "${BACK[@]}" --apply
   ```

To try again later, start from step 5. The copy of the first attempt is set aside, not overwritten.

## Roll back after reopening

Use this when step 18 has run. People have written on the new project, so the previous version starts **on the same `secondfire` volumes**. Nothing is copied back, and the project keeps its new name. The volumes of the previous project are older: do not start it.

1. Close the site as in step 7, with the commands of the next step. Pause the jobs. Wait for running work.
2. The memory check of step 14 and `GET /v1/admin/imports` must be zero. Then stop what writes, the bot computers of this installation too, and check again. Step 3 copies the files, and a computer that still writes would spoil the copy.

   ```bash close-new
   docker stop secondfire-app
   new stop caddy web api worker supervisor
   writers --filter label=rakazo.botId | xargs -r docker stop
   ```
3. Stop the Arkbrain service. Back up both databases and prove both restores, as in step 9 but with `new` in place of `old`. Save the files too, because this volume is the only one with the latest ones:

   ```bash backup-new
   new exec -T postgres pg_dump -U "$DB_OWNER" -d "$DB_NAME" -Fc > "$BACKUP/after.dump"
   new exec -T postgres createdb -U "$DB_OWNER" -T template0 restore_trial
   new exec -T postgres pg_restore -U "$DB_OWNER" -d restore_trial --exit-on-error < "$BACKUP/after.dump"
   new exec -T postgres dropdb -U "$DB_OWNER" restore_trial
   if [ -n "$(writers)" ]; then
     echo "STOPPED: a container still uses the files. Repeat step 2."
     false
   else
     docker run --rm -v secondfire_appdata:/files:ro -v "$BACKUP":/backup debian:trixie-slim bash -euc '
       tar -C /files --format=posix --sparse --numeric-owner -cpf /backup/appdata.tar .
       tar -C /files --numeric-owner --compare -f /backup/appdata.tar
       echo "The copy of the files is identical."'
   fi
   ```

   It must end with `The copy of the files is identical`.
4. Give the database its previous names. It is one transaction: it changes everything or nothing.

   ```bash database-back
   node scripts/secondfire/database-rollback.mjs > "$BACKUP/rollback.sql"
   new "${SQL[@]}" < "$BACKUP/rollback.sql"
   ```

   When it fails, do not start the previous version: read the error. The new version can start again with step 6 of [Go forward again](#go-forward-again-after-that). Never use `prisma migrate resolve` here.
5. **If the previous version is older than stage 4,** reverse the Arkbrain labels: the two commands of step 10 with `direction=reverse`.
6. Start the previous version. The front door is the new one, because it joins the network of the project `secondfire`. The previous one stays set aside.

   ```bash rollback-after
   node scripts/secondfire/cutover-rollback.mjs --mode after-reopen "${BACK[@]}" --apply
   ```
7. Start Arkbrain. Test as in step 17. Then open:

   ```bash open-after
   node scripts/secondfire/cutover-open.mjs "${BACK[@]}" --apply
   ```

   Start the jobs with the **new** names: project and volumes did not change.
8. **Put the old project name out of reach.** The files in use, `$OLD_ENV` and the Compose file of the host in `$OLD_HOST`, still name the previous project. A later command that reads them would start the older volumes. Set `COMPOSE_PROJECT_NAME=secondfire` in the first and `name: secondfire` in the second, then check both and remove the old function. Each check must print `1`.

   ```bash retire-old-name
   grep -c '^COMPOSE_PROJECT_NAME=secondfire$' "$OLD_ENV"
   grep -c '^name: secondfire$' "$OLD_HOST/compose.override.yml"
   unset -f old
   ```

   From here on use `new` to look at the project or stop it. To start the previous version again, repeat steps 6 and 7.

## Go forward again after that

No copy is needed: it is an ordinary update of the project `secondfire`. Do not repeat steps 6 to 12 of [Install](#install), because their commands name the previous project. Use these.

1. Tell people, have computer control sessions released, and start no new work. Run the memory check. Every number must be `0`, and `GET /v1/admin/imports` on Arkbrain must list nothing.

   ```bash memory-forward
   # Only if the version that is running is older than stage 5. Otherwise the command of step 14:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | new "${SQL[@]}"
   ```
2. Close the site as in step 7 of Install, and check from outside. Pause the jobs. Wait for running work, stop what writes, the bot computers too, and repeat both checks.

   ```bash close-again
   docker stop secondfire-app
   new stop caddy web api worker supervisor
   writers --filter label=rakazo.botId | xargs -r docker stop
   ```
3. Stop the Arkbrain service. Back up both databases and the files again, as in step 3 of the way back: set `BACKUP` to a new empty folder first.
4. If you reversed the Arkbrain labels on the way back, run step 10 of Install again.
5. Stop the project, never with `-v`. Then migrate and run the memory check of the new version. Every number must be `0`.

   ```bash forward-migrate
   new --profile '*' down
   new up -d --no-build --pull never --wait postgres
   new up --no-deps --no-build --pull never --exit-code-from migrate migrate
   new "${SQL[@]}" < scripts/secondfire/memory-preflight.sql
   ```
6. Start Arkbrain. Start the new version, still closed. The mode is `after-reopen` here too: it starts the version you pass on the `secondfire` volumes.

   ```bash forward-start
   node scripts/secondfire/cutover-rollback.mjs --mode after-reopen "${FORWARD[@]}" --apply
   ```
7. Test as in step 17 of Install, then open.

   ```bash forward-open
   node scripts/secondfire/cutover-open.mjs "${FORWARD[@]}" --apply
   ```

   Start the jobs. The environment file in use is `$NEW_ENV` again.

## When the owner ends the return window

From here on there is no way back, so a person removes what was kept for it. No script does.

1. Check that the site runs on the project `secondfire`, and that a backup of its database and of its files was restored on trial.
2. In the repository, remove the full rehearsal: `.github/workflows/secondfire-full-rehearsal.yml`, and `run.mjs`, `client.mjs`, `data.mjs` and `previous-install.mjs` in `scripts/secondfire/rehearsal/`. It builds four images at every change of the production Compose files, and proves only a move that is over.
3. On the host, remove one by one, by name: the container `secondfire-app-before-secondfire`, the volumes of the previous project, the `secondfire-aside-*` volumes, the previous images, the previous checkout and the previous files outside it. Look at each one before you remove it.
4. Turn the image cleanup on again.

## If something stops

- **`It did not finish`** or **`An earlier command did not finish`**: remove the cause, then repeat the command it names. When the connection to the host dropped, first check with `ps aux | grep 'docker compose'` that nothing of the interrupted command still runs. Before step 18, [Roll back before reopening](#roll-back-before-reopening) works too.
- **`This is the Docker of`** or **`Pass --expect-docker`**: the shell reaches another Docker. Look at `docker context show` and `DOCKER_HOST`. Change `DOCKER_NAME` only when you are sure that the name printed is this host.
- **`Not running any more`** or **`was not started closed`**: something stopped after the test. Run the command it names, test again, then open.
- **`are of another version`**: you passed the files of the version that was not tested. On the way back use `BACK`, going forward use `FORWARD`.
- **`not back in its place`**: repeat step 3 of [Roll back before reopening](#roll-back-before-reopening).
- **`so it is not its front door`**: `--previous-door` names a container of something else. Correct `DOORS`.
- **`Written twice in the environment file`**: delete one of the two lines.
- **`An earlier helper is still running`**: a script was killed, but its copy goes on. Wait, or run the `docker rm -f` it prints, then repeat.
- **`changed after the copy`**, **`is not the one that was copied`** or **`record of the copy is incomplete`**: before step 18, repeat step 12, then 13 and 14. When PostgreSQL of the new project already runs, first take it down with `new --profile '*' down`, never with `-v`. After step 18, change nothing and ask for help.
- **`already exists and was left alone`**: a safety copy with that name exists. Repeat the command; it uses a new name.
- **`holds the addresses`**: a container that no script knows is still on an old network, running or stopped, often a bot computer of another install or a tool started by hand. The message names it. Take it off that network with `docker network disconnect <network> <container>`, then repeat. If it names no container, the network belongs to another project: do not remove it before you know whose it is.
- **`are off today`** or **`were off before the cutover`**: a service in the files is not running. Add it to `KEEP_OFF`, or pass `--new-service` when it must start.
- **`Pass --previous-door`**: the front door in use was started by hand. Name its container, as in `DOORS`.
- **`no service on ... answers to that name`**: `docker-compose.stack-caddy.yml` is missing from the list of files.
- **`Missing on this host`**: a file or folder that a service mounts is not there. Docker would make an empty folder in its place.
- **`Run cutover-stop.mjs`**: step 11 is missing, or a bot computer was started after it. Repeat step 11.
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
