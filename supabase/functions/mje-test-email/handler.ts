const origin = "https://mjehosting-git-functional-mvp-mje6.vercel.app";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  Vary: "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
type Env = (key: string) => string | undefined;
export function createHandler(
  pilotId: string,
  inbox: string,
  logos: unknown[],
  env: Env,
) {
  return async (req: Request) => {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST")
      return json({ error: "Method not allowed" }, 405);
    try {
      const auth = req.headers.get("authorization") || "";
      if (!auth.startsWith("Bearer "))
        return json({ error: "Staff sign-in required" }, 401);
      const base = env("SUPABASE_URL")!,
        key = env("SUPABASE_ANON_KEY")!;
      const headers = { apikey: key, Authorization: auth };
      const who = await fetch(base + "/auth/v1/user", { headers });
      if (!who.ok) return json({ error: "Sign in again" }, 401);
      const user = await who.json();
      if (
        !pilotId ||
        !inbox ||
        user.id !== pilotId ||
        user.email?.toLowerCase() !== inbox
      )
        return json(
          { error: "Test delivery is restricted to the pilot administrator" },
          403,
        );
      const staff = await fetch(base + "/rest/v1/mje_staff?select=user_id", {
        headers,
      });
      if (
        !staff.ok ||
        !(await staff.json()).some(
          (x: { user_id: string }) => x.user_id === user.id,
        )
      )
        return json({ error: "Staff access required" }, 403);
      const input = await req.json();
      if (
        !input ||
        typeof input !== "object" ||
        Object.keys(input).length !== 1
      )
        return json({ error: "Select one test." }, 400);
      let eventId = input.event_id;
      const weekly = input.weekly;
      const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
      if (
        weekly !== undefined &&
        (!weekly ||
          typeof weekly.participant !== "string" ||
          !uuid.test(weekly.participant) ||
          typeof weekly.week !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(weekly.week) ||
          (weekly.token !== undefined &&
            (typeof weekly.token !== "string" ||
              !/^[a-f0-9]{64}$/.test(weekly.token))) ||
          Object.keys(weekly).some(
            (k) => !["participant", "week", "token"].includes(k),
          ))
      )
        return json({ error: "Invalid weekly invitation." }, 400);
      let weeklyUrl = "";
      if (
        eventId !== undefined &&
        (typeof eventId !== "string" || !uuid.test(eventId))
      )
        return json({ error: "Invalid event." }, 400);
      let template_id = input.template_id;
      if (
        !eventId &&
        !weekly &&
        (typeof template_id !== "string" || !/^[a-z_]{1,50}$/.test(template_id))
      )
        return json({ error: "Choose a valid template" }, 400);

      const apiKey = env("RESEND_API_KEY");
      if (!apiKey) return json({ error: "Test email unavailable." }, 503);
      let firstName = "Alex";
      let serviceHeaders: Record<string, string> | undefined;
      if (eventId || weekly) {
        const key = env("SUPABASE_SERVICE_ROLE_KEY");
        if (!key) return json({ error: "Test email unavailable." }, 503);
        serviceHeaders = {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        };
        let rpc = "mje_claim_pilot_email";
        let params: Record<string, unknown> = { event_id: eventId };
        if (weekly) {
          // A supplied token must match the current invite. A new one can
          // only be claimed when there is no active link for this week.
          const hex = (bytes: Uint8Array) =>
            Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
          const token =
            weekly.token ?? hex(crypto.getRandomValues(new Uint8Array(32)));
          weeklyUrl = origin + "/weekly.html#" + token;
          rpc = "mje_claim_weekly_test";
          params = {
            staff_id: user.id,
            pid: weekly.participant,
            wk: weekly.week,
            digest_hex: hex(
              new Uint8Array(
                await crypto.subtle.digest(
                  "SHA-256",
                  new TextEncoder().encode(token),
                ),
              ),
            ),
            create_link: weekly.token === undefined,
          };
        }
        const claim = await fetch(base + "/rest/v1/rpc/" + rpc, {
          method: "POST",
          headers: serviceHeaders,
          body: JSON.stringify(params),
        });
        if (!claim.ok) return json({ error: "Cannot start test." }, 502);
        const [event] = await claim.json();
        if (!event)
          return json({ error: "Test unavailable or already attempted." }, 409);
        if (weekly) eventId = event.event_id;
        firstName = event.first_name;
        template_id = event.template_id;
      }

      // Once provider acceptance is uncertain, never retry automatically.
      let outcome = "failed",
        providerId: string | null = null;
      try {
        const result = await fetch(
          base +
            "/rest/v1/mje_email_templates?select=subject,body,cta_label,cta_url&id=eq." +
            encodeURIComponent(template_id),
          { headers },
        );
        if (!result.ok) return json({ error: "Cannot load template" }, 502);
        const [t] = await result.json();
        if (!t) return json({ error: "Template not found" }, 404);
        const samples: Record<string, string> = {
          first_name: firstName,
          shabbat_date: weekly
            ? new Date(
                Date.parse(weekly.week + "T12:00:00Z") - 86400000,
              ).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              })
            : "December 18, 2026",
          meal: "Friday night dinner",
          guest_matches: "Example guest — Friday night dinner — 212-555-0100",
          host_registration_url: "[Host registration link — pending launch]",
          guest_registration_url: "[Guest registration link — pending launch]",
          weekly_url: "[Personalized weekly link — not yet active]",
        };
        const fill = (s: string) =>
          s.replace(/\{\{(\w+)\}\}/g, (m, k) =>
            Object.hasOwn(samples, k) ? samples[k] : m,
          );
        const subject = "[TEST] " + fill(t.subject).replace(/[\r\n]+/g, " ");
        // Only the server-built button and plain-text CTA get the private
        // address. Never interpolate a raw token into editable content.
        const banner = weekly
          ? "TEST INVITATION — private pilot link · Vercel access required"
          : "TEST MESSAGE — fictional details; links inactive";
        const body = fill(t.body);
        const label = fill(t.cta_label || "Respond for Shabbat");
        const cta = weekly
          ? "\n\n" + label + "\n" + weeklyUrl
          : t.cta_label
            ? "\n\n" + fill(t.cta_label) + " — " + fill(t.cta_url)
            : "";
        const html =
          '<div style="max-width:580px;margin:auto;font-family:Arial,sans-serif;color:#22343b;padding:24px;border:1px solid #d9e4e1;border-radius:12px"><div style="text-align:center;background-color:#ffffff;font-size:0;padding:4px 0"><img src="cid:mje-logo" alt="MJE" width="108" height="59" style="display:inline-block;vertical-align:middle;margin:6px 12px;border:0"><img src="cid:shabbat-logo" alt="Shabbat Connections" width="184" height="44" style="display:inline-block;vertical-align:middle;margin:6px 12px;border:0;font:bold 15px Arial,sans-serif;color:#176a76"></div><p style="font-size:12px;color:#526872">' +
          esc(banner) +
          '</p><hr style="border:0;border-top:1px solid #d9e4e1"><div style="line-height:1.65">' +
          esc(body).replace(/\n/g, "<br>") +
          "</div>" +
          (weekly
            ? '<p><a style="display:block;background:#176a76;color:#fff;padding:14px;text-align:center;border-radius:6px;text-decoration:none;font-weight:bold" href="' +
              esc(weeklyUrl) +
              '">' +
              esc(label) +
              '</a></p><p style="font-size:12px">Keep this link private. It lets you edit this response until Tuesday at 9 PM Eastern.</p>'
            : t.cta_label
              ? '<p style="background:#176a76;color:white;padding:12px;text-align:center;border-radius:6px">' +
                esc(fill(t.cta_label)) +
                '</p><p style="font-size:12px">' +
                esc(fill(t.cta_url)) +
                "</p>"
              : "") +
          '<hr style="border:0;border-top:1px solid #d9e4e1"><small>Manhattan Jewish Experience · Test only</small></div>';

        const sendHeaders: Record<string, string> = {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        };
        if (eventId) sendHeaders["Idempotency-Key"] = "pilot-email/" + eventId;
        outcome = "unknown";
        const sent = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: sendHeaders,
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            from: "MJE Shabbat Connections <onboarding@resend.dev>",
            to: [inbox],
            subject,
            text: banner + "\n\n" + body + cta,
            html,
            attachments: logos,
          }),
        });
        if (!sent.ok) {
          if ([400, 401, 403, 422, 429].includes(sent.status))
            outcome = "failed";
          return json({ error: "Test email was not confirmed." }, 502);
        }
        const data = await sent.json();
        if (!data.id)
          return json({ error: "No confirmation from provider." }, 502);
        providerId = data.id;
        outcome = "accepted";
        return json({ accepted: true, id: providerId, recipient: inbox });
      } finally {
        if (eventId && serviceHeaders) {
          const saved = await fetch(
            base +
              (weekly
                ? "/rest/v1/mje_weekly_test_events?id=eq."
                : "/rest/v1/mje_pilot_email_events?id=eq.") +
              eventId +
              "&status=eq.sending&select=id",
            {
              method: "PATCH",
              headers: { ...serviceHeaders, Prefer: "return=representation" },
              body: JSON.stringify({
                status: outcome,
                provider_id: providerId,
              }),
            },
          );
          if (!saved.ok || (await saved.json()).length !== 1)
            throw Error("History unavailable");
        }
      }
    } catch {
      return json(
        {
          error: "Could not confirm test email. Check history before retrying.",
        },
        500,
      );
    }
  };
}
