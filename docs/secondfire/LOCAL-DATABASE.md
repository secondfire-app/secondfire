# Local trial database

Use this to prepare a disposable local PostgreSQL database for the Secondfire product suites. Keep the environment free of keys and URLs from other environments. The database is separate from any install.

Use Node 24 and a local PostgreSQL that provides `initdb`, `pg_ctl` and `psql`, on a free port chosen below. The commands were last exercised with Node 24.22.3. The December 2026 report used PostgreSQL 16.15; the install path in [CUTOVER.md](CUTOVER.md) uses PostgreSQL 18 inside the container. Either is fine for this disposable instance as long as the client tools match the server.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate

pilot_dir=$(mktemp -d /tmp/secondfire-pilot.XXXXXX)
pilot_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
initdb -D "$pilot_dir/db" -U postgres -A trust --no-locale --encoding=UTF8
pg_ctl -D "$pilot_dir/db" -l "$pilot_dir/postgres.log" \
  -o "-h 127.0.0.1 -p $pilot_port -k $pilot_dir" -w start
psql "postgresql://postgres@127.0.0.1:$pilot_port/postgres" \
  -X -v ON_ERROR_STOP=1 \
  -c 'CREATE ROLE pilot_owner LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS' \
  -c 'CREATE DATABASE secondfire_pilot OWNER pilot_owner'

pilot_db_package="$pilot_dir/workspace/db"
mkdir -p "$pilot_db_package/prisma/migrations"
cp packages/db/package.json packages/db/prisma.config.ts "$pilot_db_package/"
cp packages/db/prisma/schema.prisma "$pilot_db_package/prisma/"
cp -R packages/db/prisma/migrations/. packages/secondfire/migrations/. "$pilot_db_package/prisma/migrations/"
ln -s "$PWD/packages/db/node_modules" "$pilot_db_package/node_modules"
export RAKAZO_DB_PACKAGE_DIR="$pilot_db_package"
export DATABASE_MIGRATION_URL="postgresql://pilot_owner@127.0.0.1:$pilot_port/secondfire_pilot"
export DATABASE_URL="postgresql://pilot_app:pilot-test@127.0.0.1:$pilot_port/secondfire_pilot"
corepack pnpm db:migrate

SECONDFIRE_PILOT_VERIFY=1 VERIFY_DATABASE=1 corepack pnpm exec vitest run \
  packages/testkit/src/product/secondfire-pilot.postgres.test.ts \
  packages/testkit/src/product/secondfire-johnny.postgres.test.ts
pg_ctl -D "$pilot_dir/db" -w stop
```

`DATABASE_URL` is the application login. It must not be a superuser and must not bypass row security. `DATABASE_MIGRATION_URL` is the migration role.

The memory migration suite (`organization-memory-migration.postgres.test.ts`) also needs `DATABASE_MIGRATION_URL`: it adds and removes a check on the archive table to force an archive failure. It runs against a fresh Arkbrain tenant with special categories allowed, so the test classifier refuses one fixture note, and a second empty tenant of the same Arkbrain whose administrator key is in `SECONDFIRE_TEST_ARKBRAIN_SECOND_KEY_FILE`.

Run the Arkbrain suites against the pinned Arkbrain contract on PostgreSQL 17 or newer. Apply all Arkbrain migrations with the superuser who owns its `memory` schema. Both suites use an offline classifier that flags sentences containing “quercia”. Start the test application with an injected `Store` and classifier using Arkbrain's `tests/test_phase2.py` as a reference. Use a disposable label key and offline recognizer for the external agents, following `tests/test_protected_send.py`. Enable enclave access on the directory suite tenant. The suite reads Reserved memory with the enclave agent and grants and withdraws external consent through Secondfire with its fixture persons’ human keys. Set `SECONDFIRE_TEST_ARKBRAIN_OWNER_DSN` to the migration superuser connection of the disposable Arkbrain database to test a real first-batch lock timeout, a later statement timeout, and completion after multiple responses. Start the test service with batch size 1 and a budget of 100 to 800 ms for that case. Use the defaults for an install. Use separate fresh tenants for the directory suite, migration suite and its second destination.

The product command above is the suite named in the map under `tests`. A wider local run can also include `packages/secondfire/src` when you are changing the pilot package.

For a browser look at the same database, start the API and the web with `SECONDFIRE_PILOT=1` in both. On the API use `ANALYTICS_PROVIDER=none`, `RAKAZO_LIVE_MODEL_CATALOG=off`, `SANDBOX_PROVIDER=fake`, `RAKAZO_MODEL_PROVIDER_ALLOWLIST=local`, `RAKAZO_LOCAL_MODELS=cedro` and `RAKAZO_LOCAL_MODELS_URL` pointing at a local emulator under `/v1`. The default model uses `PI_DEFAULT_PROVIDER=local`, `PI_DEFAULT_MODEL=cedro` and `PI_DEFAULT_CREDENTIALS=host`. On the web set `VITE_DEFAULT_UI_LOCALE=it` and `RAKAZO_THEME="$PWD/apps/secondfire/theme.json"` from the repository root.

The manual walkthrough is [PRODUCT-CHECK.md](PRODUCT-CHECK.md). The install preset is [PRESET.md](PRESET.md).
