// Playwright with synthetic data. No requests leave the browser.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {},
  );
  try {
    const context = await browser.newContext({
      viewport: { width: 375, height: 850 },
    });
    const page = await context.newPage();
    context.setDefaultTimeout(4000);
    const matches = [],
      history = [],
      mail = [];
    let sent = 0;
    let mailFailed = false;
    const errors = [],
      answers = new Map(),
      links = new Map(),
      actions = [];
    context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    const people = ["host", "guest", "pending"].map((role, i) => ({
      id: String(i + 1),
      email: "person@example.test",
      phone: "5551234567",
      first_name: i === 0 ? "Alex" : "Ruth",
      last_name: "Example",
      role: i === 0 ? "host" : "guest",
      status: i === 2 ? "pending" : "approved",
      email_consent: true,
      sms_consent: true,
      share_consent: true,
    }));
    await context.route("**/*", async (r) => {
      const req = r.request(),
        url = new URL(req.url()),
        path = url.pathname.slice(1);
      if (url.hostname === "pilot.test") {
        if (
          /^[a-z.-]+\.(svg|webp|js|html|css)$/.test(path) &&
          fs.existsSync(path)
        )
          return r.fulfill({ path });
        return r.abort();
      }
      const reply = (json) =>
        r.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      if (path === "functions/v1/mje-host-email") {
        const { match, action, ticket } = req.postDataJSON();
        assert.equal(match, "test-match");
        if (action === "approve") {
          matches[0].status = "approved";
          return reply({ host: "accepted", guest: "skipped" });
        }
        if (action === "preview")
          return reply({
            to: "pilot@example.test",
            subject: "Dinner",
            body: "Ruth Example 5551234567",
            ticket: "test",
            action: sent ? "resend" : "send",
          });
        assert.equal(action, sent ? "resend" : "send");
        assert.equal(ticket, "test");
        sent++;
        return reply({
          status: "accepted",
          timestamp: new Date().toISOString(),
        });
      }
      if (path === "functions/v1/mje-test-sms") {
        const payload = req.postDataJSON();
        assert.equal(req.headers().authorization, "Bearer fake");
        assert.equal(payload.action, "preview");
        assert.equal(payload.week, "2099-01-03");
        const who = people.find((p) => p.id === payload.participant);
        if (payload.token) assert.equal(links.get(payload.token).id, who.id);
        return reply({
          prefix:
            "[TEST] MJE Shabbat Connections\nHi " +
            who.first_name +
            "! " +
            (who.role === "host"
              ? "Can you host"
              : "Would you like to join us") +
            " for Shabbat starting Fri, Jan 2? Choose Friday dinner, Shabbat lunch or both by Tue 9 PM ET.\n",
          suffix: "\nReply STOP to opt out.",
          enabled: false,
        });
      }
      if (path === "functions/v1/mje-weekly") {
        const { action, token, participant, week, friday, lunch, notes } =
          req.postDataJSON();
        actions.push(action);
        const personal = ["read", "save"].includes(action);
        assert.equal(
          req.headers().authorization,
          personal ? undefined : "Bearer fake",
        );
        const deadline = "2098-12-31T02:00:00Z";
        if (action === "list")
          return reply({
            deadline,
            active: [...links.values()].map((p) => p.id),
          });
        if (action === "revoke") {
          links.clear();
          return reply({ revoked: true });
        }
        if (action === "issue") {
          const secret = participant.repeat(64);
          links.set(secret, {
            ...people.find((p) => p.id === participant),
            week,
          });
          return reply({ token: secret, deadline });
        }
        const p = links.get(token);
        if (!p) return reply({ error: "unavailable" });
        if (action === "save")
          answers.set(p.id, {
            participant_id: p.id,
            updated_at: "2098-12-29T12:00:00Z",
            friday_seats: friday,
            lunch_seats: lunch,
            notes,
          });
        const previous = answers.get(p.id);
        return reply({
          firstName: p.first_name,
          role: p.role,
          week: p.week,
          deadline,
          version: previous ? "edited" : "new",
          friday: previous?.friday_seats ?? null,
          lunch: previous?.lunch_seats ?? null,
          notes: previous?.notes,
        });
      }
      if (path.endsWith("mje_matches")) {
        if (req.method() === "POST")
          matches.push({ id: "test-match", ...req.postDataJSON() });
        return reply(matches);
      }
      if (path.endsWith("mje_weekly_test_events")) return reply(history);
      if (path === "functions/v1/mje-test-email") {
        assert.equal(req.headers().authorization, "Bearer fake");
        const body = req.postDataJSON();
        mail.push(body);
        const { participant, week, token } = body.weekly;
        if (mailFailed)
          return r.fulfill({
            status: 403,
            json: {},
            headers: { "access-control-allow-origin": "*" },
          });
        await new Promise((resolve) => setTimeout(resolve, 150));
        if (!token) links.set("new", { id: participant });
        history.push({
          participant_id: participant,
          shabbat: week,
          status: "accepted",
          attempted_at: new Date().toISOString(),
          attempts: 1,
        });
        return reply({ accepted: true });
      }
      if (path.endsWith("mje_staff")) return reply([{ user_id: "fake" }]);
      if (path.endsWith("mje_participants")) return reply(people);
      if (path.endsWith("mje_responses")) {
        if (req.method() === "PATCH") {
          assert.equal(
            url.searchParams.get("updated_at"),
            "eq.2098-12-29T12:00:00Z",
          );
          assert.equal(url.searchParams.get("friday_seats"), "eq.3");
          return reply([]); // Someone submitted a newer reply.
        }
        return reply([...answers.values()]);
      }
      if (path.endsWith("mje_test_email") || path.includes("functions/"))
        errors.push(path);
      return reply([]);
    });
    await page.addInitScript(() =>
      sessionStorage.setItem("mje-preview-token", "fake"),
    );
    await page.goto("https://pilot.test/admin.html");
    await page.fill("#week", "2099-01-02");
    await page.click("#refresh");
    await page.getByText(/Weekly dashboard · Jan 2/).waitFor();
    assert.equal(await page.locator("#weekly-person option").count(), 2);
    for (const id of ["1", "2"]) {
      await page.selectOption("#weekly-person", id);
      assert(await page.locator("#sms-panel").isHidden());
      const issued = actions.filter((a) => a === "issue").length;
      await page.click("#preview-sms");
      await page.getByText(/Private response link/).waitFor();
      assert.equal(actions.filter((a) => a === "issue").length, issued);
      assert(await page.locator("#send-sms").isHidden());
      await page.click("#sms-link-action");
      await page.waitForSelector("#open-reply");
      await page.waitForSelector("#sms-bubble a");
      assert(
        await page.evaluate(
          () =>
            document.querySelector("#sms-bubble a").href ===
            document.getElementById("open-reply").href,
        ),
      );
      assert.match(await page.textContent("#sms-note"), /No text was sent/);
      assert.equal(
        await page.textContent("#sms-bubble a"),
        id === "1" ? "Share availability" : "Request a meal",
      );
      assert(await page.locator("#send-sms").isHidden());
      if (process.env.SCREENSHOTS)
        await page.locator("#weekly-links").screenshot({ path: "links.png" });
      const [form] = await Promise.all([
        context.waitForEvent("page"),
        page.click(id === "1" ? "#open-reply" : "#sms-bubble a"),
      ]);
      await form.waitForSelector("#reply");
      assert(!form.url().includes("#"));
      assert.match(await form.textContent("#kicker"), /Friday, January 2/);
      assert.equal(await form.textContent("#friDate"), "January 2");
      assert.equal(await form.textContent("#satDate"), "January 3");
      for (const width of [320, 375, 960]) {
        await form.setViewportSize({ width, height: 860 });
        assert(
          await form.evaluate(
            () => document.documentElement.scrollWidth === innerWidth,
          ),
        );
        if (process.env.SCREENSHOTS)
          await form.screenshot({
            path: "form" + id + width + ".png",
            fullPage: true,
          });
      }
      await form.click("#submit");
      assert.match(await form.textContent("#notice"), /Select a meal/);
      if (id === "1") {
        await form.fill("#fri", "3");
        await form.fill("#sat", "1");
      } else {
        await form.check("#fri");
        await form.fill("#notes", "Vegetarian");
      }
      await form.click("#submit");
      await form.waitForSelector("#edit");
      assert.equal(answers.get(id).friday_seats, id === "1" ? 3 : 1);
      if (id === "2") {
        assert.equal(answers.get(id).notes, "Vegetarian");
        await form.click("#edit");
        await form.check("#decline");
        assert(!(await form.isChecked("#fri")));
        await form.click("#submit");
        await form.waitForSelector("#edit");
        assert.equal(answers.get(id).friday_seats, 0);
        page.once("dialog", (d) => d.accept());
        await page.click("#revoke-link");
        await page.getByText(/Link revoked/).waitFor();
        await form.click("#edit");
        await form.click("#submit");
        await form.getByText("Link unavailable").waitFor();
      }
      await form.close();
      await page.click("#refresh");
      await page.getByText(new RegExp(id + " of 2 eligible")).waitFor();
    }
    assert.match(await page.textContent("#weekly-counts"), /1 unavailable/);
    assert.deepEqual(
      await page.locator("#weekly-stats strong").allTextContents(),
      ["4", "4", "0", "0", "0", "0"],
    );
    assert.equal(actions.filter((a) => a === "save").length, 4);
    await page.getByRole("button", { name: "Edit availability" }).click();
    await page.locator("#host-responses .meal-fields input").first().fill("4");
    await page.getByRole("button", { name: "Save changes" }).first().click();
    await page
      .locator("#directory [role=alert]")
      .filter({ hasText: /response changed/ })
      .waitFor();
    assert.equal(mail.length, 0);
    const stats = async (expected) => {
      await page.click("#refresh");
      await page.waitForFunction(
        (e) =>
          [...document.querySelectorAll("#weekly-stats strong")]
            .map((el) => el.textContent)
            .join(",") === e,
        expected,
      );
    };
    answers.get("2").friday_seats = 1;
    await stats("4,4,1,1,0,0");
    const board = page.locator("#matching-board");
    const savePair = board.getByText("Save for approval");
    assert.ok(await savePair.isDisabled());
    await board.getByText("Shabbat lunch").click();
    await board.getByText("No unmatched requests.").waitFor();
    await board.getByText("Friday dinner").click();
    await board.locator("[name=pair-guest]").check();
    await board.locator("[name=pair-host]").check();
    await savePair.click();
    await board.getByText(/saved for approval/).waitFor();
    assert.equal(await board.locator("[name=pair-guest]").count(), 0);
    assert.equal(sent, 0);
    assert.deepEqual(matches[0], {
      id: "test-match",
      meal: "friday",
      status: "suggested",
      guest_id: "2",
      host_id: "1",
      shabbat: "2099-01-03",
    });
    await stats("4,3,1,0,1,0");
    assert.deepEqual(
      await page.locator(".meal-counts span").allTextContents(),
      [
        "Friday dinner · 3",
        "Shabbat lunch · 1",
        "Friday dinner · 2",
        "Shabbat lunch · 1",
        "Friday dinner · 1",
        "Shabbat lunch · 0",
        "Friday dinner · 0",
        "Shabbat lunch · 0",
      ],
    );
    await page
      .locator("#suggested-matches")
      .getByRole("button", { name: "Approve", exact: true })
      .click();
    await page
      .getByText(/Match approved.*host: accepted, guest: skipped/)
      .waitFor();
    await stats("4,3,1,0,0,1");
    for (const width of [320, 375, 768, 1024, 1240]) {
      await page.setViewportSize({ width, height: 950 });
      assert(
        await page.evaluate(() =>
          [...document.querySelectorAll(".stat,#weekly-links")].every(
            (el) =>
              el.getBoundingClientRect().right <= innerWidth &&
              el.scrollWidth <= el.clientWidth,
          ),
        ),
      );
      if (process.env.SCREENSHOTS && [375, 1240].includes(width))
        await page
          .locator('[aria-labelledby="weekly-title"]')
          .screenshot({ path: "seats" + width + ".png" });
    }
    const hostSend = page.getByRole("button", {
      name: "Send host email",
      exact: true,
    });
    await hostSend.click();
    await page.locator("dialog").getByText("Ruth Example 5551234567").waitFor();
    await page.locator("dialog button").first().click();
    assert.equal(sent, 0);
    await hostSend.click();
    await page.getByText("Confirm test send").evaluate((b) => {
      b.click();
      b.click();
    });
    await page.getByText("Resend host email").click();
    await page.getByText("Confirm test resend").click();
    await page.getByText(/Test accepted by Resend/).waitFor();
    assert.equal(sent, 2);
    matches.pop();
    await stats("4,4,1,1,0,0");
    await page.selectOption("#weekly-person", "2");
    const send = page.locator("#send-invite");
    await send.evaluate((b) => {
      b.click();
      b.click();
    });
    await page
      .getByText("Sending the weekly invitation", { exact: false })
      .waitFor();
    assert(await send.isDisabled());
    await page
      .locator("#invite-result")
      .filter({ hasText: "accepted" })
      .waitFor();
    assert.doesNotMatch(
      await page.locator("#directory").innerText(),
      /Weekly invitation|Edit user|Test email history/,
    );
    await page.click("#guest-nav");
    await page.locator("#people-list summary").first().click();
    await page
      .locator("#people-list")
      .getByText(/Weekly invitation · Shabbat 2099-01-02/)
      .waitFor();
    await page.click("#dashboard-nav");
    assert.deepEqual(mail, [
      { weekly: { participant: "2", week: "2099-01-03" } },
    ]);
    assert(await send.isDisabled());
    page.once("dialog", (d) => d.accept());
    await page.click("#issue-link");
    await page.waitForSelector("#open-reply");
    mailFailed = true;
    await send.click();
    await page
      .locator("#invite-result")
      .filter({ hasText: "unconfirmed" })
      .waitFor();
    assert.deepEqual(mail[1], {
      weekly: { participant: "2", week: "2099-01-03", token: "2".repeat(64) },
    });
    assert.deepEqual(errors, []);
    console.log("Weekly staff, host and guest browser flows passed");
  } finally {
    await browser.close();
  }
})();
