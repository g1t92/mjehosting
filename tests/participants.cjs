const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 850 },
    });
    page.setDefaultTimeout(8000);
    const people = ["host", "host", "guest", "guest"].map((role, i) => ({
      id: "p" + i,
      role,
      status: "approved",
      first_name: ["Alex", "Leah", "Ari", "Jo"][i],
      last_name: "Sample",
      phone: "5551212345",
      email: i + "@example.test",
      neighborhood: "Upper East Side",
      email_consent: true,
      share_consent: role === "guest",
    }));
    const replies = [1, 2, 2, 0].map((n, i) => ({
      participant_id: people[i].id,
      friday_seats: n,
      lunch_seats: 0,
      ...(i === 2
        ? { companion_name: "Jo Sample", companion_kind: "guest" }
        : {}),
    }));
    const errors = [],
      inserts = [],
      bookings = [];
    let weeklySave;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() =>
      sessionStorage.setItem("mje-preview-token", "mock"),
    );
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        file = url.pathname.split("/").pop();
      if (url.hostname === "pilot.test")
        return fs.existsSync(file)
          ? route.fulfill({ path: file })
          : route.abort();
      const reply = (json) =>
        route.fulfill({
          json,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      if (file === "mje-weekly") {
        const input = req.postDataJSON();
        if (input.action === "list")
          return reply({ active: [], deadline: "2099-01-01T21:00:00Z" });
        if (input.action === "save") weeklySave = input;
        return reply({
          firstName: "Ari",
          week: "2099-01-03",
          role: "guest",
          deadline: "2099-01-01T21:00:00Z",
          version: "new",
          friday: null,
          lunch: null,
          ...weeklySave,
        });
      }
      if (file === "mje_participants" && req.method() === "POST") {
        inserts.push(req.postDataJSON());
        return reply([]);
      }
      if (file === "mje_matches" && req.method() === "POST") {
        bookings.push({ ...req.postDataJSON(), party_size: 2 });
        return reply([]);
      }
      if (file === "mje_matches" && url.searchParams.has("or"))
        return reply([
          {
            id: "m",
            status: "approved",
            guest_id: "p2",
            host_id: "p1",
            meal: "friday",
            party_size: 2,
            shabbat: "2024-01-06",
          },
        ]);
      if (req.method() === "PATCH") return reply([req.postDataJSON()]);
      return reply(
        {
          mje_staff: [{ user_id: "staff" }],
          mje_matches: bookings,
          mje_participants: people,
          mje_responses: replies,
        }[file] || [],
      );
    });
    await page.goto("https://pilot.test/admin.html");
    const click = (label) =>
      page.getByRole("button", { name: label, exact: true }).first().click();
    await click("Add guest");
    for (const [key, val] of Object.entries({
      first_name: "Ava",
      last_name: "Test",
      email: "a@example.test",
      phone: "5551234567",
    }))
      await page.fill("#intake [name=" + key + "]", val);
    await page.selectOption("#intake select", "Upper East Side");
    await page.check("#intake [name=status]");
    await click("Save participant");
    assert.equal(inserts.length, 0);
    await page.check("#intake [name=share_consent]");
    await click("Save participant");
    await page.waitForSelector("#intake", { state: "detached" });
    assert.equal(inserts[0].status, "approved");
    assert.equal(inserts[0].sms_consent, false);
    await click("Import CSV");
    await page.setInputFiles("input[type=file]", {
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        'role,first_name,last_name,email,phone,neighborhood,status,connection\nhost,Amy,Sample,amy@example.test,5551112345,UWS,approved,"Member, volunteer"',
      ),
    });
    await click("Review CSV");
    assert.equal(inserts.length, 1);
    await click("Import 1 participants");
    await page.waitForSelector("#intake", { state: "detached" });
    assert.equal(inserts[1][0].connection, "Member, volunteer");
    await page.check("[name=pair-guest]");
    assert(await page.isDisabled("[name=pair-host][value=p0]"));
    await page.check("[name=pair-host][value=p1]");
    assert(await page.getByText("Save for approval").isDisabled());
    await page.selectOption(".companion-picker select", "p3");
    await page.locator(".repeat-warning").waitFor();
    await click("Save for approval");
    await page.getByText(/saved for approval/).waitFor();
    assert.equal(bookings[0].companion_id, "p3");
    assert.equal(
      await page.locator('[href="#available-seats"] strong').textContent(),
      "1",
    );
    await page.click("#guest-nav");
    await page.locator("#people-list summary").first().click();
    await page.locator(".profile-tools textarea").first().fill("Staff only");
    await click("Save staff notes");
    await page.getByText("Notes saved.").waitFor();
    await click("View match history");
    await page.getByText("Save attendance").first().waitFor();
    await page
      .locator(".profile-tools select")
      .first()
      .selectOption("attended");
    await click("Save attendance");
    await page.getByText("Attendance saved.").waitFor();
    await page.goto("https://pilot.test/weekly.html#" + "a".repeat(64));
    await page.check("#fri");
    await page.check("#twoFri");
    await page.click("#submit");
    assert.equal(weeklySave, undefined);
    await page.fill("#companionName", "Lee Test");
    await page.click("#submit");
    await page.locator("#edit").waitFor();
    assert.equal(weeklySave.friday, 2);
    assert.equal(weeklySave.companionKind, "spouse");
    assert.deepEqual(errors, []);
    console.log(
      "Staff intake, CSV, party matching, history, attendance and guest forms passed",
    );
  } finally {
    await browser.close();
  }
})();
