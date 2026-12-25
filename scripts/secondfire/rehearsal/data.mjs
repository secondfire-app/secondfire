// Invented people, spaces and content, and the checks that nothing is lost and nobody sees more.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { docker, Person, quote, request, sql, wait } from "./client.mjs";
import {
  DOOR_PORT,
  INSTALLER,
  OWN_WORDS,
  PAGES,
  PREVIOUS,
  STACK_PORT,
} from "./previous-install.mjs";

const sha = (data) => createHash("sha256").update(data).digest("hex");
const COMPUTER_TIMEOUT = 240_000;

/**
 * Ada owns Studio with a shared and a private space, Ivo is a member of it, Gaia owns another
 * organization and is the guest of one chat of Studio. `emails` gives them other names before the @,
 * and with `guestComputer` the second computer is of Gaia's only bot instead of a bot of Ada.
 */
export async function seed(install, { emails = {}, guestComputer = false } = {}) {
  const accounts = Object.fromEntries(
    ["ada", "ivo", "gaia"].map((name) => [
      name,
      {
        email: `${emails[name] ?? name}@example.com`,
        password: randomBytes(24).toString("base64url"),
      },
    ]),
  );
  for (const { email, password } of Object.values(accounts))
    docker(
      [
        ...["exec", "-e", "OWNER_EMAIL", "-e", "OWNER_PASSWORD", `${install.project}-api-1`],
        ...["node", "dist/cli/bootstrap-owner.js"],
      ],
      { env: { OWNER_EMAIL: email, OWNER_PASSWORD: password } },
    );
  const people = await signIn(install, accounts);
  const { ada, ivo, gaia } = people;
  const data = { accounts, files: [], messages: [] };

  const studio = await ada.rpc("organizations/create", { name: "Studio" });
  const shop = await gaia.rpc("organizations/create", { name: "Shop" });
  const space = studio.defaultSpaceId;
  const { url } = await ada.rpc(
    "organizations/invitations/create",
    { organizationId: studio.id, email: accounts.ivo.email },
    { space },
  );
  const invitationId = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).at(-1));
  await ivo.rpc("organizations/invitations/accept", { invitationId });
  // A new member lands in a space of their own: the owner lets them into this one.
  await ada.rpc("spaces/members/add", { spaceId: space, userId: accounts.ivo.id }, { space });
  const secret = (await ada.rpc("spaces/create", { name: "Only Ada" }, { space })).id;
  Object.assign(data, { space, secret, other: shop.defaultSpaceId });

  data.bot = await createBot(ada, space, "Oak", "dedicated");
  data.secretBot = await createBot(ada, secret, "Lamp", "team");

  data.notes = [
    {
      who: "ada",
      space: secret,
      scope: "user",
      text: "# Private\n\nThe paper lighthouse is green.",
    },
    { who: "ada", space, scope: "user", text: `# Group\n\n${OWN_WORDS}` },
    { who: "gaia", space: data.other, scope: "user", text: "# Shop\n\nThe mill turns backwards." },
    { who: "ada", space, scope: "bot", bot: data.bot.id, text: "# Oak\n\nAcorns go by seven." },
  ];
  for (const note of data.notes) {
    const document = await readNote(people, note);
    await people[note.who].rpc(
      "memory/update",
      { documentId: document.id, content: note.text, expectedRevision: document.revision },
      { space: note.space },
    );
  }

  const post = (who, path, json) => who.app("POST", path, { space, json });
  const project = (await post(ada, "/projects", { name: OWN_WORDS, client: "Nobody" })).id;
  await ada.app("PUT", `/projects/${project}/people/${accounts.ivo.id}`, { space });
  const bots = [data.bot.id];
  const chat = async (name, more) => (await post(ada, "/chats", { name, ...more })).id;
  data.chats = {
    group: await chat(OWN_WORDS, { agents: bots, people: [accounts.ivo.id] }),
    own: await chat("Only Ada", { projectId: project }),
    guest: await chat("With a guest", { projectId: project, practice: true, agents: bots }),
  };
  await post(ada, `/chats/${data.chats.guest}/invites`, { email: accounts.gaia.email });
  await post(gaia, `/chats/${data.chats.guest}/accept-invite`);
  for (const [name, who, body] of [
    ["group", ada, "Good morning, today we paint the balloon."],
    ["group", ivo, "I bring the colours."],
    ["group", ada, OWN_WORDS],
    ["own", ada, "Only Ada reads this line."],
    ["guest", ada, "Welcome."],
    ["guest", gaia, "Thanks, I read only this chat."],
  ])
    await writeMessage(data, who, name, body);
  data.rules = "Write slowly.";
  await ada.app("PUT", "/space-rules", { space, json: { body: data.rules } });
  const source = await post(ada, "/sources", {
    ...{ name: "Kites", body: "Three red kites.", level: "privato", projectId: project },
  });
  data.source = { version: source.id, body: "Three red kites." };

  await uploadFile(data, ada, space, data.bot.id, "invented list.txt");
  await uploadFile(data, ada, secret, data.secretBot.id, "private.txt");
  const routine = await ada.rpc(
    "routines/create",
    {
      ...{ botId: data.bot.id, name: "Count", prompt: "Count the acorns.", active: true },
      ...{ crons: ["0 3 1 7 *"], timezone: "Europe/Rome", notify: false },
    },
    { space },
  );
  data.routine = routine.id;
  data.computer = await useComputer(ada, space, data.bot.id);
  const second = guestComputer ? [gaia, data.other] : [ada, space];
  data.stopped = await useComputer(
    ...[...second, (await createBot(...second, "Birch", "dedicated")).id],
  );
  tablesWithoutAnApi(install, data);
  return data;
}

