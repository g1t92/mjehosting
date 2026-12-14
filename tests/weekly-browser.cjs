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
    const errors = [],
      answers = new Map(),
      links = new Map(),
      actions = [];
    context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    const people = ["host", "guest", "pending"].map((role, i) => ({
      id: String(i + 1),
      first_name: i === 0 ? "Alex" : "Ruth",
      last_name: "Example",
      role: i === 0 ? "host" : "guest",
      status: i === 2 ? "pending" : "approved",
      email_consent: true,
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
    await page.fill("#week", "2099-01-03");
    await page.click("#refresh");
    await page.getByText(/Weekly dashboard · Jan 3/).waitFor();
    assert.equal(await page.locator("#weekly-person option").count(), 2);
    for (const id of ["1", "2"]) {
      await page.selectOption("#weekly-person", id);
      await page.click("#issue-link");
      await page.waitForSelector("#open-reply");
      if (process.env.SCREENSHOTS)
        await page.locator("#weekly-links").screenshot({ path: "links.png" });
      const [form] = await Promise.all([
        context.waitForEvent("page"),
        page.click("#open-reply"),
      ]);
      await form.waitForSelector("#reply");
      assert(!form.url().includes("#"));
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
      ["4", "0", "0", "0"],
    );
    assert.equal(actions.filter((a) => a === "save").length, 4);
    await page
      .getByRole("button", { name: "Save weekly response" })
      .first()
      .click();
    await page
      .locator("#directory [role=alert]")
      .filter({ hasText: /response changed/ })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log("Weekly staff, host and guest browser flows passed");
  } finally {
    await browser.close();
  }
})();
