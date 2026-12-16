// From the repo root, run node tests/dashboard-links.cjs with Playwright.
// The staff session, directory, and all requests are local fixtures.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {},
  );
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [],
      requests = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const participants = [
      "host",
      "host",
      "host",
      "guest",
      "guest",
      "guest",
      "host",
      "guest",
      "host",
    ].map((role, i) => ({
      id: String(i + 1),
      first_name: "Test",
      last_name: String(i + 1),
      role,
      status: i < 6 ? "approved" : i < 8 ? "pending" : "rejected",
      neighborhood: "Upper West Side",
      email: "test@example.invalid",
      phone: "2125550100",
      share_consent: true,
      email_consent: true,
    }));
    const responses = [
      [1, 1],
      [1, 0],
      [0, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ].map(([friday_seats, lunch_seats], i) => ({
      participant_id: String(i + 1),
      friday_seats,
      lunch_seats,
    }));
    const writes = [];
    const matches = [
      { host_id: "2", guest_id: "4", status: "suggested", meal: "friday" },
      { host_id: "1", guest_id: "5", status: "approved", meal: "lunch" },
    ];
    await page.addInitScript(() =>
      sessionStorage.setItem("mje-preview-token", "mock"),
    );
    await page.route("**/*", (r) => {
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
      requests.push(path);
      const key = path.split("/").pop();
      const blank = url.search.includes("2099-01-10");
      if (key === "mje_responses" && req.method() === "PATCH") {
        const data = req.postDataJSON();
        writes.push(data);
        assert.equal(req.headers().authorization, "Bearer mock");
        const record = responses.find(
          (row) =>
            "eq." + row.participant_id ===
            url.searchParams.get("participant_id"),
        );
        assert.equal(
          url.searchParams.get("shabbat"),
          "eq." +
            new Date(Date.parse(week) + 86400000).toISOString().slice(0, 10),
        );
        Object.assign(record, data);
        return r.fulfill({
          json: [record],
          headers: { "access-control-allow-origin": "*" },
        });
      }
      const json =
        {
          mje_staff: [{ user_id: "mock" }],
          mje_participants: participants,
          mje_matches: blank ? [] : matches,
          mje_responses: blank ? [] : responses,
          "mje-weekly": { deadline: "2098-12-31T02:00:00Z", active: [] },
        }[key] || [];
      return r.fulfill({
        json,
        headers: { "access-control-allow-origin": "*" },
      });
    });
    const focus = async (id) =>
      page.waitForFunction((id) => {
        const node = document.getElementById(id);
        return (
          node &&
          node === document.activeElement &&
          node.getBoundingClientRect().top >= 0 &&
          node.getBoundingClientRect().top < innerHeight
        );
      }, id);
    await page.goto("https://pilot.test/admin.html#guest-requests");
    await focus("guest-responses");
    assert.equal(await page.locator("#directory .task").count(), 6);
    assert.deepEqual(await page.locator(".stats strong").allTextContents(), [
      "3",
      "3",
      "2",
      "3",
      "1",
      "3",
      "1",
      "1",
      "1",
    ]);
    await page.waitForSelector("#weekly-person:enabled");
    let week = await page.inputValue("#week");
    assert.equal(new Date(week).getUTCDay(), 5);
    assert.deepEqual(
      await page.evaluate(() => [
        nextFriday(new Date("2027-01-02T03:30:00Z")),
        nextFriday(new Date("2027-01-02T05:30:00Z")),
        shiftDate("2027-01-02", -1),
        shiftDate("2021-12-31", 1),
      ]),
      ["2027-01-01", "2027-01-08", "2027-01-01", "2022-01-01"],
    );
    const before = requests.length;
    assert.equal(await page.locator("#directory input").count(), 0);
    await page
      .getByRole("button", { name: "Edit availability" })
      .first()
      .click();
    const input = page.locator("#host-responses input").first();
    await input.fill("5");
    for (const width of [375, 1200]) {
      await page.setViewportSize({ width, height: 850 });
      for (const [target, group, n] of [
        ["offered-seats", "host-responses", 2],
        ["available-seats", "host-responses", 1],
        ["guest-requests", "guest-responses", 2],
        ["remaining-requests", "guest-responses", 1],
        ["suggested-matches", "suggested-matches", 1],
        ["approved-matches", "approved-matches", 1],
      ]) {
        const link = page.locator('.stats a[href="#' + target + '"]');
        if (width === 1200) await link.press("Enter");
        else await link.click();
        await focus(group);
        const panel = page.locator("#" + group);
        assert.equal(
          await panel
            .locator(":scope > .task:visible,:scope > .panel:visible")
            .count(),
          n,
        );
        if (target === "available-seats")
          assert.match(await panel.innerText(), /Test 1/);
        if (target === "guest-requests")
          assert.doesNotMatch(await panel.innerText(), /Test 6/);
        if (process.env.SCREENSHOTS && target === "available-seats")
          await page.screenshot({ path: "nav" + width + ".png" });
        if (group.endsWith("-matches"))
          assert.equal(
            (await panel.innerText()).includes("Host contact"),
            target === "approved-matches",
          );
        await panel.getByRole("link", { name: /Back to/ }).click();
        await focus(
          target !== group || group.endsWith("-matches")
            ? "weekly-dashboard"
            : "participant-summary",
        );
      }
    }
    assert.equal(await input.inputValue(), "5");
    assert.equal(await page.inputValue("#week"), week);
    assert.equal(requests.length, before);
    const card = page.locator("#participant-1 .saved-response");
    const edit = card.getByRole("button", { name: "Edit availability" });
    const save = card.getByRole("button", { name: "Save changes" });
    await card.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await card.locator("input").count(), 0);
    assert.equal(
      await card.locator(".meal-summary strong").first().innerText(),
      "1 available",
    );
    for (const width of [320, 375, 1024]) {
      await page.setViewportSize({ width, height: 850 });
      if (process.env.SCREENSHOTS)
        await card.screenshot({ path: "summary-card-" + width + ".png" });
      assert(
        await card.evaluate(
          (c) =>
            c.scrollWidth <= c.clientWidth &&
            c.getBoundingClientRect().right <= innerWidth,
        ),
      );
    }
    await edit.click();
    assert.equal(await input.inputValue(), "1");
    assert(await save.isDisabled());
    const lunch = card.locator("input").last();
    await lunch.fill("0");
    assert(await save.isDisabled());
    await lunch.fill("1");
    await input.fill("");
    assert(await save.isDisabled());
    await input.fill("4");
    await input.press("Escape");
    assert.equal(writes.length, 0);
    const guest = page.locator("#participant-4 .saved-response");
    await guest.getByRole("button", { name: "Edit request" }).click();
    assert(await guest.locator("input").first().isDisabled());
    await guest.locator("input[type=checkbox]").nth(3).check();
    await guest.getByRole("button", { name: "Cancel" }).click();
    assert.equal(writes.length, 0);
    await edit.click();
    await input.fill("3");
    await save.evaluate((b) => {
      b.click();
      b.click();
    });
    await card.getByText("3 available").waitFor();
    assert.deepEqual(writes, [{ friday_seats: 3, lunch_seats: 1 }]);
    assert.equal(await card.locator("input").count(), 0);
    assert.deepEqual(
      await page.locator("#weekly-stats strong").allTextContents(),
      ["5", "3", "3", "1", "1", "1"],
    );
    await page.click('a[href="#host-all"]');
    await page.waitForSelector("#host-responses .host-declines:visible");
    await page.click('a[href="#guest-all"]');
    await page.waitForSelector("#guest-responses .guest-declines:visible");
    for (const friday of ["2024-01-05", "2099-01-02"]) {
      week = friday;
      await page.fill("#week", week);
      await page.click("#refresh");
      await page.getByText(new RegExp("Weekly dashboard .*"+week.slice(0,4))).waitFor();
      await page.click('a[href="#host-all"]');
      await edit.click();
      const seats = friday.startsWith("2024") ? "6" : "7";
      await input.fill(seats);
      await save.click();
      await card.getByText(seats+" available").waitFor();
      await page.click('a[href="#guest-all"]');
      const request = page.locator("#participant-6 .saved-response");
      await request.getByText("Edit request").click();
      await request.locator(".meal-fields input").first().setChecked(seats==="6");
      if(seats==="7") await request.locator(".meal-fields input").last().check();
      await request.getByText("Save changes").click();
      await request.getByText("Edit request").waitFor();
      assert.equal(writes.at(-1).friday_seats,seats==="6"?1:0);
    }
    await page.fill("#week", "2099-01-09");
    await page.click("#refresh");
    await page.getByText(/Weekly dashboard · Jan 9/).waitFor();
    await page.click('.stats a[href="#guest-requests"]');
    await focus("guest-responses");
    await page.getByText("No guest requests for this Shabbat.").waitFor();
    await page.click("#guest-waiting");
    await page.waitForSelector("#guest-responses .task:visible");
    assert.deepEqual(errors, []);
    console.log(
      "Dashboard links, filters, keyboard navigation, draft preservation and empty states passed",
    );
  } finally {
    await browser.close();
  }
})();