export async function signIn(install, accounts) {
  const people = {};
  for (const [name, account] of Object.entries(accounts)) {
    people[name] = new Person(install, account);
    account.id = (await people[name].signIn()).id;
  }
  return people;
}

export async function createBot(who, space, name, computerMode) {
  const bot = await who.rpc(
    "bots/create",
    {
      ...{ name, description: "Invented helper.", instructions: "Do nothing.", computerMode },
      ...{ dailyCheckIns: false, spawnKey: `rehearsal-${randomUUID()}` },
    },
    { space, timeout: 90_000 },
  );
  const { threadId } = await who.rpc("threads/head", { botId: bot.id }, { space });
  return { id: bot.id, thread: threadId };
}

const readNote = async (people, { who, space, scope, bot }) =>
  (await people[who].rpc("memory/list", bot ? { botId: bot } : {}, { space })).find(
    (document) => document.scope === scope && /(^|\/)MEMORY\.md$/.test(document.path),
  );

async function writeMessage(data, who, chat, body) {
  const url = `/chats/${data.chats[chat]}/messages`;
  const { id } = await who.app("POST", url, { space: data.space, json: { body } });
  data.messages.push({ id, chat, body });
}

async function uploadFile(data, who, space, botId, name) {
  const bytes = Buffer.from(randomBytes(50_000).toString("base64"));
  const query = new URLSearchParams({
    ...{ botId, mimeType: "text/plain", clientNonce: randomUUID() },
  });
  const { id } = await who.ok("POST", `/api/artifacts?${query}`, {
    body: bytes,
    space,
    headers: {
      "content-type": "application/octet-stream",
      "x-rakazo-file-name": encodeURIComponent(name),
    },
  });
  data.files.push({ id, space, name, sha256: sha(bytes) });
}

async function startComputer(who, space, botId) {
  const options = { space, timeout: COMPUTER_TIMEOUT };
  const until = Date.now() + COMPUTER_TIMEOUT;
  let computer = await who.rpc("computer/boot", { botId }, options);
  while (computer.state !== "running") {
    if (computer.state === "error" || Date.now() > until)
      throw new Error(`The computer is ${computer.state}`);
    await wait(2000);
    computer = await who.rpc("computer/status", { botId }, options);
  }
}

/**
 * Opens the screen as a person does. The app still calls a computer running when it was on at the
 * closing of the site: the screen finds that its container is gone, and Restart creates it again.
 */
async function openComputer(who, space, botId) {
  const options = { space, timeout: COMPUTER_TIMEOUT };
  await startComputer(who, space, botId);
  if ((await who.rpc("computer/screenUrl", { botId }, options)).url) return;
  const { computerId } = await who.rpc("computer/status", { botId }, options);
  await who.rpc("computer/restart", { botId, expectedComputerId: computerId }, options);
  await startComputer(who, space, botId);
  if (!(await who.rpc("computer/screenUrl", { botId }, options)).url)
    throw new Error("The computer has no screen after Restart");
}

