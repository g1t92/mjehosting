// Run with Playwright from the repo root. All requests are intercepted.
const { chromium } = require("playwright");
const assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {},
  );
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const requests = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let staff = true,
      fail = false;
    const records = [
      ["Ari", "Example", "host", "approved", "Upper West Side"],
      ["Miriam", "Fisher", "guest", "approved", "Upper East Side"],
      ["Sam", "Cohen", "guest", "pending", "Midtown"],
      ["Leah", "Jones", "guest", "rejected", "Downtown Manhattan"],
      ["Devorah", "Levy", "guest", "approved", "Upper West Side"],
    ].map(([first_name, last_name, role, status, neighborhood], i) => ({
      first_name,
      last_name,
      role,
      status,
      neighborhood,
      id: String(i),
      email: first_name.toLowerCase() + "@example.test",
      phone: "(212) 555-010" + i,
      connection: "Visiting <b>community</b>",
      created_at: "2026-12-10T16:00:00Z",
      email_consent: true,
      share_consent: true,
    }));
    await page.route("**/*", (r) => {
      const request = r.request(),
        url = new URL(request.url()),
        path = url.pathname.slice(1);
      if (url.hostname === "pilot.test") {
        if (
          /^[a-z.-]+\.(svg|webp|js|html|css)$/.test(path) &&
          fs.existsSync(path)
        )
          return r.fulfill({ path });
        return r.abort();
      }
      const key = path.split("/").pop();
      requests.push(key);
      assert.equal(request.headers().authorization, "Bearer mock");
      const headers = { "access-control-allow-origin": "*" };
      let json = [];
      if (key === "mje_staff" && staff) json = [{ user_id: "mock" }];
      if (key === "mje_participants") {
        if (fail) return r.fulfill({ json: {}, status: 500, headers });
        json = url.searchParams.has("role")
          ? records.filter(
              (p) => "eq." + p.role === url.searchParams.get("role"),
            )
          : records;
      }
      if (key === "mje_responses")
        json = [{ participant_id: "1", friday_seats: 1, lunch_seats: 1 }];
      if (key === "mje-weekly")
        json = { active: [], deadline: "2099-01-01T02:00:00Z" };
      return r.fulfill({ json, headers });
    });
    const url = "https://pilot.test/admin.html#guest-directory";
    await page.goto(url);
    assert(await page.locator("#workspace").isHidden());
    assert.equal(requests.length, 0);
    await page.addInitScript(() =>
      sessionStorage.setItem("mje-preview-token", "mock"),
    );
    staff = false;
    await page.reload();
    await page.waitForLoadState("networkidle");
    assert(await page.locator("#workspace").isHidden());
    assert.deepEqual(requests, ["mje_staff"]);
    staff = true;
    await page.reload();
    const rows = page.locator("#people-list details");
    await page.getByText("4 of 4 guests").waitFor();
    assert(await page.locator("#weekly-dashboard").isHidden());
    assert.equal(await rows.count(), 4);
    assert.deepEqual(
      await page.locator("#people-list summary strong").allTextContents(),
      ["Sam Cohen", "Miriam Fisher", "Leah Jones", "Devorah Levy"],
    );
    assert(
      requests.every((k) => ["mje_staff", "mje_participants"].includes(k)),
    );
    await rows.first().locator("summary").click();
    assert.equal(await page.locator("#people-list b").count(), 0);
    for (const width of [320, 375, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.SCREENSHOTS)
        await page
          .locator("#people-directory")
          .screenshot({ path: "directory-" + width + ".png" });
    }
    for (const query of ["COHEN", "2125550102", "sam@", "Midtown"]) {
      await page.fill("#people-search", query);
      assert.equal(await rows.count(), 1);
    }
    await page.selectOption("#people-status", "approved");
    await page.getByText("No guests match these filters.").waitFor();
    await page.click("#people-reset");
    await page.selectOption("#people-status", "rejected");
    assert.equal(await rows.count(), 1);
    await page.click("#people-reset");
    fail = true;
    await page.click("#people-refresh");
    await page.getByText(/Couldn’t load the guest directory/).waitFor();
    assert.equal(await rows.count(), 0);
    fail = false;
    await page.click("#people-refresh");
    await page.getByText("4 of 4 guests").waitFor();
    await rows.first().locator("summary").click();
    await rows.first().getByText("Test email history").waitFor();
    await rows.first().getByRole("button", { name: "Edit user" }).click();
    await rows
      .first()
      .getByRole("button", { name: "Approve", exact: true })
      .waitFor();
    await rows.first().getByRole("button", { name: "Done editing" }).click();
    assert.equal(
      await page.getByRole("button", { name: "Approve", exact: true }).count(),
      0,
    );
    await page.click("#host-nav");
    await page.getByText("1 of 1 host").waitFor();
    await page.locator("#people-list summary").click();
    assert.match(await page.locator("#people-list").innerText(), /Ari Example/);
    assert.equal(
      await page.getByRole("button", { name: "Delete permanently" }).count(),
      0,
    );
    await page.getByRole("button", { name: "Edit user" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).waitFor();
    await page.click("#dashboard-nav");
    await page.waitForSelector("#weekly-person:enabled");
    assert.equal(
      await page.locator("#directory .user-tools, #directory .history").count(),
      0,
    );
    for (const [route, count] of [
      ["hosts", 1],
      ["guests", 2],
      ["pending", 1],
    ]) {
      await page.click('#participant-stats a[href="#' + route + '"]');
      await page.waitForSelector("#people-list summary");
      assert.equal(await rows.count(), count);
      await page.click("#dashboard-nav");
    }
    await page.click('#weekly-stats a[href="#guest-requests"]');
    await page.waitForFunction(
      () =>
        document.querySelectorAll("#guest-responses .task:not([hidden])")
          .length === 1,
    );
    assert.match(
      await page.locator("#guest-responses .task:visible").innerText(),
      /Miriam Fisher/,
    );
    await page.click("#guest-nav");
    await page.getByText("4 of 4 guests").waitFor();
    assert.equal(await rows.count(), 4);
    assert(!requests.includes("mje-test-email"));
    assert.deepEqual(errors, []);
    console.log(
      "Staff access, all guest statuses, search and weekly separation passed",
    );
  } finally {
    await browser.close();
  }
})();
