import { randomUUID } from "node:crypto";
import Docker from "dockerode";
import { expect, it } from "vitest";
import { computerHomeStorage, containerCreateOptions } from "./computer-spec.js";

/** A real local Engine checks the same named-volume subpaths the installed supervisor gives its computers. */
it.skipIf(process.env.VERIFY_KOALA_COMPUTER_DOCKER !== "1")(
  "la shell di Anna e i programmi di Bruno vedono soltanto il proprio disco",
  async () => {
    const socket = process.env.DOCKER_HOST ?? "unix:///var/run/docker.sock";
    if (!socket.startsWith("unix:///")) throw new Error("La prova richiede Docker locale.");
    const docker = new Docker({ socketPath: socket.slice("unix://".length) });
    const image = "postgres:18";
    await docker.getImage(image).inspect(); // This test uses an existing local image; it never pulls one.
    const apiVersion = (await docker.version()).ApiVersion;
    const fixture = "koala-giro12-dischi-" + randomUUID();
    const volume = await docker.createVolume({ Name: fixture, Labels: { "koala.test": fixture } });
    const inspect = {
      Mounts: [{ Type: "volume", Name: fixture, Destination: "/koala-dati" }],
    } as Docker.ContainerInspectInfo;
    const ana = "chat-" + randomUUID(),
      bruno = "chat-" + randomUUID();
    const run = async (options: Docker.ContainerCreateOptions) => {
      const container = await docker.createContainer({
        Image: image,
        Labels: { "koala.test": fixture },
        ...options,
      });
      try {
        await container.start();
        const result = await container.wait();
        expect(result.StatusCode).toBe(0);
      } finally {
        await container.remove({ force: true, v: true });
      }
    };
    const inHome = async (home: string, entrypoint: string[], args: string[]) => {
      const storage = await computerHomeStorage(
        "/koala-dati/homes/" + home,
        "/koala-dati",
        inspect,
        async () => apiVersion,
      );
      const computer = containerCreateOptions({
        ...storage,
        name: fixture + "-" + home,
        image,
        botId: home,
        spaceId: "ufficio-inventato",
        networkMode: "none",
        user: "1000:1000",
      });
      expect(computer.HostConfig.Mounts).toHaveLength(1);
      expect(computer.HostConfig.Mounts![0]).toMatchObject({
        Source: fixture,
        Target: "/home/rakazo",
        VolumeOptions: { Subpath: "homes/" + home },
      });
      await run({
        User: computer.User,
        WorkingDir: "/home/rakazo",
        Entrypoint: entrypoint,
        Cmd: args,
        HostConfig: {
          NetworkMode: "none",
          ReadonlyRootfs: true,
          CapDrop: computer.HostConfig.CapDrop,
          SecurityOpt: computer.HostConfig.SecurityOpt,
          Mounts: computer.HostConfig.Mounts,
        },
      });
    };
    try {
      await run({
        User: "0:0",
        Entrypoint: ["/bin/sh", "-eu", "-c"],
        Cmd: [
          'mkdir -p "/fixture/homes/$1" "/fixture/homes/$2"; chown 1000:1000 "/fixture/homes/$1" "/fixture/homes/$2"',
          "fixture",
          ana,
          bruno,
        ],
        HostConfig: {
          NetworkMode: "none",
          Mounts: [{ Type: "volume", Source: fixture, Target: "/fixture" }],
        },
      });
      await inHome(
        ana,
        ["/bin/sh", "-eu", "-c"],
        ['printf "%s" "Preventivo inventato" > preventivo.txt'],
      );
      await inHome(
        bruno,
        ["/bin/sh", "-eu", "-c"],
        ['test ! -e preventivo.txt && test -z "$(find . -type f -print)"'],
      );
      await inHome(bruno, ["/usr/bin/touch"], ["documento-bruno.txt"]);
      await inHome(
        ana,
        ["/bin/sh", "-eu", "-c"],
        ['test "$(cat preventivo.txt)" = "Preventivo inventato" && test ! -e documento-bruno.txt'],
      );
    } finally {
      await volume.remove();
    }
  },
  120_000,
);