/** Starts a computer that is new, writes a file as a person would, and reads it back. */
async function useComputer(who, space, botId) {
  const options = { space, timeout: COMPUTER_TIMEOUT };
  await openComputer(who, space, botId);
  const file = { path: "rehearsal.txt", content: `Invented file ${randomUUID()}\n` };
  const { leaseId } = await who.rpc(
    "computer/takeover",
    { botId, existingLease: "replace" },
    options,
  );
  const contentBase64 = Buffer.from(file.content).toString("base64");
  await who.rpc("computer/uploadFile", { botId, path: file.path, contentBase64 }, options);
  await who.rpc("computer/release", { botId, leaseId }, options);
  const read = await who.rpc("computer/readFile", { botId, path: file.path }, options);
  if (read.content !== file.content) throw new Error("The computer gave back another file");
  return { botId, ...file };
}

function tablesWithoutAnApi(install, data) {
  const { space, bot, accounts } = data;
  data.card = randomUUID();
  const entry = randomUUID();
  const insert = (table, row) =>
    `INSERT INTO ${install.tables}_${table} (${Object.keys(row).join(", ")})
     VALUES (${Object.values(row).map(quote).join(", ")});`;
  sql(
    install.project,
    [
      insert("appearance", { user_id: accounts.ivo.id, theme: "dark", chat_send: "steer" }),
      insert("document_levels", { artifact_id: data.files[0].id, level: "privato" }),
      insert("pilot_memory_entries", {
        ...{ id: entry, space_id: space, author_id: accounts.ada.id, kind: "sheet" },
      }),
      insert("pilot_memory_revisions", {
        ...{ id: randomUUID(), entry_id: entry, revision: 1, title: "Kite", body: "First." },
        ...{ state: "active", editor_id: accounts.ada.id },
      }),
      insert("chat_send_queue", {
        ...{ id: data.card, space_id: space, thread_id: bot.thread, user_id: accounts.ada.id },
        ...{ bot_id: bot.id, client_nonce: "rehearsal", position: 0, state: "held" },
        ...{ body: JSON.stringify({ text: "Waiting." }), hold_reason: "refused" },
        hold_message: "Held for the rehearsal.",
      }),
    ].join("\n"),
  );
}

const ref = (install, { computerId }) =>
  sql(
    install.project,
    `SELECT "providerRef", "userId" FROM computers WHERE id = ${quote(computerId)}`,
  )[0];

/**
 * Turns a computer off and leaves the record that Pilot's Stop leaves. A real Stop needs a model at
 * work, which this rehearsal has not: only what comes after it is real.
 */
export async function stopLikePilot(install, data) {
  const { ada } = await signIn(install, data.accounts);
  const { botId } = data.stopped;
  const status = await ada.rpc("computer/status", { botId }, { space: data.space });
  const [container, userId] = ref(install, status);
  const boot = docker(["inspect", "-f", "{{.State.StartedAt}}", container]);
  docker(["stop", container]);
  const computer = JSON.stringify({ id: container, botId, kind: "docker" });
  sql(
    install.project,
    `INSERT INTO secondfire_pilot_burned_starts
       (computer_id, boot, space_id, bot_id, user_id, computer, proved_at)
     VALUES (${[status.computerId, boot, data.space, botId, userId, computer].map(quote).join(", ")}, now());`,
  );
}

/** The container of a bot's computer, and the folder that stays when the container goes. */
export async function findComputer(install, who, space, botId) {
  const [container] = ref(install, await who.rpc("computer/status", { botId }, { space }));
  const [home] = docker([
    ...[
      "inspect",
      "-f",
      `{{range .Mounts}}{{if eq .Type "volume"}}{{println .Destination}}{{end}}{{end}}`,
    ],
    container,
  ]).split("\n");
  return { container, home };
}

/** Makes the computer that is on write, rename and delete files without a pause. */
export async function keepWriting(install, data) {
  const { ada } = await signIn(install, data.accounts);
  const { container, home } = await findComputer(install, ada, data.space, data.computer.botId);
  const busy = `mkdir -p busy && cd busy
    for ((i = 0; ; i += 1)); do
      head -c 300000 /dev/urandom > new && mv new "file $((i % 40))" && rm -f "file $((i * 7 % 40))"
    done`;
  docker(["exec", "-d", "-w", home, container, "bash", "-c", busy]);
  const count = () =>
    docker([
      "exec",
      "-w",
      home,
      container,
      "bash",
      "-c",
      "stat -c %Y%i busy busy/* 2>/dev/null || true",
    ]);
  const first = count();
  await wait(1500);
  if (count() === first) throw new Error("The computer does not write");
}

