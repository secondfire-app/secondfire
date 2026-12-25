# A complete trial install, away from the real site

`scripts/secondfire/trial/` turns an empty Linux machine into an invented install of 0.40.0, so the scripts of a server can be tried with real programs and invented data. Never run it on a machine with a real site: it refuses to start when Docker has any container, volume or network of Secondfire, on or off, whatever the name of its project. Images that are only loaded are fine. No model, mail or messaging service is reached. When you finish, throw the machine away.

## What the machine needs

- Linux, Docker with Compose, Node.js 24, git, and free ports 5381 and 5173. With the usual size, 9 GB for the files and 3 GB free on top, besides the images.
- This repository, and a second checkout of it at commit `7697c1408c` (0.40.0).
- These images, already loaded. The command never builds or downloads one, and names those that are missing: `secondfire/app` and `secondfire/computer` with the full commit of 0.40.0 as tag, the PostgreSQL and Caddy images named in the Compose file of 0.40.0, `busybox:1`, `caddy:2.11.9`, `debian:trixie-slim`. `.github/workflows/secondfire-trial-install.yml` shows how to make the first two.

## 1. Prepare the install

```bash
export EXPECT_DOCKER="$(docker info --format '{{.Name}}')" TRIAL_DIR=/srv/trial
PREVIOUS_CHECKOUT=/srv/secondfire-0.40.0 node scripts/secondfire/trial/prepare.mjs
```

It makes:

- `marta@example.com` with full access, and `ada@example.com` and `elena@example.com` with limits: they see only what the server grants, and a new chat answers 403;
- two bots with the computer on. A program writes without a pause in Marta's. The other one is Elena's only bot, with a `.bash_history` in its folder;
- a check that runs `true` on time, without a model, and writes one line in its chat at every start;
- many files in the volume of the app.

Passwords are in `$TRIAL_DIR/accounts.json`, which only its owner can read. They are never printed. `$TRIAL_DIR/guide-values.sh` has the values for [the guide](install-and-rollback.md), with the names of the services that are off and of the Compose files.

| Setting                                                                | Usual value                                                         | What it changes                                                                                                                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FILES`, `GIGABYTES`                                                   | `416000`, `9`                                                       | number and size of the files                                                                                                                                                        |
| `CHECK_EVERY_MINUTES`                                                  | `5`                                                                 | how often the check starts, from 5                                                                                                                                                  |
| `CHECK_DUE_MINUTES`                                                    | the same                                                            | minutes from the end of the preparation to the next start                                                                                                                           |
| `ACCOUNT_ADDRESSES`                                                    | the site                                                            | where an account enters: `ada=https://one.example,elena=https://two.example`                                                                                                        |
| `RAKAZO_EXTRA_AUTH_ORIGINS`, `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS` | none                                                                | additional addresses, with commas. The address of an account must be in both                                                                                                        |
| `OFF_SERVICES`                                                         | `model-api:api,model-worker:worker`                                 | services that stay off. `name:api` makes one that sleeps beside `api`; a name alone is a service of your Compose files. The first was started and stopped, the others never started |
| `HOST_COMPOSE_FILES`                                                   | `compose.override.yml,mail-key.compose.yml,mail-filter.compose.yml` | names of the host's own Compose files, in order. `mine.yml=compose.override.yml` gives another name, `more.yml=/full/path.yml` adds a file                                          |
| `ARKBRAIN_SOCKET_DIR`, `ARKBRAIN_SOCKET_NAME`, `ARKBRAIN_SOCKET_GID`   | `$TRIAL_DIR/memory-socket`, `memory.sock`, your group               | folder and name of the socket of Arkbrain, and the group that may open it                                                                                                           |
| `IMAGE`, `PREVIOUS_TAG`, `NEXT_TAG`, `NEXT_CHECKOUT`                   | `secondfire/app`, 0.40.0, the version to install, this checkout     | names for the images and for the guide                                                                                                                                              |

Keep the values of a real host in a file outside the repository, and load it in the shell before the command.

The limits hold on the address of the site. In 0.40.0 they do not apply to an account that enters from an additional address.

If the preparation fails after it started, start again on another empty machine.

## 2. Queue the note for Arkbrain

Right before the site closes:

```bash
node scripts/secondfire/trial/queue-note.mjs
```

It works only in the install made in `$TRIAL_DIR`. The note waits until something answers on the socket. To let a real test Arkbrain accept it, give its key in a file with `ARKBRAIN_KEY_FILE`, and its tenant with `ARKBRAIN_TENANT`.

## 3. Take photographs and compare them

```bash
node scripts/secondfire/trial/photograph.mjs take before.json
node scripts/secondfire/trial/photograph.mjs take after.json
node scripts/secondfire/trial/photograph.mjs compare before.json after.json
```

A photograph has only counts and times: rows of each table, files and bytes of each volume, jobs that wait and that started, services of the site and front door, computers of the bots. It changes nothing, and it never replaces a file. The comparison says what increased, decreased or stayed the same, and how many times the check started. A service that turned off, disappeared or is new has a line of its own; one that is off in both photographs is listed as such, and another name of the project is no difference. With the database off, that part is marked as not compared. So are the services when one photograph comes from the first version of this command, which did not count them. When both the previous and the new project have a database that is on, choose one with `PROJECT`.

## Remove it

When nobody needs an install of 0.40.0 any more, remove `scripts/secondfire/trial/`, its test, its workflow and this page. The trial uses files of `scripts/secondfire/rehearsal/`, so remove it before or together with them.
