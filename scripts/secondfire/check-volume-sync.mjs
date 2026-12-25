#!/usr/bin/env node
// Tries to make cutover-volume-sync.pl miss a difference: strange files, files that change while
// they are copied, changes that hide behind the same size and date, interruptions, a full disk.
// The judge is not the script itself but find, sha256sum and tar. Small invented files only.
// The parts do not depend on each other and can run together:
//
//   node scripts/secondfire/check-volume-sync.mjs <files|differences|writers|
//     interrupted-ahead|interrupted-last|failures|open-site|leftovers>
//
// Needs Docker and the local images debian:trixie-slim, debian:bookworm-slim and python:3.14-slim,
// and removes what it makes.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { duration, newRecord, readRecord } from "./cutover-lib.mjs";
import { copyAhead, copyAll, planCopy, readAhead, volumeState } from "./cutover-lib-volumes.mjs";
import {
  badImage,
  cleanUp,
  docker,
  exists,
  fingerprint,
  helperImage,
  id,
  inVolume,
  makeBadTar,
  makeWatchedPerl,
  removeVolumes,
  step,
} from "./rehearsal/small-install.mjs";

const PYTHON = process.env.PYTHON_IMAGE ?? "python:3.14-slim";
const projects = { sourceProject: `${id}-from`, targetProject: `${id}-to` };
const opts = { ...projects, helperImage, rest: 0, minFreeGb: 0.1 };
const from = `${id}-from_files`;
const to = `${id}-to_files`;
const helperName = `${opts.targetProject}-cutover-helper`;
const plan = { pairs: [{ key: "files", source: from, target: to, whole: false }], aside: [] };
const whole = { pairs: [{ ...plan.pairs[0], whole: true }], aside: [] };
const database = { key: "db", source: `${id}-from_db`, target: `${id}-to_db`, whole: true };

/** Runs a part of the copy and returns what it says: numbers of files, by their label. */
function told(work) {
  const { log } = console;
  let text = "";
  console.log = (line) => {
    text += `${line}\n`;
  };
  try {
    work();
  } finally {
    console.log = log;
  }
  const number = (label) => Number(new RegExp(`${label} (\\d+)`, "i").exec(text)?.[1]);
  return {
    copied: number("Copied"),
    compared: number("compared"),
    removed: number("removed"),
    later: number("meantime:"),
  };
}
const ahead = () => told(() => copyAhead(opts, plan, undefined, readAhead(opts)));
const close = (what = plan, options = opts) =>
  told(() => copyAll(options, what, readRecord(opts) ?? newRecord(opts)));

const attributes = (volume) =>
  inVolume(
    volume,
    "find . -print0 | LC_ALL=C sort -z | tar --null --no-recursion -T - --format=posix --acls --xattrs --xattrs-include='*' --pax-option=delete=atime,delete=ctime -cf - | grep -aoE '(SCHILY|LIBARCHIVE)\\.[ -~]*' | LC_ALL=C sort",
  );
const twins = (volume) =>
  inVolume(
    volume,
    "find . -type f -links +1 -printf '%i %p\\0' | LC_ALL=C sort -z -k2 | awk -v RS='\\0' '{ if (!($1 in n)) n[$1] = ++c; print n[$1], substr($0, index($0, \" \")) }'",
  );
const equal = (text) => {
  assert.equal(fingerprint(to), fingerprint(from), `${text}: files`);
  assert.equal(attributes(to), attributes(from), `${text}: attributes`);
  assert.equal(twins(to), twins(from), `${text}: linked names`);
};

/** Sets an extended attribute, without the tools for it: the image has only Perl. */
const attribute = (path, name, hex) =>
  `perl -e 'my $n = (POSIX::uname())[4] eq "x86_64" ? 188 : 5; my ($p, $k, $v) = @ARGV; $v = pack "H*", $v; syscall($n, $p, $k, $v, length $v, 0) == 0 or die "$k: $!\\n"' -MPOSIX`.replace(
    /^perl (.*) -MPOSIX$/s,
    `perl -MPOSIX $1 ${path} ${name} ${hex}`,
  );
const ACL =
  "02000000010007000000000002000500e803000004000500ffffffff10000500ffffffff20000000ffffffff";

