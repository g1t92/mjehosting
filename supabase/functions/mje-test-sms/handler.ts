type Env = (key: string) => string | undefined;
const origin = "https://mjehosting-git-functional-mvp-mje6.vercel.app";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  Vary: "Origin",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hex = /^[a-f0-9]{64}$/;
const e164 = /^\+[1-9]\d{7,14}$/;
const hash = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
function sender(env: Env, id: string) {
  const sid = env("TWILIO_ACCOUNT_SID"),
    keyId = env("TWILIO_API_KEY_SID"),
    auth = env("TWILIO_API_KEY_SECRET"),
    from = env("TWILIO_FROM_NUMBER"),
    to = env("MJE_SMS_TEST_TO");
  if (
    env("MJE_SMS_TEST_ENABLED") !== "true" ||
    id !== env("MJE_SMS_PILOT_USER_ID") ||
    !sid ||
    !/^AC[a-f0-9]{32}$/i.test(sid) ||
    !keyId ||
    !/^SK[a-f0-9]{32}$/i.test(keyId) ||
    !auth ||
    !from ||
    !to ||
    !e164.test(from) ||
    !e164.test(to) ||
    from === to
  )
    return null;
  return { sid, keyId, auth, from, to };
}
export function createSmsHandler(env: Env) {
  return async (req: Request) => {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return json({ error: "method" }, 405);
    if (Number(req.headers.get("content-length")) > 2048)
      return json({ error: "invalid" }, 413);
    const auth = req.headers.get("authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "staff" }, 401);
    try {
      const input = await req.json();
      const { action, participant, week, token, previewHash } = input;
      if (
        !["preview", "send"].includes(action) ||
        typeof participant !== "string" ||
        !uuid.test(participant) ||
        typeof week !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
        (token !== undefined &&
          (typeof token !== "string" || !hex.test(token))) ||
        (action === "send" &&
          (!token ||
            typeof previewHash !== "string" ||
            !hex.test(previewHash))) ||
        Object.keys(input).some(
          (k) =>
            !["action", "participant", "week", "token", "previewHash"].includes(
              k,
            ),
        )
      )
        return json({ error: "invalid" }, 400);
      const base = env("SUPABASE_URL")!,
        key = env("SUPABASE_SERVICE_ROLE_KEY");
      const user = await fetch(base + "/auth/v1/user", {
        headers: { apikey: env("SUPABASE_ANON_KEY")!, Authorization: auth },
      });
      if (!user.ok) return json({ error: "staff" }, 401);
      const { id } = await user.json();
      if (!id || !uuid.test(id) || !key) return json({ error: "staff" }, 403);
      const provider = sender(env, id);
      const server = {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      };
      const args = {
        staff_id: id,
        pid: participant,
        wk: week,
        digest_hex: token ? await hash(token) : null,
      };
      const rpc = async (extra: Record<string, unknown>) => {
        const response = await fetch(base + "/rest/v1/rpc/mje_sunday_sms", {
          method: "POST",
          headers: server,
          body: JSON.stringify({ ...args, ...extra }),
        });
        if (!response.ok) throw Error("database");
        return response.json();
      };
      const profile = await rpc({ claim: false });
      if (profile.error === "staff") return json({ error: "staff" }, 403);
      if (profile.error) return json({ error: profile.error });
      const date = new Date(
        Date.parse(week + "T12:00:00Z") - 86400000,
      ).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
      // Keep free-form names from introducing additional URLs into the text.
      const first = profile.firstName.trim();
      const greeting = /^[\p{L}\p{M} '\u2019-]{1,40}$/u.test(first)
        ? "Hi " + first + "!"
        : "Hi!";
      const question =
        profile.role === "host" ? "Can you host" : "Would you like to join us";
      const prefix =
        "[TEST] MJE Shabbat Connections\n" +
        greeting +
        " " +
        question +
        " for Shabbat starting Fri, " +
        date +
        "? Choose Friday dinner, Shabbat lunch or both by Tue 9 PM ET.\n";
      const suffix = "\nReply STOP to opt out.";
      const body = prefix + origin + "/weekly.html#" + token + suffix;
      const fingerprint = token ? await hash(body) : null;
      if (action === "preview")
        return json({
          prefix,
          suffix,
          previewHash: fingerprint,
          enabled: !!provider,
          previous: profile.previous,
        });
      if (!provider) return json({ error: "disabled" });
      if (previewHash !== fingerprint) return json({ error: "changed" });
      const event = await rpc({
        claim: true,
        expected_name: profile.firstName,
        expected_role: profile.role,
      });
      if (!event.id || !uuid.test(event.id))
        return json({ error: event.error || "unavailable" });
      let status = "unknown",
        providerId = null;
      try {
        const res = await fetch(
          "https://api.twilio.com/2010-04-01/Accounts/" +
            provider.sid +
            "/Messages.json",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(15000),
            headers: {
              Authorization:
                "Basic " + btoa(provider.keyId + ":" + provider.auth),
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
              From: provider.from,
              To: provider.to,
              Body: body,
            }),
          },
        );
        if (res.ok) {
          const result = await res.json();
          if (/^SM[a-f0-9]{32}$/i.test(result.sid)) {
            providerId = result.sid;
            status = ["failed", "undelivered", "canceled"].includes(
              result.status,
            )
              ? "failed"
              : "accepted";
          }
        } else if ([400, 401, 403, 404, 429].includes(res.status))
          status = "failed";
      } catch {
        /* No automatic retry after an uncertain provider response. */
      }
      const saved = await fetch(
        base +
          "/rest/v1/mje_sunday_sms_tests?id=eq." +
          event.id +
          "&status=eq.sending&select=id",
        {
          method: "PATCH",
          headers: { ...server, Prefer: "return=representation" },
          body: JSON.stringify({ status, provider_id: providerId }),
        },
      );
      if (!saved.ok || (await saved.json()).length !== 1)
        return json({ status: "unknown" });
      return json({ status });
    } catch {
      return json({ error: "unavailable" }, 500);
    }
  };
}
