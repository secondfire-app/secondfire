# Connect a local Arkbrain

An organization owner enters the address and administrator key under Arkbrain in Organization settings. Secondfire stores the key encrypted. The installer authorizes local destinations separately from those organization settings.

## Unix socket on the Docker host

1. Start Arkbrain with a socket in its own directory. Give the service ownership of the directory, use mode `0750` for the directory and `0660` for the socket, and assign a dedicated group. Use a real absolute path with no symbolic links. Keep the directory writable only by the service owner.
2. Set the following values in the Compose environment file. These are sample paths and a sample group ID.

   ```dotenv
   SECONDFIRE_ARKBRAIN_SOCKET_DIR=/run/arkbrain-example/api
   SECONDFIRE_ARKBRAIN_SOCKET_GID=12345
   SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS=/run/arkbrain-example/api/arkbrain.sock
   ```

   `SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS` takes comma-separated, exact absolute paths. Every socket must be visible to both processes. The override mounts the dedicated directory read-only at the same path and adds the numeric group to `api` and `worker`. The directory mount exposes the new socket if Arkbrain recreates it in place.
3. Append `-f apps/secondfire/docker-compose.arkbrain-socket.yml` after the existing Compose files, including in the installed service command. Run `config --quiet`, then recreate `api` and `worker` with `up -d --no-deps --no-build --pull never --wait --force-recreate api worker`. Check API readiness, the supplementary group, and the socket from each container using its normal service user. A connection to the socket should succeed from both.
4. In a trial organization, enter `http+unix://%2Frun%2Farkbrain-example%2Fapi%2Farkbrain.sock` using the percent-encoded socket path and the test tenant's administrator key. The HTTP host is `localhost`. Test a read in that organization and check that the worker completes directory sync.
5. To withdraw the mount, first decide with the owner what to do with the linked organization's memory. Restore the Compose command and environment file from before the change, recreate `api` and `worker`, and verify that the supplementary group and socket mount are gone.

## TCP alternatives

Public addresses use HTTPS. For an Arkbrain TCP listener on the same host, pass `SECONDFIRE_ARKBRAIN_ALLOWED_PRIVATE_URLS` to `api` and `worker` through the service environment. Its value is a comma-separated list of exact origins with numeric IP addresses, such as `http://127.0.0.1:8765,https://192.168.10.11:8765`. Omit trailing slashes and default ports. HTTP works only on loopback. `localhost` over HTTP is stored as `127.0.0.1`. Container loopback reaches the container's own network namespace. The Unix socket is suitable when the service and Secondfire use different namespaces.

The Arkbrain lists apply only to Arkbrain. Leave `MCP_ALLOW_PRIVATE_ENDPOINT` unset when adding Arkbrain access.

## Local verification

Use a disposable archive of Arkbrain `f39823d` and a disposable PostgreSQL 17 or newer. Run the Arkbrain migrations as the superuser who owns its `memory` schema. Provision a test tenant and listen only on a Unix socket. Run the integration test with `SECONDFIRE_TEST_ARKBRAIN_SOCKET` set to the absolute path and `SECONDFIRE_TEST_ARKBRAIN_KEY_FILE` set to the file containing the test administrator key.

```sh
env -u GIT_DIR -u GIT_WORK_TREE pnpm exec vitest run \
  packages/adapters/src/providers/memory/arkbrain/secondfire-arkbrain-socket.integration.test.ts
```