const FILES = [
  "mkdir -p 'a b' a a.b a/deep/er empty secret; chmod 700 secret; chmod 2775 a; chown 1000:1001 'a b'",
  "for i in $(seq 1 300); do echo $i > a/deep/file$i; done",
  "echo dash > ./-n; echo star > '*'; echo back > 'back\\slash'; echo two > $'two\\nlines'; echo raw > $'\\xff\\xfe'; echo è > 'perché 100% = sì, ok: no'",
  "echo long > $(printf 'x%.0s' $(seq 1 250)); echo 'spaces' > ' lead and trail '",
  "echo same > one; ln one two; ln one a/three; ln -s one soft; ln -s /nowhere/$'x\\ny' broken; ln soft hardsoft",
  "mkfifo -m 640 pipe; mknod null c 1 3; mknod disk b 7 9",
  "truncate -s 200M holes; echo end >> holes; : > nothing; echo run > run; chown 7:8 run; chmod 6755 run",
  "touch -d '1999-12-31 23:59:59.123456789' old; touch -h -d '2001-01-01 01:01:01.5' broken; touch -d '1970-01-01 00:00:00' a.b",
  attribute("run", "user.note", "68656c6c6f00203d2c25"),
  attribute("a/deep", "user.folder", "31"),
  attribute("run", "security.capability", "0100000200040000000000000000000000000000"),
  attribute("a.b", "system.posix_acl_default", ACL),
  "echo inherits > a.b/inherits",
  attribute("one", "system.posix_acl_access", ACL),
].join("\n");

/** A program that keeps writing in the volume, as a bot computer does. */
const writer = (script) =>
  docker([
    ...["run", "-d", "--init", "--name", `${id}-writer`, "-v", `${from}:/v`, "-w", "/v"],
    ...[helperImage, "bash", "-c", script],
  ]);
const stopWriter = () => docker(["rm", "-f", `${id}-writer`]);

const MAPPED = `import mmap, os, time
f = open("mapped", "w+b"); f.write(b"a" * 4096); f.flush(); os.fsync(f.fileno())
m = mmap.mmap(f.fileno(), 4096); m[0:1] = b"b"; open("/tmp/ready", "w")
while not os.path.exists("/tmp/again"): time.sleep(0.1)
m[1:2] = b"c"; open("/tmp/done", "w"); time.sleep(1000)`;

// The copy changes at nine tenths of a second, and is listed about 1.5 seconds later. "later" is the
// same file after more than two. A run that a slow disk delayed says nothing, and is repeated.
const LATE = `cat > /tmp/engine
micros() { echo "\${EPOCHREALTIME/./}"; }
list() { rm -rf /tmp/sync /state/late.list; perl /tmp/engine ahead list=late.list > /dev/null; grep -c '^\\./late ' /state/late.list || true; }
for try in $(seq 1 20); do
  sync -f /src
  while (( $(micros) % 1000000 < 900000 )); do sleep 0.005; done
  second=$(( $(micros) / 1000000 * 1000000 ))
  chmod 600 /dst/late; chmod 644 /dst/late
  changed=$(micros)
  while (( $(micros) < second + 2200000 )); do sleep 0.005; done
  early=$(list)
  (( changed < second + 1000000 && $(micros) < second + 2850000 )) || continue
  sleep 2
  echo "early $early"; echo "later $(list)"
  exit
done
exit 1`;

/** What changed in the last seconds before a copy ahead is always looked at again. */
const settle = () => sleep(3000);
const quiet = (file, text) =>
  `touch -r ${file} /tmp/t; printf '${text}' > ${file}; touch -r /tmp/t ${file}`;

