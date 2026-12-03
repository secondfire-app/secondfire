import { guestAppointmentNoticeText } from "@rakazo/contracts";
import type { Client } from "pg";
import { expect } from "vitest";
import type { PrismaClient } from "./database/client.js";
import { runAsTenant } from "./database/row-security.js";
import { createKoalaAccessService } from "./koala-access-service.js";
import { createKoalaChatsService } from "./koala-chats-service.js";

type Company = { space: string; person: string; bot: string };
const guest = "ospite-inventato";
const primary = "chat-storica-in-coda";
const oldChats = [
  "invito-nome",
  "invito-tutti",
  "invito-dubbio",
  "invito-uscita",
  "invito-effetto-incompleto",
];
const groups = ["invito-gruppo-nome", "invito-gruppo-dubbio"];

export async function seedHistoricalGuests(sql: Client, office: Company) {
  await sql.query(
    `INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,'Ospite inventato','ospite@example.test',now())`,
    [guest],
  );
  await sql.query(
    `INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES ('appartenenza-ospite',$1,$2,'guest',now())`,
    [office.space, guest],
  );
  await sql.query(
    `INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt")
    VALUES ('posto-ospite',$1,$1,$2,'guest',now()) ON CONFLICT ("spaceId","userId") DO UPDATE SET role='guest'`,
    [office.space, guest],
  );
  await sql.query('INSERT INTO koala_company_admins ("spaceId","userId") VALUES ($1,$2)', [
    office.space,
    guest,
  ]);
  await sql.query('INSERT INTO koala_access_teams (id,"spaceId",name) VALUES ($1,$2,$3)', [
    "team-incarico-inventato",
    office.space,
    "Ufficio vendite",
  ]);
  await sql.query(
    'INSERT INTO koala_access_team_members ("spaceId","teamId","userId","isLeader") VALUES ($1,$2,$3,true)',
    [office.space, "team-incarico-inventato", guest],
  );
  await sql.query(`DELETE FROM koala_access_grants WHERE "botId"=$1 AND recipient='everyone'`, [
    office.bot,
  ]);
  await sql.query(
    `INSERT INTO koala_access_grants(id,"spaceId","botId",recipient,level) VALUES ('accesso-inventato',$1,$2,'everyone','full')`,
    [office.space, office.bot],
  );
  for (const id of oldChats) {
    await sql.query(
      `INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)`,
      [id, office.space, office.bot, office.person],
    );
    await sql.query(
      `INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,"creationNonce",title)
      VALUES ($1,$2,$3,$4,'Anna','personal',$5,$1)`,
      [
        id,
        office.space,
        office.bot,
        office.person,
        id === "invito-nome" ? "manuale" : "koala-shared-chat:" + id,
      ],
    );
    await sql.query(
      `INSERT INTO koala_chats_shares(id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$1,'user',$3)`,
      [id, office.space, guest],
    );
    await sql.query(
      `INSERT INTO koala_chats_changes(id,"spaceId","threadId","actorUserId","actorName",kind,payload)
      VALUES ($1,$2,$1,$3,'Anna','shared',$4)`,
      [
        id,
        office.space,
        office.person,
        JSON.stringify({ recipients: [{ kind: "user", id: guest }] }),
      ],
    );
  }
  await sql.query(
    `INSERT INTO koala_chats_exits("spaceId","threadId","userId") VALUES ($1,'invito-uscita',$2)`,
    [office.space, guest],
  );
  for (const id of groups) {
    await sql.query(
      `INSERT INTO chat_groups(id,"spaceId","userId",name,"updatedAt") VALUES ($1,$2,$3,$1,now())`,
      [id, office.space, office.person],
    );
    await sql.query(`INSERT INTO chat_group_members(id,"groupId","botId") VALUES ($1,$1,$2)`, [
      id,
      office.bot,
    ]);
    await sql.query(`INSERT INTO threads(id,"spaceId","groupId","userId") VALUES ($1,$2,$1,$3)`, [
      id,
      office.space,
      office.person,
    ]);
  }
  for (const thread of [...oldChats, ...groups, primary])
    await sql.query(
      `INSERT INTO messages(id,"threadId",seq,role,blocks,"authorUserId") VALUES ($1,$1,1,'user',$2,$3)`,
      [
        thread,
        JSON.stringify([{ type: "text", text: "Cronologia inventata di " + thread }]),
        office.person,
      ],
    );
  await sql.query(
    `INSERT INTO tasks(id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ('incarico-ospite',$1,$2,$3,$4,'Prova','completed',now())`,
    [office.space, office.bot, primary, office.person],
  );
  await sql.query(
    `INSERT INTO runs(id,"spaceId","botId","threadId","userId","taskId",status,trigger,"updatedAt") VALUES ('turno-ospite',$1,$2,$3,$4,'incarico-ospite','completed','user',now())`,
    [office.space, office.bot, primary, office.person],
  );
  for (const [id, created, request, status] of [
    ["invito-tutti", "chat", { everyone: true }, "completed"],
    ["invito-gruppo-nome", "group", { people: [guest] }, "completed"],
    ["invito-effetto-incompleto", "chat", { everyone: true }, "executing"],
  ] as const)
    await sql.query(
      `INSERT INTO external_effects(id,"spaceId","runId",kind,"idempotencyKey",status,request,result,"updatedAt")
      VALUES($1,$2,'turno-ospite','create_shared_chat',$1,$3,$4,$5,now())`,
      [
        id,
        office.space,
        status,
        JSON.stringify(request),
        JSON.stringify({ created, threadId: id }),
      ],
    );
}

