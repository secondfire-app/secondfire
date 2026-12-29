# Install and roll back stages 3 to 6 together

One ordered list to install stages 3, 4, 5 and 6 on a host, and two short lists to go back. Follow the steps in order. The commands with a name after `bash` are the ones `.github/workflows/secondfire-full-rehearsal.yml` runs, exactly as written, on an invented install. When a command prints `STOPPED`, or a check gives another result, stop there and read [If something stops](#if-something-stops).

**Only for the move to the project name `secondfire`:** from 0.40.0, whose project has another name, to `1f5e0ea112` or a later version. An ordinary update of an install whose project is already called `secondfire` follows [update-and-return.md](update-and-return.md): the scripts of this guide refuse it. [Go forward again](#go-forward-again-after-that) is still part of the move.

Rules that always apply:

- Never print the environment files or the output of `docker compose config`: they hold secrets.
- Never use `docker compose down -v`, `docker volume rm`, `docker volume prune` or `docker rm -v`, and never remove the previous front door, until the owner ends the return window. The previous volumes and the `secondfire-aside-*` volumes are the safety copies.
- Between steps 11 and 18, start and stop the new project only with the commands written here. From the first [copy ahead](#copy-ahead-with-the-site-open) on, never start the project `secondfire` in another way: its volumes are there, but they are not a copy that can be used.
- Keep the database name, roles and passwords as they are.
- The database is the one that api and worker use now. Take its name only from step [Find the database](#find-the-database), never from `POSTGRES_DB` inside the PostgreSQL container: that value stays as it was when the container was made, and can name an old database that is still there. When api, worker and the files do not all name the same database, the scripts stop.
- An `up` that includes PostgreSQL, even only as something that another service needs, makes its container again when its settings changed, and stops the database for everybody. The data stays in the volume. Pass `--no-deps` and name the services, except where a step here starts PostgreSQL on purpose with the site closed.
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

### What the copy guarantees

The long part of the copy runs with the site open, and the last part with the site closed. The last part ends well only when both volumes hold the same names, with the same content, kind, mode, owner, time, extended attributes, symbolic links and names linked to one file.

- **Names and properties** of every file are compared with the site closed.
- **Content.** Files that are new or changed are read on both sides with the site closed. The others were read on both sides during a copy ahead, and are not read again. They count as unchanged only when inode and change time (ctime) are still the same on both sides. Linux moves the ctime at every change, and no program can set it back, so a file with another content but the same size and date is copied again.
- **Not covered.** A disk that damages by itself, after a copy ahead, a file that nobody wrote. Somebody who writes on the disk under the filesystem, or a clock of the host that goes back, by hand or by a jump of the time service, and gives a change the exact time of an earlier one. To cover these too, add `--read-all`: to step 12, and the last part reads every file on both sides, with the site closed for minutes more; or to the last copy ahead, and only the time between the two parts is left uncovered.
- **Not copied,** as before: sockets, the time of the last reading, the labels that the host sets itself (`security.selinux`, `security.ima`, `security.evm`), and the flags of `chattr`. Attributes that only the host can see (`trusted.*`) are not copied and not noticed. A path longer than 4096 bytes stops the copy.
- **Databases** are never copied ahead. A volume with a PostgreSQL cluster is copied whole and read whole on both sides, with the site closed.
- The ctime is trusted on ext4, xfs, btrfs, zfs and f2fs. On other filesystems the last part reads every file.

`cutover-switch.mjs` looks at every name of the previous volumes, with its ctime, and stops when anything changed after the copy, even if it was put back.

## Rehearsals, never on the server

The programs that try things on invented data never run on a server that runs the real site: they start, stop and remove containers there. Run them on GitHub, which starts them on every pull request that needs them, or on a separate machine. On the server, before the day, run only `cutover-preflight.mjs`, which changes nothing.

On a separate machine, put the name that `docker info --format '{{.Name}}'` prints in `EXPECT_DOCKER`. The images must already be there. All need Docker Engine 28 and Compose 2.24.4 or later.

| Rehearsal, in `scripts/secondfire/`                                          | Local images                                                                                       | Free space            |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------- |
| `check-cutover.mjs` and `check-cutover-interruptions.mjs` (Linux)            | `postgres:18`, `debian:trixie-slim`                                                                | 10 GB                 |
| `check-volume-sync.mjs`, strange files and files that change during the copy | `debian:trixie-slim`, `debian:bookworm-slim`, `python:3.14-slim`                                   | 2 GB                  |
| `check-copy-ahead.mjs`, the times with 424,000 files (Linux)                 | `postgres:18`, `debian:trixie-slim`                                                                | 30 GB                 |
| `check-front-door.mjs`                                                       | the Caddy of `infra/secondfire-app/docker-compose.yml`                                             | 1 GB                  |
| `check-memory-labels.mjs` and `check-database.mjs`                           | `postgres:18`                                                                                      | 1 GB                  |
| `rehearsal/run.mjs`, the full one                                            | the app and the computer of both versions, and the ones that `secondfire-full-rehearsal.yml` pulls | 30 GB with the images |

The full one uses the real names and ports, so it needs a machine for itself, and refuses to start where an install already exists.

## Checks on the server, before the day

These facts are only on the host. Reading them changes nothing. Write the answers down.

1. **Project, files, profiles.** `docker compose ls -a` gives the project name. For the API container, `docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' <container>` gives the Compose files and their order. Note every file, including those outside the checkout, and any `COMPOSE_PROFILES`. Order matters: a later file wins.
2. **Versions and name.** `docker version --format '{{.Server.Version}}'` must print 28 or later, for the bridge mode `isolated`. `docker compose version --short` must print 2.24.4 or later, for `!reset` and `!override`. `docker info --format '{{.Name}}'` prints the name for `DOCKER_NAME`.
3. **What stands in front.** Find what sends visitors to the front door and to ports 80 and 443: host proxy, tunnel, firewall or DNS. If the front door is the only way in, closing it closes the site, and the tunnel or proxy needs no change: from outside you then see its error page. Find out how the front door was started. `docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' secondfire-app` prints nothing when it was started by hand with `docker run`: Compose can then neither stop it nor make it again. The scripts set such a container aside and put it back, and never remove it.
4. **Scheduled jobs.** List the timers and cron jobs that name the project, its volumes, its network or its images: backups, monitoring (`RAKAZO_MONITOR_COMPOSE_PROJECT`), image cleanup, restarts. Write the new line for each. A backup that keeps the old name would save the old volume and look healthy. Check which database each backup holds, too: `infra/compose/backup-prod.sh` saves the one that `POSTGRES_DB` names inside the PostgreSQL container. When [Find the database](#find-the-database) prints a note about another name, that is the wrong one until the container is made again. `pitr.sh` saves the whole cluster, so every database, but its commands `enable` and `disable` connect to that same name and fail when it no longer exists.
5. **Space.** Every volume is copied once. The preflight counts files and bytes, measures the space, and estimates how long the files keep the site closed. It opens no file, but looks at every name.
6. **Installed stages.** Note the running commit, the image tags, and which of stages 4 and 5 are already installed. Stage 4 decides step 10, stage 5 decides step 6. Keep the checkout of the running commit in its own folder.
7. **Host folders.** Every folder named in the environment file (downloads, phone updates, Arkbrain socket) must exist. Find the folder of the public site: `docker inspect -f '{{range .Mounts}}{{.Source}} {{.Destination}}{{println}}{{end}}' secondfire-app` prints it next to `/srv/static`. Add `SECONDFIRE_SITE_DIR=<that folder>` to the environment file in use today, because the scripts read it only from there. They stop before they open the site when the folder is missing or empty.
8. **Services that are off.** Compare `docker compose -p <project> ps --services --status running` with the services in the files. A service that is off on purpose must stay off: the scripts start one only when you name it. Note each one for `KEEP_OFF`.
9. **Fixed addresses.** `docker network inspect` shows the addresses of each network. When a Compose file sets them, the new networks cannot exist until the old ones are gone, and an old one goes only when nothing is on it. The preflight lists what must be freed and stops when a container it does not know is in the way.

### Files outside the checkout

A host usually has some. List them with the others, at the same place in the order. The previous files stay as they are, because both ways back read them.

| File                                                  | What changes                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compose file with the differences of this host        | A copy for the new project. Only its first line changes: `name: secondfire`. It comes after the preset, so with the old name every command without `-p` would touch the old project. Keep the same addresses under `networks:`, and the services that are off |
| Compose file for the mail key, and its key file       | Nothing. A key file under `/run` is gone after a restart of the host: check that it is there                                                                                                                                                                  |
| Compose file for the mail filter, and its credentials | Nothing                                                                                                                                                                                                                                                       |
| Caddyfile of the stack (`CADDYFILE_PATH`)             | Nothing, if it reaches the services as `api` and `web`. The folder it imports the downloads from is a path inside the container, and the new Compose files still use the old spelling, so do not rename it                                                    |
| Caddyfile of the front door                           | Replaced by `infra/secondfire-app/Caddyfile`, which reaches the stack as `stack-caddy` instead of by the name of the old container. If yours differs in anything else, bring the difference here first                                                        |
| Environment file                                      | A copy, see step 5. If `TRUSTED_PROXIES` names an old container, change it too                                                                                                                                                                                |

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

Use one `bash` session for the whole day. First the values of this host. Write every folder and file as a full path, from `/`:

```bash
DOCKER_NAME=<name of the Docker of this host, from check 2>
PREVIOUS=<project name from check 1>
NEW=<folder of the new checkout, at the commit of the images to install>
TOOLS=<folder of the checkout with the cutover scripts; the same as NEW unless the images are older>
OLD=<folder of the checkout that runs today>
OLD_PRESET=<folder of the preset in "$OLD">
NEW_HOST=<folder with the new copies of the files outside the checkout>
OLD_HOST=<folder of the files outside the checkout in use today>
NEW_ENV=<new environment file>
OLD_ENV=<environment file in use today>
BACKUP=<empty folder for the backups, mode 0700>
```

Then the names built from them. List **every** file from check 1, in the same order: this is the list of a host with nine files. `docker-compose.stack-caddy.yml` is the tenth, in both lists. The front door needs it, and it changes nothing else.

**When the images are already built from an older commit,** do not build them again. `NEW` is a checkout of the commit in their tag: the Compose files, the front door, `database-rollback.mjs` and the `.sql` files must match the images. `TOOLS` is a second checkout, of the commit with this guide, and only its `cutover-*` scripts are used. For the images of commit `1f5e0ea1121fbfcbe66f5e66250a8d3adb55f538`:

```bash
git worktree add --detach "$NEW" 1f5e0ea1121fbfcbe66f5e66250a8d3adb55f538
docker image inspect -f '{{.Id}}' secondfire/app:1f5e0ea1121fbfcbe66f5e66250a8d3adb55f538 secondfire/computer:1f5e0ea1121fbfcbe66f5e66250a8d3adb55f538
```

The second command must print two lines. In the environment file both tags stay equal to that commit. Skip the first two builds of step 3 of [Install](#install).

```bash shell
# A command that fails inside a pipe counts as failed, and only you can read the files made here.
set -o pipefail
umask 077
# Full paths: the commands below run from another folder.
for name in NEW TOOLS OLD OLD_PRESET NEW_HOST OLD_HOST NEW_ENV OLD_ENV BACKUP; do
  case "${!name:-/}" in /*) ;; *) printf -v "$name" '%s/%s' "$PWD" "${!name}" ;; esac
done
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
# Fills DB_OWNER and DB_NAME. Everything below uses them, and stops while they are empty.
find_database() {
  local found
  unset DB_OWNER DB_NAME
  found=$(node "$TOOLS/scripts/secondfire/cutover-database.mjs" "$@") || return 1
  printf '%s\n' "$found"
  DB_OWNER=$(sed -n 's/^DB_OWNER=//p' <<< "$found")
  DB_NAME=$(sed -n 's/^DB_NAME=//p' <<< "$found")
}
# sql old, sql new: runs the SQL it reads. dump old, dump new: writes a backup.
sql() { "$1" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "${DB_OWNER:?run find_database}" -d "${DB_NAME:?run find_database}"; }
dump() { "$1" exec -T postgres pg_dump -U "${DB_OWNER:?run find_database}" -d "${DB_NAME:?run find_database}" -Fc; }
# Fills RAKAZO_DEPLOYED_MIGRATIONS with what the version in use today already applied. A migration
# that removes something this version still reads waits for a later install, however many times
# migrate runs: going back needs it.
# Empty means not known: migrate then holds back every such migration, but without the variable it
# would hold each one back only once.
find_previous_version() {
  local found
  export RAKAZO_DEPLOYED_MIGRATIONS=
  found=$(PREVIOUS_CHECKOUT="$OLD" NEXT_CHECKOUT="$NEW" node "$TOOLS/scripts/secondfire/cutover-previous-version.mjs" "${BACK[@]}") || return 1
  RAKAZO_DEPLOYED_MIGRATIONS=$(sed -n 's/^DEPLOYED_MIGRATIONS=//p' <<< "$found")
  [ -n "$RAKAZO_DEPLOYED_MIGRATIONS" ]
}
# Runs a command that starts migrate of the new version, or that stops the project just before. The
# api needs migrate, so every start of the project runs it again. It refuses while the list is empty.
with_migrate() { RAKAZO_DEPLOYED_MIGRATIONS="${RAKAZO_DEPLOYED_MIGRATIONS:?run find_previous_version}" "$@"; }
cd "$NEW"
# From here on, a switch of the Docker context in another terminal does not reach this one.
[ -n "${DOCKER_HOST:-}" ] || export DOCKER_CONTEXT="$(docker context show)"
# This must print OK. Otherwise go no further: it says whether this shell reaches another Docker, or
# why $OLD is not the version in use today. Correct the value and run both blocks again.
find_previous_version && echo OK
```

Never start the previous project with `old up`: it would also start the services that are off, and can make PostgreSQL again. The scripts do it.

PostgreSQL publishes no port, so every query goes through `sql old` or `sql new`.

### Find the database

While the site is up, read the database from the containers of api and worker:

```bash database
find_database --of previous "${BACK[@]}"
```

It must end with `DB_OWNER=` and `DB_NAME=`. It also checks that the files in use today would start migrate, api and worker on that same database, and that the owner has all its tables. Write both values down. If the shell is lost while the site is closed, open a new `bash`, run both blocks of [Prepare the shell](#prepare-the-shell) again with the same values, then set `DB_OWNER` and `DB_NAME` by hand to what you wrote. When it stops, do not go on: find out first which database holds the data of today.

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
5. Write the new environment file, mode `0600`, outside the checkout: the current values, `SECONDFIRE_*` names, `RAKAZO_IMAGE=secondfire/app`, `RAKAZO_COMPUTER_IMAGE=secondfire/computer`, both tags equal to the commit, the same `SECONDFIRE_SITE_DIR`, `COMPOSE_PROJECT_NAME=secondfire`, and `POSTGRES_DB` equal to `DB_NAME`. When a Compose file of this host writes `DATABASE_URL` instead, it must write it for `api`, `worker` and `migrate`, with `DATABASE_MIGRATION_URL` for `migrate`. When a setting already had both spellings, keep one line: the preflight refuses a name written twice. Make the copies of the files outside the checkout. Then run the preflight while the site is up:

   Set `POSTGRES_IMAGE` in the new file to the image digest in use, including when it comes from the previous checkout by default. Keep that image for the entire return window. Even a minor downgrade can break a subsequent database copy.

   ```bash preflight
   node "$TOOLS/scripts/secondfire/cutover-preflight.mjs" "${FORWARD[@]}"
   ```

   It must end with `Pre-flight checks passed`. It stops when migrate, api and worker of the new project would not use the database in use today, and prints its name. It also looks for the attached files. When it says that some are in an external object store, plan now how to save that store: no script here does it. When it says that they are missing, find them first. Read every list: the services that will run and those that stay off, the networks to free, the front door to set aside, the volumes. Fix the names it calls old.

### Copy ahead, with the site open

It copies the files while people and bots work, so that the closed site waits only for the differences. It only reads the volumes in use, uses at most one processor, and rests as long as it works. The same holds when it sets aside the database of an earlier attempt. It leaves the databases in use alone. With 420,000 files the first run took up to 18 minutes on test machines. A slower disk needs longer.

Before it looks at the files, and after it copied them, it asks Linux to write to the disk all that still waits in memory, also of PostgreSQL when it is on the same disk. The site does not stop, but for a moment it can answer more slowly.

The first command counts the files and estimates the time with the site closed. The second one copies.

```bash copy-ahead
node "$TOOLS/scripts/secondfire/cutover-copy-ahead.mjs" "${FORWARD[@]}"
node "$TOOLS/scripts/secondfire/cutover-copy-ahead.mjs" "${FORWARD[@]}" --apply
```

It must end with `The copy ahead is done. It is not a finished copy`. Just before, it prints the new estimate. Run the second command again the day before, some hours before, and right before step 6: each run copies only what changed, so the last one leaves little. Close the site only when the estimate fits the window, with the times of the other steps.

- When the site becomes slow, stop it with Ctrl+C and run it with `--rest 3`: it rests three times as long as it works. `--rest 0` never rests.
- It never uses the last 3 GB of the Docker disk, or what `--min-free-gb` says. It stops when others fill the disk in the meantime.
- An interrupted run loses nothing: repeat it.
- After a first attempt that went back before reopening, the volumes that it left are the base. The files are not taken as good: the first run reads them on both sides and replaces what differs, also what the tests of that attempt wrote. The database of that attempt was already migrated, so it is copied to a `secondfire-aside-*` volume, and its place is left empty until step 12.

In the window:

6. Tell people, have computer control sessions released, and start no new work. Run the memory check on the version that is still running. Every number must be `0`; a permission error is not zero. Let that version finish what is pending: never delete rows by hand.

   ```bash memory-before
   # Stage 5 not installed yet, so the tables still have their previous names:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | sql old
   ```

   It reads an earlier commit, so `$NEW` needs the full Git history, not a shallow clone. When stage 5 is installed, use the command of step 14 with `sql old`.

   On Arkbrain, `GET /v1/admin/imports` must list nothing.
7. **Close the site** and check from outside that it is closed. Stopping the front door is enough when check 3 says that it is the only way in. It stays closed until step 18. Pause the jobs from check 4. Wait for running work, then stop everything that writes, and repeat both checks of step 6. The worker waits up to 50 minutes for work it has begun.

   ```bash close
   docker stop secondfire-app
   old stop caddy web api worker
   ```
8. **Arkbrain.** Stop the service. Leave its database running.
9. Back up both databases and restore each backup into a new empty database. For this one, with the attached files:

   ```bash backup
   dump old > "$BACKUP/before.dump"
   node "$TOOLS/scripts/secondfire/cutover-check-backup.mjs" --of previous "${BACK[@]}" --backup "$BACKUP/before.dump"
   node "$TOOLS/scripts/secondfire/cutover-save-files.mjs" --of previous "${BACK[@]}" --backup "$BACKUP"
   ```

   The second command restores the backup into `restore_trial`, counts the rows of every table there and in the database that api and worker use, and removes `restore_trial`. It must end with `The backup holds the database in use`. The third must end with `The copy of the attached files is identical`, or with `nothing to copy` when the database knows no attached file. When it stops because of the external object store, save that store, then repeat only the third command with `--external-store-saved` at its end: it copies what the volume holds and says what is not in the copy. Go on only with all of this, and when the restore of the Arkbrain backup works. The other files, such as those of the bot computers, stay in the previous volumes, which are never changed.
10. **Arkbrain, only when stage 4 is not installed yet.** As `memory_owner` on the Arkbrain database, for each tenant UUID, first as a trial and then for real:

    ```bash
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -f scripts/secondfire/memory-labels.sql
    psql -X -v tenant="<TENANT_UUID>" -v direction=forward -v apply=on -f scripts/secondfire/memory-labels.sql
    ```

    The totals before and after must match, with no old label left. All zeros means a wrong UUID. Write down that this step was done: going back needs it.
11. Stop the previous project. The first command shows the plan, the second does it.

    ```bash stop
    node "$TOOLS/scripts/secondfire/cutover-stop.mjs" "${FORWARD[@]}"
    node "$TOOLS/scripts/secondfire/cutover-stop.mjs" "${FORWARD[@]}" --apply
    ```

    It sets the previous front door aside as `secondfire-app-before-secondfire`: stopped, off the old network, and never removed. That frees its name and the network. Then it stops the project, removes the containers of this installation's bot computers, running or stopped, and frees the addresses. Compose does not know those computers, and they would keep writing to the previous volume. Their files stay in the volume. It must end with `is stopped`. When it stops halfway, fix the cause and repeat it.
12. Finish the copy: what changed since the last copy ahead, and the whole database.

    ```bash copy
    node "$TOOLS/scripts/secondfire/cutover-copy-volumes.mjs" "${FORWARD[@]}" --apply
    ```

    It must end with `All volumes copied and verified`. When it stops halfway, fix the cause and repeat it. Without any copy ahead it works too, but then the site stays closed for the whole copy.
13. Start PostgreSQL, on purpose and with the site closed, and migrate.

    ```bash migrate
    with_migrate new up -d --no-build --pull never --wait postgres
    with_migrate new up --no-deps --no-build --pull never --exit-code-from migrate migrate
    ```
14. Run the memory check of the new version. Every number must be `0`.

    ```bash memory-after
    sql new < scripts/secondfire/memory-preflight.sql
    ```
15. **Arkbrain.** Start the service. Then start the new project, still closed:

    ```bash switch
    with_migrate node "$TOOLS/scripts/secondfire/cutover-switch.mjs" "${FORWARD[@]}" --apply
    ```

    First it looks for changes in the previous volumes since the copy, by the change time of every name, and reads no file. Every published port is now a random port on `127.0.0.1`, printed as `For tests only`. Optional profiles are off, because one of them could be a tunnel. The worker is off too, until step 18: it would run the real jobs that wait, and no way back undoes what they do in other services.
16. The app must answer through the front door. The command prints nothing when it does; any error means stop here.

    ```bash door-check
    docker exec secondfire-app wget -q -O /dev/null --header "Host: secondfire.app" http://127.0.0.1:8080/app
    ```
17. Test with invented accounts, through an SSH tunnel to the ports of step 15:
    - the public pages and the web app, `/health` on the port of the stack's Caddy, old links and redirects;
    - private and group notes, privacy between spaces and guests, the chat send queue, the audit log;
    - an existing bot computer and a new one: saved logins, files, screen, control, terminal. Open the screen of a computer that was on at the closing: it says that the computer is no longer there, and **Restart** creates it again with its files. One that Pilot's Stop had turned off starts again at once, with its files;
    - the checks of step 14 and `GET /v1/admin/imports` again, all zero.

    Use only the invented accounts, in a space of their own without real connections. A message to a bot is answered here, because the API runs what a person starts, and it uses the model and the tools of that bot for real.

    **What needs the worker is not tested here**: scheduled routines, retries, and everything that starts by itself. Never start the worker by hand while the site is closed. The rehearsal on GitHub (`.github/workflows/secondfire-full-rehearsal.yml`) starts the workers of both versions on invented data, but runs no routine. Test one right after step 18: with an invented account, make a routine that is due in two minutes and only writes in its own chat.

    The API is on, and does three things by itself when it starts: it sends Arkbrain the memory changes that wait, which the zeros of step 14 exclude, it finishes deletions of organizations that were left halfway, and it warns people whose model sign-in is about to expire. With `MESSAGING_ENABLED=true` or a value in `INGRESS_PROVIDER`, it also talks with the chat apps and opens the address for webhooks: turn both off in `NEW_ENV` before you start it closed, and on again before step 18.
18. **Open the site.** This is the only step that publishes the real ports. After it, only [the second way back](#roll-back-after-reopening) is allowed.

    ```bash open
    with_migrate node "$TOOLS/scripts/secondfire/cutover-open.mjs" "${FORWARD[@]}" --apply
    ```

    Check from outside, and start the jobs of check 4 with their new names. Run each backup once and check that it holds today's data. Then update the Johnny bridge scripts.

Keep the previous volumes, the `secondfire-aside-*` volumes, the previous front door, the previous images, the previous checkout and the previous files outside it until the owner ends the return window. Only a person removes them.

## Roll back before reopening

Use this when step 18 has not run, at whatever step you stopped. The previous volumes still hold everything, with the previous names, so **do not run the database rollback**. It works also when the migration failed or PostgreSQL is off.

1. Keep the site closed. Stop the Arkbrain service; leave its database running.
2. **If step 10 was done, reverse it.** Arkbrain's database is not copied, so it has the new labels. Run the two commands of step 10 with `direction=reverse`. The totals must match.
3. Start the previous version on its own volumes. It must end with `is running with the version you passed`.

   ```bash rollback-before
   node "$TOOLS/scripts/secondfire/cutover-rollback.mjs" --mode before-reopen "${BACK[@]}" --apply
   ```

   This works also when you stopped before step 11: it then stops every service of the previous project first, because PostgreSQL may have to be made again. It stops when `BACK` names another database than the one in use before. It takes the new project and its front door away first, which frees the addresses. Then it starts the services that ran before, without those of `KEEP_OFF`, and puts the previous front door back on its network under its own name, still stopped.
4. Start Arkbrain. Test as in step 17, on the port of the stack's Caddy. The worker is off here too, until step 5. The previous front door is still stopped, so the public pages can be tested only after step 5.
5. Open the site. This starts the previous front door. Start the jobs of check 4 with their previous names.

   ```bash open-before
   node "$TOOLS/scripts/secondfire/cutover-open.mjs" "${BACK[@]}" --apply
   ```

To try again later, start from step 5 and make a new [copy ahead](#copy-ahead-with-the-site-open). It uses the volumes of the first attempt as a base, and sets its database aside.

## Roll back after reopening

Use this when step 18 has run. People have written on the new project, so the previous version starts **on the same `secondfire` volumes**. Nothing is copied back, and the project keeps its new name. The volumes of the previous project are older: do not start it.

1. Read the database again while the site is up. It must print the same `DB_NAME` as before the move, and checks that the files of the previous version name it too.

   ```bash database-new
   find_database --of new "${BACK[@]}"
   ```

   Then close the site as in step 7, with the commands of the next step. Pause the jobs. Wait for running work.
2. The memory check of step 14 and `GET /v1/admin/imports` must be zero. Then stop what writes, the bot computers of this installation too, and check again. Step 3 copies the files, and a computer that still writes would spoil the copy.

   ```bash close-new
   docker stop secondfire-app
   new stop caddy web api worker supervisor
   writers --filter label=rakazo.botId | xargs -r docker stop
   ```
3. Stop the Arkbrain service. Back up both databases and prove both restores, as in step 9 but of the new project. Save all the files, because this volume is the only one with the latest ones:

   ```bash backup-new
   dump new > "$BACKUP/after.dump"
   node "$TOOLS/scripts/secondfire/cutover-check-backup.mjs" --of new "${FORWARD[@]}" --backup "$BACKUP/after.dump"
   node "$TOOLS/scripts/secondfire/cutover-save-files.mjs" --of new "${FORWARD[@]}" --backup "$BACKUP"
   ```

   It must print `The backup holds the database in use`, and end with `The copy of the files is identical`. For an external object store, do as in step 9. When it says that a container still uses the volume, repeat step 2.
4. Give the database its previous names. It is one transaction: it changes everything or nothing.

   ```bash database-back
   if node scripts/secondfire/database-rollback.mjs > "$BACKUP/rollback.sql"; then
     sql new < "$BACKUP/rollback.sql"
   else
     echo "STOPPED: rollback.sql is not complete. The database was not changed."
     false
   fi
   ```

   When it fails, do not start the previous version: read the error. The new version can start again with step 6 of [Go forward again](#go-forward-again-after-that). Never use `prisma migrate resolve` here.
5. **If the previous version is older than stage 4,** reverse the Arkbrain labels: the two commands of step 10 with `direction=reverse`.
6. Start the previous version. The front door is the new one, because it joins the network of the project `secondfire`. The previous one stays set aside.

   ```bash rollback-after
   node "$TOOLS/scripts/secondfire/cutover-rollback.mjs" --mode after-reopen "${BACK[@]}" --apply
   ```
7. Start Arkbrain. Test as in step 17. Then open:

   ```bash open-after
   node "$TOOLS/scripts/secondfire/cutover-open.mjs" "${BACK[@]}" --apply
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

No copy is needed: it is an ordinary update of the project `secondfire`. Do not repeat steps 6 to 12 of [Install](#install), because their commands name the previous project. Use these. In a new shell, `PREVIOUS` stays the name from before the move, although the previous version now runs as `secondfire`: the shell checks it there.

1. Tell people, have computer control sessions released, and start no new work. Read the database again, now with the files of the new version. Run the memory check. Every number must be `0`, and `GET /v1/admin/imports` on Arkbrain must list nothing.

   ```bash database-forward
   find_database --of new "${FORWARD[@]}"
   ```

   ```bash memory-forward
   # Only if the version that is running is older than stage 5. Otherwise the command of step 14:
   git show 614346b99d:scripts/secondfire/memory-preflight.sql | sql new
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
   with_migrate new --profile '*' down
   with_migrate new up -d --no-build --pull never --wait postgres
   with_migrate new up --no-deps --no-build --pull never --exit-code-from migrate migrate
   sql new < scripts/secondfire/memory-preflight.sql
   ```
6. Start Arkbrain. Start the new version, still closed. The mode is `after-reopen` here too: it starts the version you pass on the `secondfire` volumes.

   ```bash forward-start
   with_migrate node "$TOOLS/scripts/secondfire/cutover-rollback.mjs" --mode after-reopen "${FORWARD[@]}" --apply
   ```
7. Test as in step 17 of Install, then open.

   ```bash forward-open
   with_migrate node "$TOOLS/scripts/secondfire/cutover-open.mjs" "${FORWARD[@]}" --apply
   ```

   Start the jobs. The environment file in use is `$NEW_ENV` again.

## When the owner ends the return window

From here on there is no way back, so a person removes what was kept for it. No script does.

1. Check that the site runs on the project `secondfire`, and that a backup of its database and of its files was restored on trial.
2. In the repository, remove the full rehearsal: `.github/workflows/secondfire-full-rehearsal.yml`, and `scripts/secondfire/rehearsal/run.mjs`. The other files of that folder stay: the rehearsal of the ordinary updates uses them. It builds four images at every change of the production Compose files, and proves only a move that is over.
3. On the host, remove one by one, by name: the container `secondfire-app-before-secondfire`, the volumes of the previous project, the `secondfire-aside-*` volumes, the previous images, the previous checkout and the previous files outside it. Look at each one before you remove it.
4. Turn the image cleanup on again.

## If something stops

- **`It did not finish`** or **`An earlier command did not finish`**: remove the cause, then repeat the command it names. When the connection to the host dropped, first check with `ps aux | grep 'docker compose'` that nothing of the interrupted command still runs. Before step 18, [Roll back before reopening](#roll-back-before-reopening) works too.
- **`run find_previous_version`**: the shell does not know what the version in use applied, so migrate does not start. Run `find_previous_version`, correct the value that its message names, and go on only when both blocks of [Prepare the shell](#prepare-the-shell) end with `OK`.
- **`This is the Docker of`** or **`Pass --expect-docker`**: the shell reaches another Docker. Look at `docker context show` and `DOCKER_HOST`. Change `DOCKER_NAME` only when you are sure that the name printed is this host.
- **`Not running any more`** or **`was not started closed`**: something stopped after the test. Run the command it names, test again, then open.
- **`are of another version`**: you passed the files of the version that was not tested. On the way back use `BACK`, going forward use `FORWARD`.
- **`not back in its place`**: repeat step 3 of [Roll back before reopening](#roll-back-before-reopening).
- **`so it is not its front door`**: `--previous-door` names a container of something else. Correct `DOORS`.
- **`Different databases`**, **`they would use`** or **`Missing or not as expected`**: api, worker, or the files you passed do not all name one database on the PostgreSQL of this project, or do not use the login `rakazo_app`. The message says which. Before the day, look at `POSTGRES_DB` in the environment file and at every Compose file that writes `DATABASE_URL`, and find the database that holds the data of today. Never guess.
- **`do not belong to POSTGRES_USER`**: ask for help before the day. The migration and the way back were tried only with one owner.
- **`not a backup of the database in use`**: the backup is of another database, is incomplete, or something still writes. Check `DB_NAME`, repeat step 7 and make the backup again.
- **`restore_trial" already exists`**: a check of the backup was interrupted. Remove it with `old exec -T postgres dropdb -U "$DB_OWNER" restore_trial`, or `new` in place of `old`.
- **`attached files that should be in the volume`**: the files are not where the app looks for them. Before the day, find out whether they were lost or are in another volume. With the site closed, start the previous version again with [Roll back before reopening](#roll-back-before-reopening), and look for them calmly.
- **`do not all use the same store`**: the app would look for the attached files in another place. Give the new environment file the same `OBJECT_STORAGE_*` settings as today.
- **`Attached files are in the external object store`**: save that store, then repeat the command with `--external-store-saved`.
- **`did not forget the removed computers`**: the database is not the one of the app, or a table is missing. Do not open the site. Read the message, and ask for help.
- **`Written twice in the environment file`**: delete one of the two lines.
- **`An earlier helper is still running`**: a script was killed, but its copy goes on, or a copy ahead is still running. Wait, or run the `docker rm -f` it prints, then repeat.
- **`the copy is not identical`** or **`the original changed during the copy`**: the message names some of the files. Something still writes, or the disk has a problem. Find the container that uses the volume with `docker ps --filter volume=<volume>`, then repeat the command. The previous volumes were not changed.
- **`No space left`** or **`Not enough free space`**: free space on the Docker disk, never by removing a volume of this guide, then repeat the command.
- **`there is no finished copy ahead`**: only a note, but the site would stay closed for the whole copy. Before step 7, run the copy ahead.
- **`The site is closed for the cutover`**: a copy ahead comes too late. Go on with step 12, or go back.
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
- **`already hold data that no cutover put there`**: someone started a project called `secondfire` on this host, or made again a volume of an earlier attempt: the same name is not enough, it must be the very volume that a copy filled. Find out what it holds before anything else. Nothing was changed.
- **`would lose what people wrote`** or **`already opened`**: you are on the wrong list. Use [Roll back after reopening](#roll-back-after-reopening).
- **The migration fails** with `current transaction is aborted`: the tables still have their previous names.
  1. `new logs postgres` shows the real cause, such as an unknown table or a lock timeout.
  2. Remove the cause, then mark the failed attempt so it can run again. Only for a failed migration:

     ```bash
     new run --rm --no-deps migrate pnpm --filter @secondfire/db exec \
       prisma migrate resolve --rolled-back 20270309000000_secondfire_database
     ```
  3. Repeat step 13. If it fails again, roll back before reopening.
- **A computer says `is not this computer's own desktop folder`**: remove only that container with `docker rm -f <container>`, never with `-v`, and open it again from the app.