/** What people do after the site opened: later steps must keep it. */
export async function write(install, data, name) {
  const { ada } = await signIn(install, data.accounts);
  await writeMessage(data, ada, "group", `Written ${name}.`);
  await uploadFile(data, ada, data.space, data.bot.id, `${name}.txt`);
}

/** Every page of the public site and every address that must stay closed, through one door. */
async function checkPublicSite(door, need) {
  for (const page of PAGES) {
    const full = await request(door, "GET", page);
    need(full.status === 200 && full.bytes.includes(`public page ${page}<`), `page ${page}`);
    if (page === "/") continue;
    const short = await request(door, "GET", page.slice(0, -1));
    need(short.status === 308, `${page.slice(0, -1)} answers ${short.status}`);
  }
  for (const [url, text] of [
    ["/fonts/invented.woff2", "font"],
    ["/_astro/invented.css", "style"],
    [`/downloads/desktop/${INSTALLER}`, "invented installer"],
    ["/downloads/mobile/bundles/invented.js", "invented bundle"],
  ])
    need((await request(door, "GET", url)).bytes.toString() === text, `file ${url}`);
  for (const url of ["/integrations/callback", "/computers/sign-in/callback"].concat([
    "/messaging/slack/callback",
    "/sso/callback",
    "/internal/health",
    "/health",
  ]))
    need((await request(door, "GET", url)).status === 404, `${url} must stay closed`);
  const app = await request(door, "GET", "/app", { headers: { accept: "text/html" } });
  need(app.status === 200 && /<html/i.test(app.bytes.toString()), `/app answers ${app.status}`);
}

