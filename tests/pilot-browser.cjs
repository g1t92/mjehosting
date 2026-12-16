// Run from the repo root with Playwright installed. All requests are intercepted.
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {},
  );
  try {
    for (const role of ["host", "guest"]) {
      const page = await browser.newPage({
        viewport: { width: 375, height: 800 },
      });
      page.setDefaultTimeout(3500);
      const errors = [],
        events = [],
        sent = [];
      let person;
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() =>
        sessionStorage.setItem("mje-preview-token", "fake"),
      );
      await page.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname.slice(1);
        if (url.hostname === "pilot.test") {
          if (/^[a-z.-]+\.(js|html|css)$/.test(path) && fs.existsSync(path))
            return route.fulfill({ path });
          return route.abort();
        }
        const reply = (json) =>
          route.fulfill({
            json,
            headers: { "access-control-allow-origin": "*" },
          });
        if (req.headers().authorization !== "Bearer fake") return route.abort();
        const record = (kind) =>
          events.push({
            id: kind,
            participant_id: "test",
            kind,
            created_at: new Date().toISOString(),
            status: "ready",
            attempts: 0,
          });
        if (path.endsWith("/mje_staff")) return reply([{ user_id: "fake" }]);
        if (path.endsWith("/mje_participants")) {
          if (req.method() === "POST") {
            person = { ...req.postDataJSON(), id: "test", status: "pending" };
            record("registration");
          }
          if (req.method() === "PATCH") {
            Object.assign(person,req.postDataJSON());
            if (person.status === "approved") record("approval");
          }
          return reply([person]);
        }
        if (path.endsWith("/mje_pilot_email_events")) return reply(events);
        if (path === "functions/v1/mje-test-email") {
          const payload = req.postDataJSON();
          sent.push(payload);
          const item = events.find((x) => x.id === payload.event_id);
          item.status = "accepted";
          item.attempts++;
          return reply({ accepted: true });
        }
        return reply([]);
      });
      await page.goto(
        "https://pilot.test/" + (role === "host" ? "index" : "guest") + ".html",
      );
      for (const [key, value] of Object.entries({
        first: "Sam",
        last: "Example",
        email: role + "@example.test",
        phone: "2125550100",
      }))
        await page.fill("#" + key, value);
      await page.selectOption("#area", { index: 1 });
      for(const select of await page.locator("#shabbat_observance,#kosher_kitchen").all())await select.selectOption("Discuss");
      await page.fill("#connection", "Fictional registration");
      if (role === "host") {
        await page.selectOption("#household select", "Yes");
        await page.fill("[name=spouse_first_name]", "Lee");
        await page.fill("[name=spouse_last_name]", "Example");
        await page.fill("[name=spouse_email]", "lee@example.test");
      }
      for (const box of await page.locator("input[type=checkbox]:visible").all())
        await box.check();
      await page.locator("button[type=submit]").click();
      const send = page.getByText("Send test acknowledgment", { exact: true });
      await send.waitFor();
      assert.equal(person.role, role);
      if(role==="host"){
        assert.equal(person.spouse_email_consent,true);
        assert.equal(await page.evaluate(p=>householdName(p),person),"Sam & Lee Example");
      }
      assert.equal(person.connection,'Fictional registration');
      if(role==='host')assert.equal(person.kosher_kitchen,'Discuss');
      assert.equal(sent.length, 0);
      await send.evaluate((b) => {
        b.click();
        b.click();
      });
      await page.getByText(/Accepted by the email provider/).waitFor();
      await page.goto("https://pilot.test/admin.html#" + role + "-directory");
      await page.click("#people-list summary");
      assert.equal(
        await page
          .getByRole("button", { name: "Approve", exact: true })
          .count(),
        0,
      );
      await page
        .getByRole("button", { name: "Edit user", exact: true })
        .click();
      if(role==="host"){
        await page.fill(".host-spouse [name=spouse_last_name]", "Jones");
        assert.equal(await page.isChecked("[name=spouse_email_consent]"),false);
        await page.click("text=Save spouse details");
        await page.getByText(/Confirm permission to share/).waitFor();
        assert.equal(person.spouse_last_name,"Example");
        await page.check("[name=spouse_share_consent]");
        await page.click("text=Save spouse details");
        await page.locator("#people-list summary").filter({hasText:/Lee Jones/}).waitFor();
        await page.click("text=Edit user");
        await page.selectOption(".host-spouse select","No");
        await page.click("text=Save spouse details");
        await page.getByText("Spouse removed.").waitFor();
        assert.equal(person.spouse_email,null);
        assert.equal(person.spouse_share_consent,false);
        await page.click("text=Edit user");
        await page.selectOption(".host-spouse select","Yes");
        await page.fill("[name=spouse_first_name]","Lee");
        await page.fill("[name=spouse_last_name]","Example");
        await page.check("[name=spouse_share_consent]");
        await page.click("text=Save spouse details");
        await page.getByText("Spouse details saved.").waitFor();
        assert.equal(person.spouse_first_name,"Lee");
        await page.click("text=Edit user");
      }
      if (role === "guest") {
        for (const spouse of ["Pat Test", "Pat Sample", ""]) {
          await page.fill(".user-actions [name=spouse_name]",spouse);
          await page.click("text=Save spouse details");
          await page.getByText(spouse ? "Spouse details saved." : "Spouse removed.").waitFor();
          assert.equal(person.spouse_name, spouse || null);
          await page.click("text=Edit user");
        }
      }
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      await page.getByText("Send test welcome", { exact: true }).waitFor();
      assert.equal(sent.length, 1);
      await page.getByText("Send test welcome", { exact: true }).click();
      await page.getByText(/Approval welcome.*Accepted by/).waitFor();
      await page.reload();
      await page.click("#people-list summary");
      await page.getByText(/Approval welcome.*Accepted by/).waitFor();
      assert.equal(
        await page
          .locator("#people-list")
          .getByText(/Accepted by/)
          .count(),
        2,
      );
      assert.deepEqual(sent, [
        { event_id: "registration" },
        { event_id: "approval" },
      ]);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(role + " browser workflow passed");
    }
  } finally {
    await browser.close();
  }
})();