/** Starts a copy in a process of its own, to kill it or to read what it says. */
const start = (part, stdio = "ignore", options = opts, what = plan) => {
  const code = `import { copyAhead, copyAll } from ${JSON.stringify(new URL("./cutover-lib-volumes.mjs", import.meta.url).href)};
import { newRecord, readRecord } from ${JSON.stringify(new URL("./cutover-lib.mjs", import.meta.url).href)};
const opts = ${JSON.stringify(options)}; const plan = ${JSON.stringify(what)};
${part === "ahead" ? "copyAhead(opts, plan, readRecord(opts) ?? newRecord(opts))" : "copyAll(opts, plan, readRecord(opts) ?? newRecord(opts))"};`;
  return spawn(process.execPath, ["--input-type=module", "-e", code], { stdio });
};
/** Runs a copy ahead and returns how it ended and all that it wrote. */
async function heard(options, what) {
  const child = start("ahead", ["ignore", "pipe", "pipe"], options, what);
  let text = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (piece) => {
      text += piece;
    });
  const status = await new Promise((resolve) => child.on("close", resolve));
  return { status, text };
}

/** Kills a copy after a while. False when it was already over. */
async function interrupt(part, after) {
  const child = start(part);
  const over = new Promise((resolve) => child.on("close", resolve));
  const early = await Promise.race([over, sleep(after, "late")]);
  if (early !== "late") {
    assert.equal(early, 0, `the ${part} copy failed`);
    return false;
  }
  child.kill("SIGKILL");
  await over;
  // Docker may still be starting the container that the script asked for.
  for (let quiet = 0; quiet < 5; quiet += 1) {
    if (exists(helperName)) quiet = 0;
    spawnSync("docker", ["rm", "-f", helperName]);
    await sleep(200);
  }
  return true;
}

/** Kills one of the two copies at many moments, and repeats it until it reaches its end. */
async function interruptions(part) {
  step(`Interruptions of the ${part} copy, one after the other`);
  inVolume(from, `${FILES}\nmkdir many; for i in $(seq 1 6000); do echo $i > many/$i; done`);
  let interrupted = 0;
  for (let after = 300; ; after += 400) {
    inVolume(from, `rm -f many/${after}*; echo ${after} > many/new${after}; echo x >> many/5000`);
    if (!(await interrupt(part, after))) break;
    // Killed between the end of the copy and the end of the process: it counts as finished, so the
    // volumes must be equal.
    if (part === "last" && readRecord(opts)?.phase === "copied") break;
    interrupted += 1;
  }
  if (part === "ahead") close();
  equal(`interrupted in the ${part} copy`);
  assert.ok(interrupted >= 3, `only ${interrupted} interruptions`);
}