export async function verifyHistoricalGuests(sql: Client, db: PrismaClient, office: Company) {
  const chats = createKoalaChatsService(db);
  const scope = { spaceId: office.space, userId: office.person };
  const visitor = { ...scope, userId: guest };
  const canRead = async (id: string) =>
    runAsTenant(visitor, async () => {
      const [row] = await db.$queryRaw<
        { allowed: boolean }[]
      >`SELECT CASE WHEN ${groups.includes(id)}
      THEN koala_can_see_group(${id}) ELSE koala_can_read_thread(${id}) END AS allowed`;
      return row?.allowed;
    });
  const expected = [
    primary,
    "invito-tutti",
    "invito-dubbio",
    "invito-effetto-incompleto",
    "invito-gruppo-dubbio",
  ].sort();
  const notices = await chats.guestNotices(scope);
  expect(notices.map((row) => row.threadId).sort()).toEqual(expected);
  expect(notices.every((row) => row.userId === guest && row.name === "Ospite inventato")).toBe(
    true,
  );
  expect(await chats.guestNotices(visitor)).toEqual([]);
  for (const actor of [scope, visitor]) {
    expect(
      await runAsTenant(actor, () => db.$queryRaw`SELECT id FROM threads WHERE id='invito-nome'`),
    ).toHaveLength(1);
    expect(
      await runAsTenant(actor, () => db.$queryRaw`SELECT "threadId" FROM koala_chat_guest_reviews`),
    ).toEqual([]);
  }
  const events = await sql.query(
    `SELECT "threadId",metadata->>'basis' AS basis FROM audit_events WHERE "spaceId"=$1 AND action='chat.guest_access_suspended' ORDER BY "threadId"`,
    [office.space],
  );
  expect(events.rows).toEqual(
    expected.map((threadId) => ({
      threadId,
      basis: [primary, "invito-tutti"].includes(threadId) ? "reconstructed" : "uncertain",
    })),
  );
  for (const id of [...expected, "invito-uscita"]) expect(await canRead(id), id).toBe(false);
  for (const id of ["invito-nome", "invito-gruppo-nome"]) expect(await canRead(id), id).toBe(true);
  await expect(
    chats.reinviteGuest(visitor, { threadId: "invito-dubbio", userId: guest }),
  ).rejects.toThrow();
  for (const threadId of ["invito-dubbio", "invito-gruppo-dubbio", primary]) {
    expect((await chats.reinviteGuest(scope, { threadId, userId: guest })).saved).toBe(true);
    expect((await chats.reinviteGuest(scope, { threadId, userId: guest })).saved).toBe(true);
    expect(await canRead(threadId)).toBe(true);
    expect(
      (
        await runAsTenant(visitor, () =>
          db.message.findMany({ where: { id: threadId }, select: { blocks: true } }),
        )
      ).map((row) => row.blocks),
    ).toEqual([[{ type: "text", text: "Cronologia inventata di " + threadId }]]);
  }
  expect((await chats.guestNotices(scope)).map((row) => row.threadId).sort()).toEqual([
    "invito-effetto-incompleto",
    "invito-tutti",
  ]);
  expect(
    (
      await sql.query(
        `SELECT count(*)::int AS n FROM audit_events WHERE "spaceId"=$1 AND action='chat.guest_reinvited'`,
        [office.space],
      )
    ).rows,
  ).toEqual([{ n: 3 }]);
  expect(
    (
      await sql.query(
        `SELECT "threadId",blocks FROM messages WHERE id=ANY($1::text[]) ORDER BY id`,
        [[...oldChats, ...groups, primary]],
      )
    ).rows,
  ).toEqual(
    [...oldChats, ...groups, primary].sort().map((threadId) => ({
      threadId,
      blocks: [{ type: "text", text: "Cronologia inventata di " + threadId }],
    })),
  );
}

