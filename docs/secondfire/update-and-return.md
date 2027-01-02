# Update a server and go back

After the database function permissions migration, restart every API and worker instance before reopening the site.

For an ordinary update of an install whose Compose project is already called `secondfire`: from 0.41.0 (`1f5e0ea112`) directly to 0.43.0, and the ones after it. The move from another project name is in [install-and-rollback.md](install-and-rollback.md).

The commands with a name after `bash` are the ones that `.github/workflows/secondfire-update.yml` runs, exactly as written, on an invented install as large as a real one.

The update works in place, on the same project, volumes and database. It copies the database and the settings, not the files. With the site closed it saves the database, proves the backup, migrates, and starts the new version for a test that only you can reach.

- Never print the environment files or the output of `docker compose config`: they hold secrets.
- Between `apply` and `open` or `return`, start and stop nothing by hand.
- The scripts only check until you add `--apply`. They print how long each part takes.
- When something goes wrong before the test, `update-apply.mjs` goes back by itself and opens the site on the version from before. If it was killed, one command does it: [Go back](#go-back).

In the rehearsals the site was closed for about two minutes, without your test and the wait for running work, and for less than one minute to go back.

## Until when you can go back

| When                                     | What going back does to the data                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| While the new version waits for its test | The site is closed. An incompatible database can be restored from the backup.                                                              |
| After opening with a way back            | The immediate return keeps what people wrote in the database and files.                                                                    |
| After one more update                    | Undo the latest update first. A second return needs a saved earlier step and a compatible database. Older records may have no second step. |

Going back does not undo everything. These stay as the new version left them:

- **Files that the new version changed, replaced or removed.** No copy of them exists. `update-apply.mjs` lists those of the start, and then the site does not open. What it changes after the site opened is not looked at.
- **Rows that its migrations wrote again or removed.** `update-check.mjs` names their tables.
- **Arkbrain, and an external object store.** They are outside the backup. When the backup takes the place of the database, they hold also what came after it.
- **What was already sent out,** such as messages, mail and jobs of the worker.
- **The tables that its migrations added.** `space-transfer`, which moves Spaces between installs, works only with the program of the same version as the tables of the database. The one from before refuses a table it does not know, so that nothing is left behind unnoticed. This is wanted, and it holds for every table a version adds. After going back, move a Space only once the newer version runs again.

Before returning from 0.50.0, finish or cancel every open chunked upload. The previous version does not remove unfinished pieces. Once the site has opened on the new version, the return checks for spendable restricted credits before closing the site and again after stopping all services that write. A return that keeps the database needs an image that contains `20270402000000_credit_kinds` while such a balance remains. The migration can still be in the database while 0.47.1 is running. To return to that version after opening, use the credits for their permitted services or wait for them to expire. If a balance appears while the site is closing, the return stops and reopens the new version with the same held migrations. If reopening is interrupted, fix the cause and repeat `update-return.mjs --apply`. The return stays unfinished until the stack proxy and front door answer on their published TCP ports. An update that failed before opening can return to the version that was already running. With `--from-backup` the current database is set aside and the credit check does not stop the restore. During the update, the previous API and workers stop before migration. The new worker starts when the site opens.

The table holds when `update-check.mjs` prints `Way back: open`. When it prints `Way back: ONLY UNTIL THE SITE OPENS`, the version of today cannot work with the new database. It lists why, and stops. After the site opens on such an update, only the backup is left: everything written after it is lost. Only the owner can accept that, with `--accept-no-return`.

**The list of migrations.** A migration that removes something marks itself with `-- deferred` and waits for a later update, so that the version before it still works. Without `RAKAZO_DEPLOYED_MIGRATIONS` it waits only once, and every start of the api runs the migrations: the second start removes the data. In 0.42.0 it is `20270313000000_drop_trial_model_picker`, and 0.41.0 cannot sign anybody in without that column. So the list of the version in use goes in the new environment file, where every later start finds it. The scripts refuse an environment file without it.

### From 0.47.1 to 0.50.0

This 0.50.0 tree has 602 migration folders. A 0.47.1 image knows 588 of them. Read the actual plan in step 6. The full list runs every removal that is still waiting. Use the reduced list for a server that still needs to keep the six removals waiting.

The list that leaves the six removals waiting is the one to publish. From 582 names, twelve migrations run and eight wait. Afterwards 594 of the 602 are finished, and the eight are still waiting. The return keeps those 594. The same list of 582 then runs none, and the eight stay waiting.

| Already applied                           | Run now | Wait | Finished afterwards |
| ----------------------------------------- | ------- | ---- | ------------------- |
| 582, the six left out                     | 12      | 8    | 594 of 602          |
| 586, only the two March 25 names left out | 12      | 4    | 598 of 602          |

From 582 the eight that wait are the six removals plus `20270329000000_drop_billing_entry_service_kind` and `20270329000001_secondfire_home_send_guard`. From 586 the four that wait are the two March 25 names plus those two later drops. The billing trigger keeps older paid services labeled correctly. Home reservations remain unavailable until their guard runs.

From the migration folders, a full list from 582 runs 18 and waits 2, from 586 runs 14 and waits 2, and from 588 runs 12 and waits 2. The two that wait on a full list are the two later drops. From 0.44.1 at `1d61ff27219580487f1ab1297f651ddfb4c233d0`, with all 557 of its migrations applied, 37 run and eight wait. From 0.47.0 also account for the function permissions migration if it has not run.

**Choose whether to keep the older return.** To keep it, use the reduced list below. Do not pass `--end-previous-return`. That option runs removals that are in the list and closes the older return. Restoring that version's backup drops everything written after the backup. Only the backup would remain. Check `Way back` separately for the immediate return. The option never waives the data checks.

### From 0.47.1 to 0.50.0 while six removals stay waiting

Use this when the owner wants the 0.50.0 program and still wants to return to 0.47.1. None of these six run:

- `20270319000001_drop_ai_data_legacy`
- `20270319010001_drop_routine_trigger_columns`
- `20270320000002_secondfire_callback_rule`
- `20270320000003_retire_tasks`
- `20270325000000_drop_computer_allowance_grants`
- `20270325000000_pilot_login_without_proof`

`secondfire_callback_rule` and `retire_tasks` wait together or run together. The second validates the foreign key the first creates. The check stops when one would run and the other would wait.

On a database where the four older names already finished, take out only the two March 25 names. On a database where all six are waiting, take out all six. They must already be rows of `_deferred_migrations`, and nobody may have tried them, not even a try that was rolled back. The check refuses every other name left out of the list, in the same way as before.

After step 5 has written the full list, take out only the two March 25 names when those are the ones still waiting:

```bash march25
removed="20270325000000_drop_computer_allowance_grants 20270325000000_pilot_login_without_proof"
kept=",$migrations,"
missing=
for name in $removed; do
  case "$kept" in
    *",$name,"*) kept=${kept/",$name,"/,} ;;
    *) missing="$missing $name" ;;
  esac
done
kept=${kept#,}
kept=${kept%,}
[ -z "$missing" ] && [ -n "$kept" ] &&
  { sed '/^RAKAZO_DEPLOYED_MIGRATIONS=/d' "$NEW_ENV" && printf '\nRAKAZO_DEPLOYED_MIGRATIONS=%s\n' "$kept"; } > "$NEW_ENV.next" &&
  mv "$NEW_ENV.next" "$NEW_ENV" ||
  { echo "STOPPED: $NEW_ENV was not changed${missing:+, missing:$missing}" >&2; false; }
```

When all six are waiting, use this block instead. It removes those six names and no others.

```bash six
removed="20270319000001_drop_ai_data_legacy 20270319010001_drop_routine_trigger_columns 20270320000002_secondfire_callback_rule 20270320000003_retire_tasks 20270325000000_drop_computer_allowance_grants 20270325000000_pilot_login_without_proof"
kept=",$migrations,"
missing=
for name in $removed; do
  case "$kept" in
    *",$name,"*) kept=${kept/",$name,"/,} ;;
    *) missing="$missing $name" ;;
  esac
done
kept=${kept#,}
kept=${kept%,}
[ -z "$missing" ] && [ -n "$kept" ] &&
  { sed '/^RAKAZO_DEPLOYED_MIGRATIONS=/d' "$NEW_ENV" && printf '\nRAKAZO_DEPLOYED_MIGRATIONS=%s\n' "$kept"; } > "$NEW_ENV.next" &&
  mv "$NEW_ENV.next" "$NEW_ENV" ||
  { echo "STOPPED: $NEW_ENV was not changed${missing:+, missing:$missing}" >&2; false; }
```

Do not run the optional hold block for this update. That block takes out every waiting name, and the check then allows the update only when it would run no migration.

Then run steps 6 and 7 without `--end-previous-return`. `update-check.mjs` reads the migration registry while the site is open, before anyone closes the site. It prints only the finished count, the waiting count and the waiting names. It stops when those names are not the ones this list leaves waiting, or when one of the six was attempted, left unfinished or rolled back. Every name in the list must already be finished. Finished names that are not in the list are accepted only when the new image contains them and they are not one of the six. After a return, the same list of 582 therefore runs none. A list that still includes the six after those later migrations finished does not match the registry: the check names the migrations to leave out, and it does not suggest `--end-previous-return`. It then tries the passage on a temporary copy of the database and removes that copy. Tell the person who runs the server that the program reads the migration registry and tries the passage on a temporary copy. Do not write in the database by hand during the update. Between the last check and migrate the services are stopped, so only a manual connection can write. A row written that way can be removed by a later migration with no further warning. The backup is already taken by then.

Before it accepts the list, the check reads the SQL of the migrations it would run, as that SQL is stored in the new image, and removes comments. It refuses a migration that names an object one of the six still deletes: the legacy AI tables and triggers, the legacy routine columns and compatibility triggers, the task table and its bridge, `computer_allowance_grants`, or both `pilot_logins` and `proof`. It also refuses `CREATE OR REPLACE FUNCTION pilot_new_yes`, `CREATE OR REPLACE FUNCTION public.pilot_new_yes` and `CREATE OR REPLACE FUNCTION "pilot_new_yes"` while the proof removal is waiting, because that removal replaces the function and would overwrite the new definition. Other spellings of these objects, including a name built from several pieces or an escaped string, are not covered. The words `runs` and `routines` alone do not count. `20270330010000_secondfire_result_audience` adds a nullable column on `runs` and a delete trigger on `routines`. The compatibility triggers stay and still fire, so the check accepts that migration. The trial copy remains mandatory either way.

When the check accepts this path it says that these removals stay waiting, that the return to the version in use stays open, whether an earlier return stays possible, and that `--end-previous-return` is not active. It says the earlier return stays possible only when the temporary copy still has what that return needs. `Way back: open` is still required. The same words are printed again when the site opens on the new version. If there is no earlier return on record, the program says so instead of closing one.

The list stays in the new environment file. The migrate service is what applies migrations, on this update and on every later start, and it holds back a deferred migration that the list leaves out. The API does not migrate on its own: it waits until that service has finished. Later starts therefore leave the six waiting. `runs.prompt` stays optional. Tasks, the old routine columns and the old AI consents stay. Creating, changing and deleting a run or a routine still works, including after the return. The return does not undo the new schema. `pilot_logins.proof` stays nullable. A new Pilot yes clears `proof`, because the trigger `pilot_new_yes` still sets it to null. Deleting an organization deletes its computer allowance grants, because that foreign key is `ON DELETE CASCADE`. A required proof column with no value would fail new logins. This path does not make the column required. The limited role can still insert and read its own Pilot logins. Later tables, including the grant table, also grant that role ordinary row changes. Row security is what keeps the grant table operator-only: the limited role sees no grant rows and cannot insert one.

After 0.50.0 the two later drops are also waiting: `20270329000000_drop_billing_entry_service_kind` and `20270329000001_secondfire_home_send_guard`. Do not run them by mistake the next time. Do not rebuild the list from the full image and leave them in it. Do not add `--end-previous-return` to force them. Both are marked `-- deferred`. A later update that runs new migrations while a name outside the six is left out is refused. Do not put those two names back into the list to get past that error: that would run them. The return keeps the finished migrations. Repeating the check with the same reduced list runs nothing and leaves the eight waiting. Putting the six back into the list is refused: the check says the list does not match the registry and names what to leave out. It does not offer `--end-previous-return` for that mistake. Before the next version, rebuild the list from the image that is then in use, keep every migration that already ran, and leave out the six plus these two.

The first return, and a return left halfway, uses the two images. If a setting changed after the update, the return names that setting and which side changed, the new version or the version in use, and continues. It never prints the value. When the setting is an encryption key, the warning says so. A return that already happened still requires the original settings, so the earlier pair stays distinct. The update saves the settings of the new version beside the old ones, in `settings-next`, with the same permissions: the directory is `0700` and each file is `0600`.

Leaving the six names out of the list also means the data checks that guard the March 25 removals do not run, and the older return is not closed. To run the removals later, put the names back and use the path that asks for `--end-previous-return`. Restoring that version's backup drops everything written after the backup.

Before releasing the March 25 removals, stop older writers. Each computer allowance grant needs a matching `computer_allowance_granted` audit event with the same organization, source `computer-allowance:<grant id>` and numeric amount in cents. Reconcile discrepancies against the original records. Ask the data owner how to preserve any saved Pilot login proof, including an empty string. Never invent an event or erase a proof to pass the check. A refusal on the trial leaves the site open. A late write caught after closure reopens the running version and preserves its return. Verify the site and repeat step 6 after reconciliation.

With `BILLING_CONFIGURATION` set, add the hourly computer prices under `kinds.computer.unitPricesUsd` before the update, or the API does not start. `TICKET_BOARD_ENABLED` is gone. `PUSH_PREVIEWS_ENABLED=false` keeps message text and names, the bot's too, out of phone, desktop and browser alerts. They say “New message” in the recipient's language and still open the chat.

**Confirmations that old permissions no longer cover.** From the version that adds [mandatory confirmations](mandatory-confirmations.md), on an installation with `SECONDFIRE_PILOT=1`, every bot asks for a person's yes each time it sends an email or a Mac message, pays or refunds, asks for or forgets a secret, deletes mail, a memory or a skill, or removes an MCP server. This also holds with Pilot off, and in the connected mail and payment apps that the product knows. In those apps every other change asks too, except [a short list](mandatory-confirmations.md#in-an-app-the-product-knows). **Always allow** and **Never ask** no longer cover these actions. A routine that reaches one stops and waits, by default for about 30 minutes. Its owner gets a notification only if their settings allow it. If nobody says yes in time, the action is refused.

Before you update:

- List the routines and the other work without a person, such as webhooks, that send mail, delete mail, pay or change something else in those apps. Tell their owners, and decide who answers. Turn off those that nobody can follow.
- Check that these people receive notifications, or that they open the product within the wait. `UNATTENDED_APPROVAL_EXPIRE_AFTER_MS` changes the wait, from one minute to 30 days.
- Look for apps outside the list of that page, generic API calls and code written by the bot. They keep the ordinary permissions, so set **Always ask** on the connections that need it.

Answer or refuse the waiting cards before you update. Afterwards a card of the old version for a built-in action above still works with **Allow once**, and refuses a permanent yes. For a connected app's action that now needs a mandatory confirmation it takes the answer, but nothing is sent or changed: the old card did not keep what would leave, so the bot has to ask again. After going back to an older version, the old permissions work again, because the update removes none.

**Direct update from 0.44.1 to 0.47.0.** Use the actual migration list from the running image. On the active 0.44.1 line, 18 migrations run and six wait. The two additional deferred migrations preserve the old computer allowance grants and the earlier Pilot sign-in data until the return window closes. Keep the legacy AI decisions, routine triggers and tasks, and defer `20270320000002_secondfire_callback_rule` together with task retirement. The first upgrade verifies both legacy references to tasks before removing the new callback reference to runs and its unique index. The old and new writers share the instruction triggers. Confirm `Way back: open` on a copy before opening. If the check reports another change, stop and investigate it. In particular, a build with saved Pilot sign-ins but without the updated Pilot login key can report a change to `pilot_sign_ins`. Do not bypass the check.

Before closing the return window, drain older writers and check for duplicate task IDs, unpaired tasks and invalid routine filters. The next update rebuilds the unique index while blocking writes to runs. The callback rule sorts after `20270320000002_backfill_run_instructions` and before `20270320000003_retire_tasks`, which validates it and removes the old table. After that, returning to 0.44.1 requires a restore. A fresh install runs the whole sequence and keeps the original schema.

The first upgrade can already discard conflicting consent records. After a return, 0.44.1 may refuse a new acceptance following a refusal or withdrawal. Keep the refusal in force and use the newer version to record a new decision.

**Direct update to 0.43.0.** Use the image that actually runs for the list in step 5. On a database current with 0.41.0, expect seven migrations to run and four to wait. Never substitute the uninstalled 0.42.0 list. The four delayed migrations are:

- `20270313000000_drop_trial_model_picker` removes the column that sign-in reads.
- `20270316000000_drop_routine_items` removes decisions and the setting for remembering items. The new code no longer uses either.
- `20270316000001_external_trigger_old_key_drop` removes only the old unique index. Until then use one configuration per account and event.
- `20270316010000_drop_legacy_boards` removes boards, tickets and comments. A fresh database runs all four immediately. On an existing database the first successful migration run records each name in `_deferred_migrations`. Later runs still wait while the deployment list excludes it.

**Check the worker after opening.** A worker with the content keys copies nonempty boards into shared collections at startup. Check its startup logs and verify an archived and a current ticket in each affected space with an authorized member. Each ticket, its flattened comments and an internal receipt commit together. Attachment links remain text and files retain their permissions. Empty boards, comment identities and edit history, completion dates and assignment links have no equivalent after the drop. Keep the backup. When collections are disabled, the copy still runs. Enable them only by installation choice.

### Recover a missing or changed ticket

A failed copy stops worker startup. Before dropping any table, the migration locks the sources and checks every receipt and destination in the same statement. The error lists ticket IDs only. The worker compares the ticket number and prefix, title, status, priority, description, archive state and ordered comment text with its displayed minute. Names are snapshots. Removing a person or bot, changing a technical timestamp or advancing a board counter does not invalidate a copy.

After a return to 0.41.0, go through the direct update above again using the actual 0.41.0 migration list. The worker adds new tickets. Recheck assignees changed after a return. A reassignment alone leaves the earlier name in the list, so update it there by hand. If the source changed after a copy, the worker adds the new version as a separate row with the same displayed ticket number and moves the receipt to it. This preserves edits in the list. Repeating the copy adds nothing until the source changes again. A receipt from an earlier build with a different format also produces a new row.

1. Save the IDs from `uncopied or changed tickets`. If `update-check.mjs` failed, only a disposable copy was affected. If `update-apply.mjs` failed, wait for the automatic return and verify the previous site is open. If interrupted, follow [Go back](#go-back). Never start a worker with the site closed or change the migration list to force a drop.
2. On the open version that includes this copier, check the worker has its content keys. With the shell from [Prepare](#prepare-with-the-site-open), use `docker compose -p secondfire --env-file "$OLD_ENV" "${OLD_FILES[@]}" restart worker` and inspect the same project's `logs --tail 100 worker`. Look for `Migrated legacy boards to collections` when rows were copied. If the worker reports a space mismatch, stop and have the database owner check the ticket, board and comment space IDs. Never move a row across spaces to clear an error.
3. Match IDs to visible numbers with an owner connection using `SELECT t.id, b."ticketPrefix", t.number FROM tickets t JOIN boards b ON b.id = t."boardId" WHERE t.id IN ('example-id')` with the reported IDs. Ask an authorized member to compare both rows, keep the desired changes in the new copy and archive the superseded row. Leave the receipt intact. Rerun step 6 of Prepare on a fresh trial. Continue only after it passes.

For a **manual migration outside these tools** that returned P3018 or P3009, stop the rollout. A second attempt on the same database can give P3009 without ticket IDs. Read the original failure privately with `SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL`. Our check uses a fresh trial each time.

A lost connection or a lock timeout (five seconds in the deployment runner) can also leave this drop unresolved. Wait for the first attempt to end and the lock to clear. Back up the database and verify all three original tables with `SELECT to_regclass('boards'), to_regclass('tickets'), to_regclass('ticket_comments')`. Only if this drop alone failed, all three tables are intact and the cause is confirmed as the ticket check, an interruption or a lock timeout, run `pnpm --dir packages/db exec prisma migrate resolve --rolled-back 20270316010000_drop_legacy_boards` from the matching checkout with the migration owner's connection. This only clears the failed attempt. Verify compatibility with any other migrations already applied before resuming the previous release. If incompatible, restore the verified backup. Complete the worker copy and trial above before another attempt. Never mark the drop applied by hand.

**From 0.43.0 back to 0.41.0** the data stays, but 0.41.0 does not know some of it. Until you go forward again:

- Old boards and item decisions return as they were. Changes to collections do not flow back to old boards. Do not edit the two copies independently.
- Routines that start from an event of a connected app stay still.
- Credentials that are limited to some bots, and connections shared through a collection, are not shown.
- The choice to turn off voice transcription is not followed.

## Why the files are not copied

An update changes files only if its code does. This is checked twice:

1. **On GitHub,** before the update reaches a server: the rehearsal compares the name, owner, mode, time and content of every file before and after, on about 424,000 files.
2. **On the server:** `update-apply.mjs` writes down every name with the site closed. After the new version started it lists each file from before that is gone, that another file replaced, or whose change time (ctime) moved. Linux moves it at every change, and no program can set it back. What the computers of the bots use is left out, because they go on working. So are the temporary folders that every version empties when it starts.

When it lists files, `update-open.mjs` refuses. Go back, find out what changes them, and plan a copy of those volumes with the site closed: `cutover-save-files.mjs` makes one. No script here puts files back.

### Ownership checks while bot computers run

Use the tools in the new checkout for every step, including a return to 0.41.0. Keep both checkouts and the local `debian:trixie-slim` image through the return window. The tools layer `apps/secondfire/docker-compose.data-init.yml` over the previous stock command automatically. `docker-compose.images.yml` and `docker-compose.standalone.yml` still hold that command, because they must work without a checkout. For a manual start with one of them or with the old files, append `-f "$NEW/apps/secondfire/docker-compose.data-init.yml"` to the Compose files. The old tools alone still run the previous command. A custom ownership command or entrypoint needs its own review.

The site closes without stopping bot computers. Chromium can remove temporary files in their homes at any time. The ownership scan requires `/data` and only changes wrong owners, including the link itself for symlinks. Both file lists skip the mounted homes of running bot computers before entering them. A vanished child is harmless, and a folder made again under the same name is checked again, at most three times. A link in place of a folder stops the check, so it never leaves the volume. For any failure, inspect `data-init` logs privately: they show the whole path inside the volume. Then check the mount, permissions and free space, and correct the cause before repeating the failed step or returning. Never bypass the ownership check.

## Prepare, with the site open

1. Read the changelog between the two versions, and [what old permissions no longer cover](#until-when-you-can-go-back). Get the owner's approval for the window, and pause the image cleanup until the owner no longer needs the way back.
2. Get the new version in its own checkout, and keep the one in use. Build the images from it, and pull the helper image:

   ```bash
   revision=$(git rev-parse HEAD)
   node apps/secondfire/server-dockerfile.mjs |
     docker buildx build --load --file - --build-arg "GIT_SHA=$revision" --tag "secondfire/app:$revision" .
   docker buildx build --load --tag "secondfire/computer:$revision" infra/sandboxes/computer
   docker pull debian:trixie-slim
   ```

   Then compare Chrome in the two computer images. Its version is not fixed: an image holds the one that was current when it was built.

   ```bash
   for commit in "$revision" <commit in use>; do
     docker run --rm --network none --entrypoint google-chrome-stable "secondfire/computer:$commit" --version
   done
   ```

   The first number must be the same. If it is not, stop and ask the owner. After a return the older Chrome opens the profiles that the newer one used, and it can replace `Web Data` with an empty one, without a warning. That file holds the browser's own Google sign-in, form entries and search engines. In a trial from 160 back to 159, the logins to sites, cookies, bookmarks, history and settings stayed.

3. Copy the environment file in use to a new one, mode `0600`, outside the checkout. Set `GIT_SHA`, `RAKAZO_IMAGE_TAG` and `RAKAZO_COMPUTER_IMAGE_TAG` to the new commit. Keep every other value: without the same keys nobody can read the data.

   In the new file set `POSTGRES_IMAGE` to the exact image digest in use, even when the previous checkout supplied it by default. Check the reference with `docker inspect -f '{{.Config.Image}}' secondfire-postgres-1` and verify the image ID against the running container. Keep that pin through the return window. Going back from PostgreSQL 18.7 to 18.6 after migrations can break the next backup restore. Schedule the engine update separately, with a verified backup, after the window closes.
4. Open one `bash` session inside `tmux` or `screen`, so that a lost connection does not end it. Write the values of this host, from `/`:

   ```bash
   DOCKER_NAME=<what docker info --format '{{.Name}}' prints>
   NEW=<checkout of the new version>
   TOOLS=$NEW  # Keep this absolute path for both returns, even when NEW changes.
   OLD=<checkout of the version in use>
   HOST=<folder of the Compose files outside the checkout>
   NEW_ENV=<new environment file>
   OLD_ENV=<environment file in use>
   BACKUPS=<folder for the backups, mode 0700>
   ```

   Then the names built from them. List every Compose file that the host uses, in the same order: `docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' secondfire-api-1` prints them. In `KEEP_OFF` goes each service that is off today and must stay off.

   ```bash shell
   set -o pipefail
   TOOLS=${TOOLS:-$NEW}
   umask 077
   # Full paths: the commands below run from another folder.
   for name in NEW OLD TOOLS HOST NEW_ENV OLD_ENV BACKUPS; do
     case "${!name:-/}" in /*) ;; *) printf -v "$name" '%s/%s' "$PWD" "${!name}" ;; esac
   done
   OLD_FILES=(
     -f "$OLD/infra/compose/docker-compose.prod.yml"
     -f "$OLD/apps/secondfire/docker-compose.pilot.yml"
     -f "$OLD/infra/compose/docker-compose.prod.docker.yml"
     -f "$HOST/compose.override.yml"
     -f "$OLD/apps/secondfire/docker-compose.desktop-downloads.yml"
     -f "$OLD/apps/secondfire/docker-compose.arkbrain-socket.yml"
     -f "$HOST/mail-key.compose.yml"
     -f "$HOST/mail-filter.compose.yml"
     -f "$OLD/apps/secondfire/docker-compose.mobile-updates.yml"
     -f "$OLD/apps/secondfire/docker-compose.stack-caddy.yml"
   )
   # The same files, from the new checkout. Add here what the changelog asks for.
   NEW_FILES=("${OLD_FILES[@]/#$OLD\//$NEW/}")
   KEEP_OFF=(--keep-off model-api --keep-off model-worker)
   UPDATE=(--expect-docker "$DOCKER_NAME" --backups "$BACKUPS" "${KEEP_OFF[@]}"
     --in-use --env-file "$OLD_ENV" "${OLD_FILES[@]}"
     --front-door-file "$OLD/infra/secondfire-app/docker-compose.yml"
     --next --env-file "$NEW_ENV" "${NEW_FILES[@]}"
     --front-door-file "$NEW/infra/secondfire-app/docker-compose.yml")
   cd "$NEW"
   # From here on, a switch of the Docker context in another terminal does not reach this one.
   [ -n "${DOCKER_HOST:-}" ] || export DOCKER_CONTEXT="$(docker context show)"
   echo OK
   ```

   Before proceeding, run `node scripts/secondfire/check-secrets.mjs "$NEW_ENV"` in the new checkout. Stop on a nonzero exit. See [the preflight instructions](CUTOVER.md#install) before changing any credential.

5. Write the list of the migrations of the version in use in the new environment file. The script also checks that `OLD` is really what runs. Without a list it changes nothing:

   ```bash list
   found=$(PREVIOUS_CHECKOUT="$OLD" NEXT_CHECKOUT="$NEW" node scripts/secondfire/cutover-previous-version.mjs \
     --expect-docker "$DOCKER_NAME" --source-project secondfire --target-project secondfire-candidate \
     --env-file "$OLD_ENV" "${OLD_FILES[@]}") &&
     migrations=$(sed -n 's/^DEPLOYED_MIGRATIONS=//p' <<< "$found") &&
     [ -n "$migrations" ] &&
     { sed '/^RAKAZO_DEPLOYED_MIGRATIONS=/d' "$NEW_ENV" && printf '\nRAKAZO_DEPLOYED_MIGRATIONS=%s\n' "$migrations"; } > "$NEW_ENV.next" &&
     mv "$NEW_ENV.next" "$NEW_ENV" ||
     { echo "STOPPED: $NEW_ENV was not changed" >&2; false; }
   ```

   **Optional for a patch with no migrations to run.** The list above lets this update run the migrations that the one before held back. To install a small version and keep them waiting, also run the next block. It takes out of the list only the names that `_deferred_migrations` holds and that nobody ever tried:

   ```bash hold
   waiting=$(docker exec secondfire-postgres-1 sh -c 'psql -XAtq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT name FROM _deferred_migrations WHERE name NOT IN (SELECT migration_name FROM _prisma_migrations)"') &&
     [ -n "$waiting" ] && kept=",$migrations," &&
     { for name in $waiting; do kept=${kept/",$name,"/,}; done; kept=${kept#,}; kept=${kept%,}; } &&
     { sed '/^RAKAZO_DEPLOYED_MIGRATIONS=/d' "$NEW_ENV" && printf '\nRAKAZO_DEPLOYED_MIGRATIONS=%s\n' "$kept"; } > "$NEW_ENV.next" &&
     mv "$NEW_ENV.next" "$NEW_ENV" ||
     { echo "STOPPED: $NEW_ENV was not changed" >&2; false; }
   ```

   The check then says `This update runs no migration`, with the names that go on waiting. It refuses a list that leaves out anything else, and a version that brings a migration to run. The list stays in the new environment file, so later starts hold them too. For a later update that runs migrations, repeat the full list block from the running image and skip this optional block. Leaving out exactly the six recorded removals, or only the two March 25 names when the other four already ran, is the separate path in [From 0.47.1 to 0.50.0 while six removals stay waiting](#from-0471-to-0500-while-six-removals-stay-waiting).

6. Check everything, with the site still open, before you close it. It changes nothing that people use. It reads the migration registry and prints only names and counts. It runs the new migrations on a temporary copy of the database and compares what the version in use needs with what is left, then removes that copy. Tell the person who runs the server that this is what the program does. Do not write in the database by hand while the update is in progress. It needs twice the size of the database free on the Docker disk, and does more work on the disk for some minutes.

   ```bash check
   node scripts/secondfire/update-check.mjs "${UPDATE[@]}"
   ```

   It must end with `Checks passed`. Read the services that will run, the migrations, and the line `Way back`. Repeat it when a version or a setting changes. An external object store is not part of the backup: save it yourself.

7. If `NEW_ENV` has `MESSAGING_ENABLED=true` or a value in `INGRESS_PROVIDER`, the API talks with the outside also while the site is closed: it takes messages from the chat apps and lets the bots answer them, and it opens the public address for webhooks. Before you update, set `MESSAGING_ENABLED=false` and empty `INGRESS_PROVIDER`, and write both values again before step 3 of [Update](#update). What people send in the meantime can be lost: that depends on the chat app.

## Update

1. Close the site, save, migrate, and start the new version closed. The worker first ends the work that it began, for up to 50 minutes: choose a quiet hour.

   ```bash apply
   node scripts/secondfire/update-apply.mjs "${UPDATE[@]}" --apply
   ```

   The backup is in a new folder in `BACKUPS`, with the settings of the version in use. Both hold secrets.
2. Test, while nobody else can enter. The command printed the ports for tests on this machine. The front door must reach the stack:

   ```bash door-check
   docker exec secondfire-app wget -q -O /dev/null --header "Host: secondfire.app" http://127.0.0.1:8080/app
   ```

   Through an SSH tunnel to the port of the front door, sign in with an invented account that has its own space without real connections. Open a chat, an attached file and a computer. A message to a bot is answered here, because the API runs what a person starts, and it uses the model and the tools of that bot for real.

   **The worker is off until the site opens**, because it would run the real jobs that wait, and no way back undoes what they do in other services. Never start it by hand while the site is closed. So routines, retries and everything that starts by itself are not tested here. The rehearsal on GitHub (`.github/workflows/secondfire-update.yml`) starts the workers of both versions on invented data, but runs no routine. Test one right after step 3: with the invented account, make a routine that is due in two minutes and only writes in its own chat.
3. When the test is good, open. When it is not, [go back](#go-back).

   ```bash open
   node scripts/secondfire/update-open.mjs "${UPDATE[@]}" --apply
   ```

4. Turn the image cleanup on again only when the owner no longer needs the way back. The images, the checkout and the environment file of the version before are needed until then.

At the next update, what is `NEW` now becomes `OLD`.

## Go back

**Restoring a backup after returning to 0.44.1.** Prefer the Secondfire backup that includes permissions. If a backup omits permissions, restore it into a new database. Do not use `pg_restore --clean` on the upgraded database with the 0.44.1 provisioning code. Keep access restricted until you have reapplied and verified the current function permissions.

Use the newest checkout for both returns and for the status check after a disconnection. For A → B → C, keep the application and computer images, checkouts, environment files, Compose overrides, front door files, site folders and backups for all three versions. Keep the helper image and record volume too. Save the original paths, file order and services kept off for each pair.

1. For C → B, repeat step 4 with `OLD=B`, `NEW=C` and their environment files. Set `TOOLS` to the absolute path of C.
2. For B → A, repeat step 4 with `OLD=A`, `NEW=B` and their environment files. **Keep `TOOLS` set to C** when rebuilding `UPDATE`. An older script in B can mistake the completed first return for the end of the record.
3. For each pair, run the command below without `--apply` first. Check the version and the database warning, then run it with `--apply`. Do not repeat the list or hold blocks on a return.

```bash return
node "$TOOLS/scripts/secondfire/update-return.mjs" "${UPDATE[@]}" --apply
```

It closes the site, starts the version from before on the same database, and opens. When that version cannot use the database, it puts the backup back by itself, but only if the site was never open on the new version. The other database gets another name and is not deleted.

New records check the images and settings of both sides even when A and B use the same image. Older records can check only the image IDs and may lack the earlier return. If the second step is absent or was explicitly closed, keep the site open and consult the owner before any separate backup restore. Restoring loses subsequent writes.

After the site opened on an update without a way back, it refuses and leaves the site open. When the owner accepts to lose what people wrote after the backup, add `--from-backup`.

## If the connection drops

The command goes on without you, and no second one can start: `apply`, `open` and `return` hold the install for as long as they run. Do not repeat it at once.

1. See if it still works. While this prints a line, wait. It ends by itself, also after a crash of the machine. Never remove this container:

   ```bash
   docker ps -q --filter name=secondfire-update-lock
   ```

2. Prepare the shell again for the pair you were undoing or updating. Keep `TOOLS` on the newest checkout as in [Go back](#go-back). Ask where the update is without changing anything.

   ```bash
   node "$TOOLS/scripts/secondfire/update-return.mjs" "${UPDATE[@]}"
   ```

   | It says                              | What it means                                                                                    |
   | ------------------------------------ | ------------------------------------------------------------------------------------------------ |
   | `Would go back from "started"`       | The new version waits for its test, with the site closed. Go on from step 2 of [Update](#update) |
   | `Would go back from "open"`          | The site is open on the new version                                                              |
   | `There is no update to go back from` | No further step is recorded. Verify which version is running.                                    |
   | `The last update was already undone` | The first return finished. Check the earlier pair with the same newest script                    |
   | Another word after `from`            | It did not finish. [Go back](#go-back)                                                           |

## If something stops

If the function permissions migration reports `Run migrations as the function owner`, verify the migration login and function ownership. The migration rolls back its changes together. After correcting ownership or selecting the right login, use the candidate checkout with `DATABASE_MIGRATION_URL` set to the affected database. For a failed entry in Prisma’s migration history, run this once, then retry the normal update with the same deferred migration list.

```bash
pnpm --dir packages/db exec prisma migrate resolve --rolled-back 20270328000000_secondfire_function_permissions
```

- **`is still working on`**: another script holds this install. See [If the connection drops](#if-the-connection-drops).
- **`turned the worker on while the site is closed`**: something outside these scripts starts containers on this host. Find it and stop it, then start again.
- **`Going back to the version in use`**: the update failed and the site is open again. The reason is after `STOPPED`. Remove it, then start again from `update-check.mjs`.
- **`It did not finish`** or **`An earlier update did not finish`**: run [Go back](#go-back). If it stops too, remove the cause that it prints and repeat it.
- **`did not hold back`**: `migrate` of the new version would remove at its second start what the version in use still reads. Do not go on. Ask for help.
- **`is not the list of the version in use`**: run step 5 of [Prepare](#prepare-with-the-site-open) again, with the right `OLD`.
- **`are not those of the version in use`**: `OLD` or `OLD_ENV` is not what runs today. The way back would start something else.
- **`were not checked on this database`**: run `update-check.mjs` again.
- **`may run none`**: the list keeps some migrations waiting, and the new version brings others. Write the whole list, or install a version without new migrations.
- **`somebody tried them`**: a migration that must wait was started once and did not finish. Also when it is marked as rolled back, it can have changed a part of the database. Do not go on and do not repair it by hand. Ask for help.
- **`The update to go back from went from`**: check both images and both sets of files, including the front door and service choices. Restore the original settings of that pair and keep the newest script.
- **`is not the one of the test`**: the list changed after `update-apply.mjs`. Write it as it was.
- **`cannot be undone once the site is open`**: tell the owner what `update-check.mjs` listed. Do not add `--accept-no-return` by yourself.
- **`must keep their value`**: the new environment file has another key, secret or database address. Copy it from the one in use.
- **`mounts these volumes in another way`**, **`changes the networks`** or **`brings PostgreSQL`**: stop. For a database image change, pin the image in use as in step 3 and repeat the check. Other changes need a procedure of their own.
- **`failed on a copy of your database`**: the new version has a problem with your data. Nothing was changed. Ask for help with the message.
- **`changed ... files from before`**: see [Why the files are not copied](#why-the-files-are-not-copied).
- **`Not enough free space`**: free space on the disk that it names, never by removing a volume.
- **`restore_trial" already exists`**: a check of a backup was interrupted. Remove it: `docker exec secondfire-postgres-1 dropdb -U <owner> restore_trial`.
- **`No such container: secondfire-api-1`**, or another service: after an interruption Docker can leave letters before a name, as in `e3db5e1ffe99_secondfire-api-1`. The service works all the same. `docker ps` shows the name to use.
- **`An earlier helper is still running`**: wait, or run the `docker rm -f` that it prints, then repeat.
- **`do not all use the same store`**, **`Different databases`**, **`they would use`**, **`are off today`**, **`Missing on this host`**: as in [install-and-rollback.md](install-and-rollback.md#if-something-stops).

## What the check does not see

- It compares tables, columns, types, values, rules and functions, what the role of the app may do with each table, and the contents. A new rule closes the way back when it could refuse what the version in use writes, and also when that cannot be told. It does not compare rights on single columns, sequences and functions, triggers, row access rules and views' meaning: the rehearsal on GitHub, which goes back with real images and people, covers those for the version in the pull request.
- The worker of the new version starts only when the site opens. If it does not start, or changes files from before, you see it only then.
- When somebody uses a new function, a row that it wrote can keep the version from before from deleting the one that it points to.
- The API is on also with the site closed. When it starts, it sends Arkbrain the memory changes that wait, finishes deletions of organizations that were left halfway, warns people whose model sign-in is about to expire, and removes from its temporary folders what interrupted copies left. Messaging and webhooks are in step 7 of [Prepare](#prepare-with-the-site-open). With billing or mail turned on, it also does their work.
- It cannot know that the version from before misreads a value that only the new one writes. Read the changelog.