/** Checks everything a person can see, and everything a person must not see. */
export async function check(install, data) {
  const failures = [];
  const need = (truth, text) => {
    if (!truth) failures.push(text);
  };
  if (install.door) await checkPublicSite(install.door, need);
  const health = await request(install.stack, "GET", "/health");
  need(health.data?.ok === true, `/health answers ${health.status}`);

  const people = await signIn(install, data.accounts);
  const { ada, ivo, gaia } = people;
  const { space, secret, other, chats, bot } = data;
  const stranger = new Person(install);

  for (const note of data.notes)
    need((await readNote(people, note))?.content?.trim() === note.text, `note ${note.text}`);
  const readers = { group: { ada, ivo }, own: { ada }, guest: { ada, gaia } };
  for (const [chat, who] of Object.entries(readers))
    for (const [name, person] of Object.entries(who)) {
      const { messages } = await person.app("GET", `/chats/${chats[chat]}/messages`, { space });
      for (const { id, body } of data.messages.filter((message) => message.chat === chat))
        need(
          messages.find((message) => message.id === id)?.body === body,
          `${name} cannot read "${body}"`,
        );
    }
  // Old links and installed apps call the previous addresses on every version.
  const old = await ada.call("GET", `${PREVIOUS.api}/chats/${chats.group}/messages`, { space });
  need(
    old.data?.messages?.some(({ body }) => body === OWN_WORDS),
    `old address: ${old.status}`,
  );
  // The database keeps these names readable, unlike messages and notes.
  for (const kind of ["chats", "projects"]) {
    const names = (await ada.app("GET", `/${kind}`, { space }))[kind].map(({ name }) => name);
    need(names.includes(OWN_WORDS), `names of ${kind}: ${names.join(", ")}`);
  }
  need((await ivo.app("GET", "/space-rules", { space })).body === data.rules, "space rules");
  const source = await ada.app("GET", `/source-versions/${data.source.version}`, { space });
  need(source.body === data.source.body, "source");
  for (const file of data.files) {
    const { bytes } = await ada.call("GET", `/api/artifacts/${file.id}`, { space: file.space });
    need(sha(bytes) === file.sha256, `file ${file.name}`);
  }
  const level = await ada.app("GET", `/documents/${data.files[0].id}`, { space });
  need(level.level === "privato", "level of a document");
  const look = await ivo.app("GET", "/appearance", { space });
  need(look.theme === "dark" && look.chatSend === "steer", "appearance");
  const queue = await ada.app("GET", `/chat-queue?botId=${bot.id}`, { space });
  need(queue.cards.find(({ id }) => id === data.card)?.text === "Waiting.", "send queue");
  const routines = await ada.rpc("routines/list", { botId: bot.id }, { space });
  need(routines.find(({ id }) => id === data.routine)?.active === true, "routine");

  const refused = async (who, method, url, options, text) => {
    const { status } = await who.call(method, url, options);
    need([401, 403, 404].includes(status), `${text}: ${status} instead of a refusal`);
  };
  const app = (who, url, text) =>
    refused(who, "GET", `${install.api}${url}`, { space }, `${text} reads ${url}`);
  const rpc = (who, name, input, where, text) =>
    refused(
      who,
      "POST",
      `/rpc/${name}`,
      { json: { json: input }, space: where },
      `${text} ${name}`,
    );
  await app(stranger, "/chats", "a stranger");
  await app(stranger, `/chats/${chats.group}/messages`, "a stranger");
  await rpc(stranger, "memory/list", {}, space, "a stranger");
  await rpc(ivo, "memory/list", {}, secret, "Ivo in the private space");
  await rpc(ivo, "bots/get", { botId: data.secretBot.id }, secret, "Ivo in the private space");
  await app(ivo, `/chats/${chats.own}/messages`, "Ivo");
  await rpc(gaia, "memory/list", {}, space, "Gaia in Studio");
  await rpc(gaia, "bots/get", { botId: bot.id }, space, "Gaia in Studio");
  await rpc(gaia, "bots/get", { botId: bot.id }, other, "Gaia from her space");
  const { path } = data.computer;
  await rpc(gaia, "computer/readFile", { botId: bot.id, path }, other, "Gaia from her space");
  await app(gaia, "/projects", "Gaia");
  for (const chat of ["group", "own"]) await app(gaia, `/chats/${chats[chat]}/messages`, "Gaia");
  await rpc(ada, "memory/list", {}, other, "Ada in the shop");
  for (const [index, file] of data.files.entries())
    for (const [who, name] of [[gaia, "Gaia"]].concat(index === 1 ? [[ivo, "Ivo"]] : []))
      for (const where of [file.space, name === "Gaia" ? other : space])
        await refused(who, "GET", `/api/artifacts/${file.id}`, { space: where }, `${name} opens`);
  const listed = await gaia.app("GET", "/chats", { space });
  need(listed.chats.map(({ id }) => id).join() === chats.guest, "Gaia lists other chats");
  const spaces = JSON.stringify(await ivo.rpc("spaces/list"));
  need(spaces.includes(space) && !spaces.includes(secret), "spaces of Ivo");
  await refused(
    ...[ada, "POST", "/rpc/memory/list"],
    { json: { json: {} }, space, origin: "https://elsewhere.example" },
    "another site",
  );
  if (failures.length) throw new Error(`Checks failed:\n- ${failures.join("\n- ")}`);
}

/** The computer from before has its file, and a new one starts. */
export async function checkComputers(install, data) {
  const { ada } = await signIn(install, data.accounts);
  const { botId, path, content } = data.computer;
  const options = { space: data.space, timeout: COMPUTER_TIMEOUT };
  await openComputer(ada, data.space, botId);
  const file = await ada.rpc("computer/readFile", { botId, path }, options);
  if (file.content !== content) throw new Error("The computer from before lost its file");
  // Pilot starts a computer it stopped only in its own container, which the cutover removes.
  const { stopped } = data;
  await openComputer(ada, data.space, stopped.botId);
  const kept = await ada.rpc(
    ...["computer/readFile", { botId: stopped.botId, path: stopped.path }, options],
  );
  if (kept.content !== stopped.content)
    throw new Error("The computer that Pilot stopped lost its file");
  const fresh = await createBot(ada, data.space, "New", "dedicated");
  await useComputer(ada, data.space, fresh.id);
}

const answers = (port) =>
  request(port, "GET", "/", { timeout: 5000 }).then(
    () => true,
    () => false,
  );

/** Nobody can reach a closed site, not even on this machine. */
export async function checkClosed() {
  for (const port of [DOOR_PORT, STACK_PORT])
    if (await answers(port)) throw new Error(`The site is closed, but port ${port} answers`);
}
