import { createConnection } from "node:net";
import { containers, listed, PROJECT_LABEL, runDocker } from "../cutover-lib.mjs";

const tcpPorts = (stack, service) =>
  (stack.services[service]?.ports ?? []).filter(
    ({ protocol, published }) => (protocol ?? "tcp") === "tcp" && /^\d+$/.test(published),
  );

/** A failed bind can leave a stopped container that Compose reuses without its port. */
export function resetIngress(ingress) {
  for (const { stack, services } of ingress) {
    const proxies = services.filter((service) => tcpPorts(stack, service).length);
    if (proxies.length) runDocker([...stack.base, "rm", "--force", ...proxies]);
  }
}

function answers({ HostIp, HostPort }) {
  const host = { "0.0.0.0": "127.0.0.1", "::": "::1" }[HostIp] ?? HostIp;
  return new Promise((resolve) => {
    const socket = createConnection({ host, port: Number(HostPort) });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2000, () => done(false));
    socket.once("error", () => done(false));
    socket.once("connect", () => done(true));
  });
}

export async function requireIngress(ingress) {
  const checks = ingress.flatMap(({ stack, services }) => {
    if (!services.some((service) => tcpPorts(stack, service).length)) return [];
    const running = containers([`label=${PROJECT_LABEL}=${stack.project}`]);
    return services.flatMap((service) => {
      const expected = tcpPorts(stack, service);
      if (!expected.length) return [];
      const id = running.find((container) => container.service === service)?.id;
      const bindings =
        id && JSON.parse(runDocker(["inspect", "-f", "{{json .NetworkSettings.Ports}}", id]));
      return expected.map(async ({ host_ip, published, target }) => {
        const bound = (bindings?.[`${target}/tcp`] ?? []).filter(
          ({ HostIp, HostPort }) =>
            HostPort === String(published) && (!host_ip || host_ip === HostIp),
        );
        if (!(await Promise.all(bound.map(answers))).some(Boolean))
          return `${service}:${published}`;
      });
    });
  });
  const missing = (await Promise.all(checks)).filter(Boolean);
  if (missing.length)
    throw new Error(`The published port for ${listed(missing)} is not reachable.`);
}
