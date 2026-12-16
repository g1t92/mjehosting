const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    let reporting = true;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const dates = ["2026-12-05", "2026-12-12", "2026-12-19"];
    const data = {
      mje_staff: [{ user_id: "staff" }],
      mje_participants: ["host", "guest", "guest"].map((role, i) => ({
        role,
        id: i + 1,
        first_name: "Private",
        last_name: "Name" + i,
        neighborhood: i ? "West" : "East",
        status: "approved",
        created_at: "2026-12-04T14:00:00Z",
      })),
      mje_weeks: dates.map((shabbat) => ({ shabbat })),
      mje_responses: dates.flatMap((shabbat, i) =>
        [1, 2, 3].map((participant_id) => ({
          shabbat,
          participant_id,
          friday_seats:
            participant_id === 1 ? 3 : participant_id === 2 || i ? 1 : 0,
          lunch_seats: i === 1 && participant_id !== 3 ? 1 : 0,
        })),
      ),
      mje_matches: ["approved", "approved", "suggested", "cancelled"].map(
        (status, i) => ({
          status,
          meal: i === 1 ? "lunch" : "friday",
          shabbat: dates[Math.min(i, 2)],
          host_id: 1,
          guest_id: 2,
        }),
      ),
      mje_communications: [2, 2, 99].map((participant_id) => ({
        shabbat: dates[0],
        participant_id,
      })),
    };
    await page.route("**/*", (r) => {
      const req = r.request(),
        url = new URL(req.url()),
        file = url.pathname.split("/").pop();
      if (url.hostname === "pilot.test")
        return fs.existsSync(file) ? r.fulfill({ path: file }) : r.abort();
      if (reporting) assert.equal(req.method(), "GET");
      assert.equal(req.headers().authorization, "Bearer mock");
      return r.fulfill({
        json: data[file] || [],
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    });
    const url = "https://pilot.test/admin.html#analytics";
    await page.goto(url);
    assert.ok(await page.isHidden("#analytics"));
    await page.evaluate(() =>
      sessionStorage.setItem("mje-preview-token", "mock"),
    );
    await page.reload();
    const counts = await page.evaluate((data) => {
      const m = data.mje_matches[0];
      const r = analyticsView.compute(
        {
          people: data.mje_participants,
          weeks: data.mje_weeks,
          responses: [
            { participant_id: 1, shabbat: m.shabbat, friday_seats: 2 },
            { participant_id: 2, shabbat: m.shabbat, friday_seats: 2 },
          ],
          matches: [
            {
              ...m,
              party_size: 2,
              attendance: "attended",
              companion_attendance: "no_show",
              companion_id: 3,
            },
          ],
          invites: [],
        },
        "2000-01-01",
        "2099-01-01",
      );
      return [
        r.total.filled,
        r.total.approved,
        r.total.attended,
        r.total.noShows,
        r.total.utilization,
        r.total.fulfillment,
        r.participation[0].unique,
      ];
    }, data);
    assert.deepEqual(counts, [2, 1, 1, 1, 100, 100, 2]);
    const cards = page.locator(".report-grid strong");
    await cards.first().waitFor();
    const choose = (v) => page.selectOption("[name=period]", v);
    await choose("all");
    assert.deepEqual(await cards.allTextContents(), [
      "33.3%",
      "20%",
      "2",
      "50%",
    ]);
    assert.equal(await page.locator(".bar-row").count(), 3);
    await page.selectOption('select[aria-label="Trend metric"]', "5");
    assert.equal(await page.locator(".bar-row").nth(1).locator("i").count(), 2);
    const download = page.waitForEvent("download");
    await page.getByText("Download CSV").click();
    const csv = fs.readFileSync(await (await download).path(), "utf8");
    assert.match(csv, /Total,6,2,33.3%,10,2,20%,2,1,1,4,8,2,1,50%/);
    assert.ok(!csv.includes("Private"));
    await choose("custom");
    await page.fill("[name=start]", "2026-12-11");
    await page.fill("[name=end]", "2026-12-11");
    assert.deepEqual(await cards.allTextContents(), ["33.3%", "25%", "1", "—"]);
    await page.fill("[name=start]", "2027-12-11");
    await page.getByText(/Choose an end date/).waitFor();
    await page.fill("[name=end]", "2027-12-11");
    assert.equal(await cards.first().textContent(), "—");
    await choose("week");
    await page.fill("[name=anchor]", "2026-12-04");
    assert.equal(await cards.first().textContent(), "100%");
    for (const preset of ["month", "quarter", "year", "4", "12", "all"]) {
      await choose(preset);
      assert.equal(
        await cards.nth(2).textContent(),
        ["4", "12"].includes(preset) ? "1" : "2",
      );
    }
    for (const [role, values] of [
      ["guest", ["West", "6", "2", "4", "East", "0", "0", "0"]],
      ["host", ["West", "0", "0", "0", "East", "10", "2", "8"]],
    ]) {
      assert.deepEqual(
        await page
          .locator(".neighborhoods ." + role + " :is(h5,dd)")
          .allTextContents(),
        values,
      );
    }
    for (const width of [320, 375, 1200]) {
      await page.setViewportSize({ width, height: 850 });
      const panels = await page
        .locator(".neighborhoods section")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().top),
        );
      assert.equal(panels[0] === panels[1], width === 1200);
      if (process.env.SCREENSHOTS)
        await page
          .locator("#workspace")
          .screenshot({ path: "../layout" + width + ".png" });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      );
    }
    for (const role of ["host", "guest"]) {
      const panel = page.locator(".role-report." + role).first();
      assert.equal(
        await panel.locator("h3").innerText(),
        role === "guest" ? "Guests" : "Hosts",
      );
      assert.deepEqual(
        await panel.locator("dd").allTextContents(),
        role === "guest" ? ["6", "2", "4"] : ["10", "2", "8"],
      );
      assert.equal(
        await page
          .locator(".test-registration ." + role + "-action")
          .getAttribute("href"),
        role === "host" ? "index.html" : "guest.html",
      );
      await panel.locator("summary").click();
    }
    await page.emulateMedia({ media: "print" });
    assert.ok((await page.locator(".private-list:visible").count()) === 0);
    assert.ok(await page.isVisible(".report-table table"));
    assert.ok((await page.pdf({ preferCSSPageSize: true })).length > 5000);
    await page.emulateMedia({ media: "screen" });
    reporting = false;
    await page.click("#dashboard-nav");
    await page.locator("#dashboard-view").waitFor();
    assert.deepEqual(errors, []);
    console.log("Analytics tests passed");
  } finally {
    await browser.close();
  }
})();
