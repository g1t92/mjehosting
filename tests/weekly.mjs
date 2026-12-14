// Offline integration checks with a temporary Postgres and mocked Auth.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { createWeeklyHandler } from "../supabase/functions/mje-weekly/handler.ts";
const db = new PGlite();
await db.exec(`
create schema mje_private;
create role authenticated; create role anon; create role service_role;
create table mje_staff(user_id uuid);
create table mje_participants(id uuid primary key,first_name text,role text,status text,email_consent boolean,share_consent boolean);
create table mje_weeks(shabbat date primary key);
create table mje_invites(id uuid default gen_random_uuid(),participant_id uuid,shabbat date,token_hash text unique,expires_at timestamptz,revoked_at timestamptz,unique(participant_id,shabbat));
create table mje_responses(participant_id uuid,shabbat date,friday_seats smallint,lunch_seats smallint,notes text,updated_at timestamptz default now(),primary key(participant_id,shabbat));
create table mje_matches(host_id uuid,guest_id uuid,meal text,status text,shabbat date);
grant all on all tables in schema public to service_role;
insert into mje_weeks values ('2099-01-03'),('2099-07-04'),('2020-01-04');`);
const dir = "supabase/migrations/";
await db.exec(
  readFileSync(
    dir + readdirSync(dir).find((s) => s.endsWith("_weekly_links.sql")),
    "utf8",
  ),
);
const staff = "11111111-1111-4111-a111-111111111111",
  host = "22222222-2222-4222-a222-222222222222",
  guest = "33333333-3333-4333-a333-333333333333";
const week = "2099-01-03";
await db.query("insert into mje_staff values ($1)", [staff]);
await db.query(
  "insert into mje_participants values ($1,'Alex','host','approved',true,false),($2,'Sam','guest','pending',true,true)",
  [host, guest],
);
await db.exec("set role anon");
await assert.rejects(
  db.query("select mje_weekly_reply($1)", ["test"]),
  /permission denied/,
);
await db.exec("set role authenticated");
await assert.rejects(
  db.query("select mje_weekly_manage($1,$2,$3)", [staff, "list", week]),
  /permission denied/,
);
await db.exec("set role service_role");
const handle = createWeeklyHandler((k) =>
  k === "SUPABASE_URL" ? "https://test.invalid" : "mock",
);
globalThis.fetch = async (url, opts) => {
  if (url.endsWith("/auth/v1/user"))
    return Response.json({
      id: opts.headers.Authorization === "Bearer valid" ? staff : host,
    });
  const data = JSON.parse(opts.body);
  assert.equal(opts.headers.Authorization, "Bearer mock");
  const name = url.split("/").at(-1);
  assert(["mje_weekly_manage", "mje_weekly_reply"].includes(name));
  const keys = Object.keys(data);
  const result = await db.query(
    "select " +
      name +
      "(" +
      keys.map((k, i) => k + "=> $" + (i + 1)).join(",") +
      ") result",
    Object.values(data).map((x) =>
      x && typeof x === "object" ? JSON.stringify(x) : x,
    ),
  );
  return Response.json(result.rows[0].result);
};
async function call(body, auth = "") {
  const res = await handle(
    new Request("https://edge.test", {
      method: "POST",
      body: JSON.stringify(body),
      headers: auth ? { Authorization: "Bearer " + auth } : {},
    }),
  );
  return res.json();
}
const manage = (action, participant = host, w = week) =>
  call({ action, participant, week: w }, "valid");
const read = (token) => call({ action: "read", token });
const save = (token, friday, lunch, version = "new") =>
  call({
    action: "save",
    token,
    friday,
    lunch,
    notes: "Sample",
    version,
    participant: guest,
    week: "2020-01-04",
  });
assert.equal(
  (await call({ action: "issue", participant: host, week })).error,
  "staff",
);
assert.equal(
  (
    await call(
      { action: "issue", participant: host, week, staff_id: staff },
      "other",
    )
  ).error,
  "staff",
);
assert.equal((await manage("issue", guest)).error, "ineligible");
assert.equal((await manage("issue", host, "2020-01-04")).error, "closed");
const first = await manage("issue");
assert.match(first.token, /^[a-f0-9]{64}$/);
assert.equal(new Date(first.deadline).getUTCHours(), 2);
assert.equal(
  new Date((await manage("list", host, "2099-07-04")).deadline).getUTCHours(),
  1,
);
const { token } = await manage("issue");
assert.equal((await read(first.token)).error, "unavailable");
assert.equal((await read("a".repeat(64))).error, "unavailable");
assert.deepEqual((await manage("list")).active, [host]);
assert.equal((await read(token)).version, "new");
const saved = await save(token, 3, 2);
assert.equal(saved.notes, null);
assert.equal(saved.friday, 3);
assert.equal(saved.week, week);
assert.equal(saved.role, "host");
assert.equal((await save(token, 0, 0)).error, "changed");
assert.equal((await save(token, 31, 0, saved.version)).error, "invalid");
await db.query("update mje_participants set status='approved' where id=$1", [
  guest,
]);
const g = (await manage("issue", guest)).token;
assert.equal((await save(g, 2, 0)).error, "invalid");
const guestReply = await save(g, 1, 1);
assert.equal(guestReply.notes, "Sample");
await db.query(
  "insert into mje_matches values($1,$2,'friday','suggested',$3)",
  [host, guest, week],
);
assert.equal((await save(g, 0, 0, guestReply.version)).error, "matched");
assert.equal((await save(token, 0, 0, saved.version)).error, "matched");
await db.exec("update mje_matches set status='cancelled'");
assert.equal((await save(g, 0, 0, guestReply.version)).lunch, 0);
await manage("revoke");
assert.equal((await read(token)).error, "unavailable");
await db.exec(
  "update mje_participants set email_consent=false; update mje_participants set email_consent=true",
);
assert.equal((await read(g)).error, "unavailable");
const exp = (await manage("issue")).token;
await db.exec("update mje_invites set expires_at=now()-interval '1 minute'");
assert.equal((await read(exp)).error, "unavailable");
await db.close();
console.log("Weekly link, cutoff, consent, conflict and meal checks passed");
