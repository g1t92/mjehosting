// Node 24. Disposable Postgres and simulated HTTP. No real SMS or credentials.
import { createSmsHandler } from "../supabase/functions/mje-test-sms/handler.ts";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const db = new PGlite();
await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create table mje_participants(id uuid primary key,first_name text,role text,status text,email_consent boolean,sms_consent boolean,share_consent boolean);
create table mje_weeks(shabbat date primary key);
create table mje_staff(user_id uuid);
create table mje_invites(participant_id uuid,shabbat date,token_hash text,expires_at timestamptz,revoked_at timestamptz);
grant all on all tables in schema public to service_role;
`);
const dir = "supabase/migrations/";
await db.exec(
  readFileSync(
    dir + readdirSync(dir).find((s) => s.endsWith("_sunday_sms_tests.sql")),
    "utf8",
  ),
);
const q = async (sql, ...args) => (await db.query(sql, args)).rows;
const staff = crypto.randomUUID(),
  person = crypto.randomUUID(),
  other = crypto.randomUUID(),
  week = "2099-01-03",
  token = "d".repeat(64);
const digest = (s) => createHash("sha256").update(s).digest("hex");
await q("insert into mje_staff values($1)", staff);
await q(
  "insert into mje_participants values ($1,'Ruth','guest','approved',true,true,true)",
  person,
);
await q("insert into mje_weeks values ($1)", week);
await q(
  "insert into mje_invites values($1,$2,$3,now()+interval '2 weeks',null)",
  person,
  week,
  digest(token),
);
for (const role of ["anon", "authenticated"]) {
  await db.exec("set role " + role);
  await assert.rejects(
    q("select * from mje_sunday_sms_tests"),
    /permission denied/,
  );
  await assert.rejects(
    q("select mje_sunday_sms($1,$2,$3,null,false)", staff, person, week),
    /permission denied/,
  );
}
await db.exec("set role service_role");
const config = {
  SUPABASE_URL: "https://test.invalid",
  SUPABASE_ANON_KEY: "mock",
  SUPABASE_SERVICE_ROLE_KEY: "server",
};
const handler = createSmsHandler((k) => config[k]);
const messages = [];
let mode = "ok";
globalThis.fetch = async (url, opts) => {
  if (url.endsWith("/auth/v1/user"))
    return Response.json({
      id: opts.headers.Authorization === "Bearer staff" ? staff : other,
    });
  if (url.startsWith("https://api.twilio.com/")) {
    assert.equal(opts.method, "POST");
    const msg = Object.fromEntries(opts.body);
    assert.equal(msg.To, config.MJE_SMS_TEST_TO);
    assert.equal(msg.From, config.TWILIO_FROM_NUMBER);
    assert.equal(
      opts.headers.Authorization,
      "Basic " + btoa(config.TWILIO_API_KEY_SID + ":fake"),
    );
    messages.push(msg);
    if (mode === "timeout") throw Error("timeout");
    return Response.json({ sid: "SM" + "f".repeat(32), status: "queued" });
  }
  assert.equal(opts.headers.Authorization, "Bearer server");
  const args = JSON.parse(opts.body);
  if (url.endsWith("/rpc/mje_sunday_sms")) {
    const keys = Object.keys(args);
    const rows = await q(
      "select mje_sunday_sms(" +
        keys.map((k, i) => k + "=>$" + (i + 1)).join(",") +
        ") result",
      ...Object.values(args),
    );
    return Response.json(rows[0].result);
  }
  assert(url.includes("mje_sunday_sms_tests?"));
  return Response.json(
    await q(
      "update mje_sunday_sms_tests set status=$1,provider_id=$2 where id=$3 and status='sending' returning id",
      args.status,
      args.provider_id,
      url.split("id=eq.")[1].split("&")[0],
    ),
  );
};
const call = async (params = {}, auth = "staff") => {
  const res = await handler(
    new Request("https://test.invalid", {
      method: "POST",
      headers: auth ? { authorization: "Bearer " + auth } : {},
      body: JSON.stringify({
        action: "preview",
        participant: person,
        week,
        ...params,
      }),
    }),
  );
  return res.json();
};
assert.equal((await call({}, "")).error, "staff");
assert.equal((await call({}, "other")).error, "staff");
assert.equal((await call({ week: "2020-01-04" })).error, "closed");
assert.equal((await call({ token: "b".repeat(64) })).error, "link");
const preview = await call({ token });
assert.match(
  preview.prefix,
  /Hi Ruth! Would you like to join us for Shabbat starting Fri, Jan 2/,
);
assert.equal(preview.enabled, false);
assert.equal((await call()).previewHash, null);
const send = { action: "send", token, previewHash: preview.previewHash };
assert.equal((await call(send)).error, "disabled");
assert.deepEqual(await q("select id from mje_sunday_sms_tests"), []);
Object.assign(config, {
  TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
  TWILIO_API_KEY_SID: "SK" + "c".repeat(32),
  TWILIO_API_KEY_SECRET: "fake",
  TWILIO_FROM_NUMBER: "+12125550101",
  MJE_SMS_TEST_TO: "+12125550102",
  MJE_SMS_PILOT_USER_ID: other,
  MJE_SMS_TEST_ENABLED: "true",
});
assert.equal((await call(send)).error, "disabled");
config.MJE_SMS_PILOT_USER_ID = staff;
assert.equal((await call({ ...send, to: "+12125550103" })).error, "invalid");
await q("update mje_participants set sms_consent=false");
assert.equal((await call(send)).error, "ineligible");
await q("update mje_participants set sms_consent=true,share_consent=false");
assert.equal((await call(send)).error, "ineligible");
await q("update mje_participants set share_consent=true,first_name='Miriam'");
assert.equal((await call(send)).error, "changed");
await q("update mje_participants set first_name='Ruth'");
assert.equal(messages.length, 0);
const results = await Promise.all([call(send), call(send)]);
assert.deepEqual(results.map((x) => x.status || x.error).sort(), [
  "accepted",
  "attempted",
]);
assert.equal(messages.length, 1);
assert.equal(
  messages[0].Body,
  preview.prefix +
    "https://mjehosting-git-functional-mvp-mje6.vercel.app/weekly.html#" +
    token +
    preview.suffix,
);
assert.equal((await call({ token })).previous, "accepted");
await q("update mje_invites set revoked_at=now()");
assert.equal((await call(send)).error, "link");
const newToken = "e".repeat(64);
await q(
  "update mje_invites set revoked_at=null,token_hash=$1",
  digest(newToken),
);
await q("update mje_participants set role='host',share_consent=false");
const host = await call({ token: newToken });
assert.match(host.prefix, /Can you host/);
mode = "timeout";
const hostSend = {
  action: "send",
  token: newToken,
  previewHash: host.previewHash,
};
assert.equal((await call(hostSend)).status, "unknown");
assert.equal((await call(hostSend)).error, "attempted");
assert.equal(messages.length, 2);
await db.close();
console.log(
  "Sunday SMS previews, permissions, consent, revocation, fixed recipient and duplicate handling passed",
);
