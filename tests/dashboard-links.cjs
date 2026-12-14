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
      [1, 0],
      [0, 1],
      [0, 0],
    ].map(([friday_seats, lunch_seats], i) => ({
      participant_id: String(i + 1),
      friday_seats,
      lunch_seats,
    }));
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
    await page.goto("https://pilot.test/admin.html#guests");
    await focus("guests");
    assert.equal(await page.locator("#directory .task").count(), 9);
    assert.deepEqual(await page.locator(".stats strong").allTextContents(), [
      "3",
      "3",
      "2",
      "3",
      "1",
      "2",
      "1",
      "1",
    ]);
    await page.waitForSelector("#weekly-person:enabled");
    const week = await page.inputValue("#week");
    const before = requests.length;
    const input = page.locator("#hosts input").first();
    await input.fill("5");
    for (const width of [375, 1200]) {
      await page.setViewportSize({ width, height: 850 });
      for (const [target, group, n] of [
        ["hosts", "hosts", 3],
        ["guests", "guests", 3],
        ["pending", "pending", 2],
        ["offered-seats", "hosts", 2],
        ["available-seats", "hosts", 1],
        ["guest-requests", "guests", 2],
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
            (await panel.innerText()).includes("Host handoff"),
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
    await page.fill("#week", "2099-01-10");
    await page.click("#refresh");
    await page.getByText(/Weekly dashboard · Jan 10/).waitFor();
    await page.click('.stats a[href="#guest-requests"]');
    await focus("guests");
    await page.getByText("No guest requests for this Shabbat.").waitFor();
    await page.click('#guests a[href="#guests"]');
    await page.waitForSelector("#guests .task:visible");
    assert.deepEqual(errors, []);
    console.log(
      "Dashboard links, filters, keyboard navigation, draft preservation and empty states passed",
    );
  } finally {
    await browser.close();
  }
})();