const parts = {
  async files() {
    step("Every kind of file, copied while nothing changes");
    inVolume(from, FILES);
    await settle();
    const untouched = volumeState(opts, from);
    // Another image that --helper-image can name, with an older Perl, tar and find.
    const older = { ...opts, helperImage: "debian:bookworm-slim" };
    assert.equal(volumeState(older, from), untouched);
    const first = ahead();
    assert.ok(first.copied > 300 && first.later <= 1, JSON.stringify(first));
    equal("after the copy ahead");
    assert.equal(readRecord(opts), undefined, "a copy ahead must not look like a finished copy");
    assert.deepEqual(ahead(), { copied: 0, compared: 0, removed: 0, later: 0 });
    assert.deepEqual(close(), { copied: 0, compared: 0, removed: 0, later: Number.NaN });
    equal("after the last copy");
    const kept = Number(
      inVolume(to, "stat -c '%b * %B' holes | xargs -I{} bash -c 'echo $(({}))'"),
    );
    assert.ok(kept < 5e6, `the empty space of a file takes ${kept} bytes`);
    assert.equal(volumeState(opts, from), untouched, "the original was touched");
    assert.equal(readRecord(opts).phase, "copied");
    assert.equal(readRecord(opts).volumes[0].state, untouched);

    step("Changes with the same size and the same date are seen, on both sides");
    inVolume(from, "echo 1234567 > quiet; echo 7654321 > other");
    await settle();
    ahead();
    inVolume(from, quiet("quiet", "8888888\\n"));
    assert.notEqual(volumeState(opts, from), untouched);
    inVolume(to, quiet("other", "9999999\\n"));
    inVolume(to, quiet("a/deep/file7", "9\\n"));
    const seen = close();
    equal("same size and date");
    assert.equal(seen.copied, 3);

    step("A volume that was used after the copy is found, even when everything was put back");
    const state = volumeState(opts, from);
    assert.equal(volumeState(opts, from), state);
    const same = fingerprint(from);
    inVolume(from, `${quiet("other", "0000000\\n")}; ${quiet("other", "7654321\\n")}`);
    assert.equal(fingerprint(from), same, "this test must leave what find and sha256sum can see");
    assert.notEqual(volumeState(opts, from), state);
  },

  async differences() {
    inVolume(from, `${FILES}\necho 1234567 > quiet; echo 7654321 > other`);
    step("Between the two copies: removed, moved, replaced by another kind, linked, only modes");
    ahead();
    inVolume(
      from,
      [
        "rm -r a/deep/file1*; mv a/deep moved; rm pipe; mkdir pipe; echo in > pipe/in",
        "rm -r empty; echo file > empty; rm soft; mkdir soft; rm -r secret; ln -s a secret",
        "rm two; ln quiet quiet2; ln moved/file2 linked; chmod 600 moved/file3; chown 5 moved/file4",
        "touch -d 2020-01-01 moved/file5; touch -d 2020-01-01 moved; mkdir -p new/er; echo n > new/er/n",
        attribute("run", "user.note", "32"),
        attribute(".", "user.root", "33"),
        "rm hardsoft; truncate -s 5 moved/file6; echo more >> moved/file7; mv -T a.b renamed",
      ].join("\n"),
    );
    const moved = close();
    assert.ok(moved.copied > 150 && moved.removed > 300, JSON.stringify(moved));
    equal("between the two copies");
    inVolume(
      from,
      `perl -MPOSIX -e 'my $n = (POSIX::uname())[4] eq "x86_64" ? 197 : 14; syscall($n, $_->[0], $_->[1]) == 0 or die "$!\\n" for ["moved", "user.folder"], ["run", "user.note"]'`,
    );
    close();
    equal("attributes that were removed");

    step("A folder that moves with one name of a file does not separate the names");
    inVolume(from, "mkdir here there; echo linked > here/one; ln here/one there/two");
    await settle();
    ahead();
    // The file itself does not change, so its other name still looks as before.
    inVolume(from, "mv there elsewhere");
    assert.equal(close().copied, 2);
    equal("a moved name");

    step("Files left by an earlier attempt are a base only after they were read");
    removeVolumes(`${opts.targetProject}-cutover`);
    inVolume(to, `${quiet("moved/file8", "7\\n")}; echo mine > extra; chown 9 moved/file9`);
    const base = ahead();
    assert.ok(base.compared > 150 && base.copied < 20, JSON.stringify(base));
    equal("over an earlier attempt");

    const every = told(() => copyAll({ ...opts, readAll: true }, plan, newRecord(opts)));
    assert.ok(every.compared > 150 && every.copied < 20, JSON.stringify(every));

    step("A volume that is copied whole trusts nothing");
    assert.ok(close(whole).copied > 200);
    equal("whole");
    assert.ok(ahead().compared > 150, "a whole copy must forget the base");
  },

  async writers() {
    inVolume(from, `${FILES}\nmkdir moved`);
    step("Programs that write during the copy ahead");
    writer(
      "i=0; while :; do i=$((i+1)); echo $i > busy$((i % 40)); echo $i >> moved/log; mkdir -p t$((i%7))/d; echo $i > t$((i%7))/d/f; rm -rf t$(((i+3)%7)); mv -f busy$((i%40)) moved/busy 2>/dev/null; done",
    );
    for (let round = 0; round < 4; round += 1) ahead();
    stopWriter();
    assert.ok(close().copied > 0);
    equal("programs that write");

    step("A program that writes through mapped memory");
    // The first write of each round is still only in memory when the scripts look at the volume,
    // because Linux waits some seconds. The second one comes after, on a page that the program could still write.
    const mapped = (work, wait = 0) => {
      docker([
        ...["run", "-d", "--init", "--name", `${id}-writer`, "-v", `${from}:/v`, "-w", "/v"],
        ...[PYTHON, "python3", "-c", MAPPED],
      ]);
      const inWriter = (test) => docker(["exec", `${id}-writer`, "bash", "-c", test]);
      inWriter(`until [ -e /tmp/ready ]; do sleep 0.1; done; sleep ${wait}`);
      work();
      inWriter("touch /tmp/again; until [ -e /tmp/done ]; do sleep 0.1; done");
    };
    let state;
    mapped(() => {
      state = volumeState(opts, from);
    });
    assert.notEqual(volumeState(opts, from), state, "a write through mapped memory was missed");
    stopWriter();
    mapped(ahead, 3);
    stopWriter();
    close();
    assert.equal(inVolume(from, "head -c 3 mapped"), "bca");
    equal("mapped memory");
  },

  "interrupted-ahead": () => interruptions("ahead"),
  "interrupted-last": () => interruptions("last"),

  async failures() {
    inVolume(from, FILES);
    step("A full disk stops both copies and changes nothing in the original");
    const before = volumeState(opts, from);
    inVolume(from, "head -c 9M /dev/urandom > large");
    const refused = /No space left for the copy: not enough free space on the Docker disk/;
    // Docker forgets what is in such a volume when nobody uses it, so a container holds it.
    const holder = `${id}-holder`;
    const small = (size, script = "sleep infinity") => {
      docker([
        ...["volume", "create", "-o", "type=tmpfs", "-o", "device=tmpfs", "-o", `o=${size}`, to],
      ]);
      docker([
        ...["run", "-d", "--init", "--name", holder, "-v", `${to}:/v`, "-w", "/v", helperImage],
        ...["bash", "-c", script],
      ]);
    };
    const drop = () => {
      docker(["rm", "-f", holder]);
      removeVolumes(to);
    };
    for (const [size, minFreeGb] of [
      ["size=8m", 0],
      ["size=1g,nr_inodes=300", 0],
      ["size=100m", 0.09],
    ]) {
      small(size);
      const { status, text } = await heard({ ...opts, minFreeGb });
      assert.equal(status, 1);
      assert.match(text, refused);
      assert.equal(inVolume(to, "find . -mindepth 1"), "", `${size}: the copy ahead began`);
      assert.throws(() => close(), refused);
      assert.equal(inVolume(to, "find . -mindepth 1"), "", `${size}: the last copy began`);
      assert.equal(readRecord(opts).phase, "copying");
      drop();
    }

    step("A copy ahead stops when others fill the disk in the meantime");
    inVolume(from, "mkdir many; for i in $(seq 1 6000); do echo $i > many/$i; done");
    small(
      "size=300m",
      "until [ -e many/1 ]; do sleep 0.02; done; head -c 200M /dev/zero > filler; sleep infinity",
    );
    const { status, text } = await heard({ ...opts, rest: 3 });
    assert.equal(status, 1, text);
    assert.match(text, /No space left for the copy: the disk filled up in the meantime/);
    const arrived = Number(inVolume(to, "ls many | wc -l"));
    assert.ok(arrived > 0 && arrived < 6000, `${arrived} files were copied`);
    drop();
    inVolume(from, "rm -r large many");
    assert.notEqual(volumeState(opts, from), before);
    ahead();
    close();
    equal("after a full disk");

    step("A copy that goes wrong is refused, and the original cannot be written");
    makeBadTar();
    inVolume(from, "echo hello > hard");
    assert.throws(() => close(plan, { ...opts, helperImage: badImage }), /is not identical/);
    assert.equal(readRecord(opts).phase, "copying");
    assert.ok(!inVolume(from, "ls").includes("written"));
    close();
    equal("after a wrong copy");
  },

  async "open-site"() {
    step("With the site open, every part of the copy ahead leaves the machine to the site");
    inVolume(from, `${FILES}\nmkdir many; for i in $(seq 1 1500); do echo $i > many/$i; done`);
    const cluster = "mkdir global base; head -c 12M /dev/urandom | split -a 4 -b 2000 - base/";
    inVolume(database.source, `${cluster}; echo new > global/pg_control`);
    inVolume(database.target, `${cluster}; echo migrated > global/pg_control`);
    const migrated = fingerprint(database.target);
    makeWatchedPerl();
    const { status, text } = await heard(
      { ...opts, helperImage: badImage, rest: 3 },
      { pairs: [database, ...plan.pairs], aside: [database] },
    );
    assert.equal(status, 0, text);
    const seen = text.split("\n").filter((line) => line.startsWith("perl "));
    const limits = "perl nice=19 disk=idle cpu=100000 100000 memory=1073741824";
    assert.deepEqual(
      seen.map((line) => line.replace(/ - (\w+) .*/, " $1")),
      ["close", "empty", "ahead"].map((mode) => `${limits} ${mode}`),
    );
    for (const line of seen) assert.ok(/ rest=3\b/.test(line) && !/ jobs=/.test(line), line);
    // It rests three times as long as it works, also on a disk where every piece is quick.
    const [, all, rested] = /in ([\d.]+) s: names .* ([\d.]+) s of it at rest/.exec(text) ?? [];
    assert.ok(Number(rested) > Number(all) / 3, text);
    const [{ volume }] = readRecord(opts).setAside;
    assert.equal(fingerprint(volume), migrated);
    assert.equal(inVolume(database.target, "find . -mindepth 1"), "");

    step("A copy ahead of a few files keeps what an earlier one learned about the disk");
    const slowness = () => readAhead(opts).volumes[to].slowness;
    const learned = slowness();
    assert.ok(learned > 0);
    inVolume(from, "echo more > more");
    ahead();
    assert.equal(slowness(), learned);
  },

  async leftovers() {
    step("Only the very volumes of an earlier attempt are used again");
    const cluster = "mkdir global; echo 1 > global/pg_control";
    const stacks = [
      { volumes: { files: { name: from }, db: { name: database.source } } },
      { volumes: { files: { name: to }, db: { name: database.target } } },
    ];
    const look = ([source, target] = stacks) =>
      planCopy(opts, source, target, readRecord(opts), readAhead(opts));
    const unknown = (name) =>
      new RegExp(`already hold data that no cutover put there: ${name}\\. Find out`);
    /** Somebody makes the volume again, with the same name, and puts something in it. */
    const replace = async () => {
      // Docker writes the time of a volume in seconds.
      await sleep(1100);
      removeVolumes(to);
      inVolume(to, "echo mine > file");
    };
    inVolume(from, "echo one > file; echo hello > hard");
    inVolume(database.source, cluster);
    copyAll(opts, look(), newRecord(opts));
    assert.deepEqual(
      look().aside.map(({ target }) => target),
      [database.target],
    );
    const more = `${id}-to_more`;
    inVolume(`${id}-from_more`, "echo 1 > file");
    inVolume(more, "echo mine > file");
    const named = (stack, name) => ({ volumes: { ...stack.volumes, more: { name } } });
    const added = [named(stacks[0], `${id}-from_more`), named(stacks[1], more)];
    assert.throws(() => look(added), unknown(more));
    await replace();
    assert.throws(() => look(), unknown(to));
    removeVolumes(to);

    step("The same after a copy that was interrupted");
    makeBadTar();
    const broken = { ...opts, helperImage: badImage };
    assert.throws(() => copyAll(broken, look(), readRecord(opts)), /is not identical/);
    assert.equal(readRecord(opts).unfinished, true);
    assert.deepEqual(look().aside, []);
    await replace();
    assert.throws(() => look(), unknown(to));

    step("A change in the last two seconds before the list is never trusted, to the hundredth");
    const state = `${opts.targetProject}-cutover`;
    const same = "echo same > late; touch -d 2020-01-01 late";
    removeVolumes(to);
    for (const volume of [from, to]) inVolume(volume, `find . -mindepth 1 -delete; ${same}`);
    await settle();
    const listed = docker(
      [
        ...["run", "--rm", "-i", "-v", `${from}:/src:ro`, "-v", `${to}:/dst`],
        ...["-v", `${state}:/state`, helperImage, "bash", "-euc", LATE],
      ],
      readFileSync(new URL("./cutover-volume-sync.pl", import.meta.url), "utf8"),
    );
    assert.equal(listed, "early 0\nlater 1");
  },
};

try {
  const part = parts[process.argv[2]];
  if (!part) throw new Error(`Choose one of: ${Object.keys(parts).join(", ")}`);
  const started = Date.now();
  await part();
  console.log(`No difference was missed. ${duration((Date.now() - started) / 1000)}`);
} finally {
  cleanUp();
}
