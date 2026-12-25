// Says in words what changed between two photographs of the trial install. Reads no install.

const number = (value) => value.toLocaleString("en-US");
const size = (bytes) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(2)} MB`;

/** One line for each thing that changed, and one for all the things that did not. */
function changes(before, after, show = number) {
  const lines = [];
  const same = [];
  for (const name of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const [old, now] = [before[name], after[name]];
    if (old === undefined) lines.push(`NEW        ${name}: ${show(now)}`);
    else if (now === undefined) lines.push(`GONE       ${name}: it was ${show(old)}`);
    else if (now === old) same.push(`${name} ${show(now)}`);
    else {
      const word = now > old ? "INCREASED " : "DECREASED ";
      const sign = now > old ? "+" : "-";
      lines.push(
        `${word} ${name}: ${show(old)} -> ${show(now)} (${sign}${show(Math.abs(now - old))})`,
      );
    }
  }
  if (same.length) lines.push(`THE SAME   ${same.join(", ")}`);
  return lines.length ? lines : ["None in either photograph"];
}

const pick = (things, field) =>
  Object.fromEntries(Object.entries(things).map(([name, thing]) => [name, thing[field]]));

function automation(old, now) {
  if (!now) return [`GONE       automation ${old.id}: it had started ${number(old.starts)} times`];
  const times = now.starts - (old?.starts ?? 0);
  const next = now.active ? `next due ${now.nextDue}` : "it is TURNED OFF, so it does not start";
  return [
    `Automation ${now.id}: started ${number(times)} times between the two photographs (${number(old?.starts ?? 0)} -> ${number(now.starts)})`,
    `  last start ${now.lastStart ?? "never"}, ${next}`,
    `  work given to a model: ${number(old?.modelRuns ?? 0)} -> ${number(now.modelRuns)}`,
  ];
}

function computers(before, after) {
  const word = (computer) => (computer.running ? "on" : "off");
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().map((name) => {
    const [old, now] = [before[name], after[name]];
    if (!old) return `NEW        ${name}: ${word(now)}`;
    if (!now) return `GONE       ${name}: it was ${word(old)}`;
    if (old.running !== now.running) return `CHANGED    ${name}: ${word(old)} -> ${word(now)}`;
    if (old.startedAt !== now.startedAt)
      return `RESTARTED  ${name}: ${word(now)}, last start ${now.startedAt}`;
    return `THE SAME   ${name}: ${word(now)}`;
  });
}

/**
 * A service without a container is off, like one whose container is stopped: a service that is kept
 * off may have one or not. A new project makes every container again, so there a new start says
 * nothing.
 */
function services(before, after) {
  const missing = [!before.services && "first", !after.services && "second"].filter(Boolean);
  if (missing.length)
    return [
      `NOT COMPARED: the ${missing.join(" and the ")} photograph is of an earlier version, without the services`,
    ];
  const [alarms, still, off] = [[], [], []];
  const names = new Set([...Object.keys(before.services), ...Object.keys(after.services)]);
  for (const name of [...names].sort()) {
    const [old, now] = [before.services[name], after.services[name]];
    const [was, is] = [old?.state ?? "off", now?.state ?? "off"];
    if (was === "off" && is === "off") off.push(name);
    else if (!old) alarms.push(`NEW        ${name}: ${is}`);
    else if (!now) alarms.push(`GONE       ${name}: it was ${was}`);
    else if (was !== is) alarms.push(`CHANGED    ${name}: ${was} -> ${is}`);
    else if (before.project === after.project && old.startedAt !== now.startedAt)
      alarms.push(`RESTARTED  ${name}: ${is}, last start ${now.startedAt}`);
    else still.push(`${name} ${is}`);
  }
  if (still.length) alarms.push(`THE SAME   ${still.join(", ")}`);
  if (off.length) alarms.push(`OFF IN BOTH ${off.join(", ")}`);
  return alarms.length ? alarms : ["None in either photograph"];
}

const on = (all) => Object.values(all).filter(({ running }) => running).length;

export function compare(before, after) {
  const section = (title, lines) => ["", title, ...lines.map((line) => `  ${line}`)];
  const text = [
    `Before: ${before.takenAt}, project ${before.project}`,
    `After:  ${after.takenAt}, project ${after.project}`,
  ];
  text.push(...section("Services and front door", services(before, after)));
  if (before.database && after.database) {
    const [old, now] = [before.database, after.database];
    const ids = new Set([...now.automations, ...old.automations].map(({ id }) => id));
    const byId = (list, id) => list.find((one) => one.id === id);
    text.push(
      ...section(
        "Automation",
        ids.size
          ? [...ids].flatMap((id) =>
              automation(byId(old.automations, id), byId(now.automations, id)),
            )
          : ["None in either photograph"],
      ),
      ...section("Jobs that wait", changes(pick(old.jobs, "waiting"), pick(now.jobs, "waiting"))),
      ...section(
        "Jobs that started and are not finished",
        changes(pick(old.jobs, "started"), pick(now.jobs, "started")),
      ),
      ...section("Runs of the bots, by state", changes(old.runs, now.runs)),
      ...section(
        "Notes that wait for Arkbrain",
        changes({ notes: old.notesWaiting }, { notes: now.notesWaiting }),
      ),
      ...section("Rows of each table", changes(old.tables, now.tables)),
    );
  } else {
    const off = [!before.database && "first", !after.database && "second"].filter(Boolean);
    text.push(
      ...section("Database", [
        `NOT COMPARED: it was off in the ${off.join(" and in the ")} photograph`,
      ]),
    );
  }
  text.push(
    ...section(
      "Files of each volume",
      changes(pick(before.volumes, "files"), pick(after.volumes, "files")),
    ),
    ...section(
      "Weight of each volume",
      changes(pick(before.volumes, "bytes"), pick(after.volumes, "bytes"), size),
    ),
    ...section(
      `Computers of the bots (on: ${on(before.computers)} -> ${on(after.computers)})`,
      computers(before.computers, after.computers),
    ),
  );
  return `${text.join("\n")}\n`;
}