export async function verifyHistoricalAppointments(sql: Client, db: PrismaClient, office: Company) {
  const service = createKoalaAccessService(db);
  const owner = { spaceId: office.space, userId: office.person };
  const visitor = { spaceId: office.space, userId: guest };
  const notices = () => runAsTenant(owner, () => service.guestAppointmentNotices(owner));
  const visitorNotices = () => runAsTenant(visitor, () => service.guestAppointmentNotices(visitor));
  const role = () => runAsTenant(visitor, () => service.me(visitor)).then((value) => value.role);
  const appoint = () =>
    runAsTenant(owner, () => service.personRole(owner, { userId: guest, role: "companyAdmin" }));
  const lead = () =>
    runAsTenant(owner, () =>
      service.teamLeader(owner, { teamId: "team-incarico-inventato", userId: guest }),
    );
  const receipts = await notices();
  expect(receipts.map((n) => n.role).sort()).toEqual(["companyAdmin", "teamLeader"]);
  expect(receipts.map((n) => n.team)).toContain("Ufficio vendite");
  expect(
    receipts.every(
      (n) =>
        n.person === "Ospite inventato" &&
        guestAppointmentNoticeText(n).includes("accettazione dell’invito aziendale"),
    ),
  ).toBe(true);
  expect(await visitorNotices()).toEqual([]);
  await runAsTenant(visitor, () => service.guestAppointmentNoticeRead(visitor, receipts[0]!.id));
  expect(await notices()).toHaveLength(2);
  expect(await role()).toBe("member");
  await expect(appoint()).rejects.toThrow("accettare l’invito aziendale");
  await expect(lead()).rejects.toThrow("accettare l’invito aziendale");
  await expect(
    sql.query('INSERT INTO koala_company_admins ("spaceId","userId") VALUES($1,$2)', [
      office.space,
      guest,
    ]),
  ).rejects.toThrow("koala_appointment_internal_required");
  for (const n of receipts) {
    await runAsTenant(owner, () => service.guestAppointmentNoticeRead(owner, n.id));
    await runAsTenant(owner, () => service.guestAppointmentNoticeRead(owner, n.id));
  }
  expect(await notices()).toEqual([]);
  const events = () =>
    sql.query(
      `SELECT action,count(*)::int AS n FROM audit_events WHERE "spaceId"=$1
    AND action IN ('access.guest_appointment_suspended','access.guest_appointment_notice_read') GROUP BY action ORDER BY action`,
      [office.space],
    );
  expect((await events()).rows).toEqual([
    { action: "access.guest_appointment_notice_read", n: 2 },
    { action: "access.guest_appointment_suspended", n: 2 },
  ]);
  await sql.query('UPDATE member SET role=$1 WHERE "organizationId"=$2 AND "userId"=$3', [
    "member",
    office.space,
    guest,
  ]);
  await expect(appoint()).rejects.toThrow("accettare l’invito aziendale"); // still an office guest
  await sql.query('UPDATE space_members SET role=$1 WHERE "spaceId"=$2 AND "userId"=$3', [
    "member",
    office.space,
    guest,
  ]);
  expect(await role()).toBe("member");
  await lead();
  expect(await role()).toBe("teamLeader");
  await appoint();
  expect(await role()).toBe("companyAdmin");
  await sql.query('UPDATE member SET role=$1 WHERE "organizationId"=$2 AND "userId"=$3', [
    "guest",
    office.space,
    guest,
  ]);
  expect(await role()).toBe("member");
  expect((await notices()).map((n) => n.role)).toEqual(["companyAdmin"]);
  await sql.query('UPDATE member SET role=$1 WHERE "organizationId"=$2 AND "userId"=$3', [
    "member",
    office.space,
    guest,
  ]);
  expect(await role()).toBe("member");
  await sql.query('UPDATE member SET role=$1 WHERE "organizationId"=$2 AND "userId"=$3', [
    "guest",
    office.space,
    guest,
  ]);
}
