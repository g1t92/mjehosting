(() => {
  const byId = (id) => document.getElementById(id);
  const secret = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  const form = byId("reply"),
    edit = byId("edit"),
    decline = byId("decline"),
    meals = [byId("fri"), byId("sat")];
  let data,
    host,
    busy = false;
  function notice(text, error = false) {
    byId("notice").textContent = text;
    byId("notice").classList.toggle("error", error);
  }
  function show(result, saved) {
    data = result;
    host = result.role === "host";
    const date = (offset) =>
      new Date(
        Date.parse(result.week + "T12:00:00Z") + offset * 86400000,
      ).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      });
    byId("kicker").textContent =
      (host ? "Host" : "Guest") + " · Shabbat starting Friday, " + date(-1);
    byId("title").textContent = saved
      ? "Response saved"
      : host
        ? "Can you host this Shabbat?"
        : "Join a Shabbat meal?";
    const declined = result.friday === 0 && result.lunch === 0;
    byId("intro").textContent = saved
      ? declined
        ? "Thanks for letting us know. We’ll skip this week."
        : host
          ? "Thank you for opening your home. MJE will follow up about matches."
          : "MJE will review your request. A seat is only confirmed once you coordinate with your host."
      : "Hi " +
        result.firstName +
        "! " +
        (host
          ? "Count only the extra seats available for guests."
          : "You can request one seat at either or both meals. Requests are subject to availability.");
    byId("deadline").hidden = false;
    byId("deadline").textContent =
      "Respond or make changes by " +
      new Date(result.deadline).toLocaleString("en-US", {
        timeZone: "America/New_York",
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) +
      " Eastern.";
    byId("prompt").textContent = host
      ? "Extra seats per meal"
      : "Which meals would you like to join?";
    byId("friDate").textContent = date(-1);
    byId("satDate").textContent = date(0);
    meals.forEach((field, i) => {
      const count = (i ? result.lunch : result.friday) ?? 0;
      field.type = host ? "number" : "checkbox";
      if (host) {
        field.min = 0;
        field.max = 30;
        field.step = 1;
        field.value = count;
        field.required = true;
      } else field.checked = !!count;
    });
    decline.checked = declined;
    byId("notesLabel").hidden = host;
    byId("notes").value = result.notes || "";
    byId("submit").textContent =
      result.version === "new" ? "Save response" : "Update response";
    form.hidden = saved;
    edit.hidden = !saved;
    edit.textContent = "Change response";
    const describe = (n) =>
      host
        ? n + " extra seat" + (n === 1 ? "" : "s")
        : n
          ? "Requested"
          : "Skipped";
    notice(
      saved && !declined
        ? "Friday dinner · " +
            describe(result.friday) +
            " — Shabbat lunch · " +
            describe(result.lunch)
        : "",
    );
  }
  for (const field of meals)
    field.oninput = () => {
      decline.checked = false;
    };
  decline.onchange = () => {
    if (decline.checked)
      for (const field of meals) {
        if (host) field.value = 0;
        else field.checked = false;
      }
  };
  async function submit(answer) {
    if (busy) return;
    busy = true;
    for (const field of form.elements) field.disabled = true;
    edit.disabled = true;
    if (answer) notice("Saving…");
    try {
      const result = await request(
        "/functions/v1/mje-weekly",
        "POST",
        { action: answer ? "save" : "read", token: secret, ...answer },
        false,
        null,
      );
      if (result.error === "unavailable") {
        form.hidden = edit.hidden = byId("deadline").hidden = true;
        byId("title").textContent = "Link unavailable";
        byId("intro").textContent = "";
        notice(
          "This link has expired or been replaced. Please contact MJE if you need help.",
          true,
        );
      } else if (result.error === "changed") {
        show(await reloadCurrent(), false);
        notice(
          "Your response changed elsewhere. Review the latest choices before saving.",
          true,
        );
      } else if (result.error) {
        notice(
          result.error === "matched"
            ? "A match is already in progress. Please contact MJE to change these plans."
            : "Please check your choices and try again.",
          true,
        );
      } else show(result, !!answer);
    } catch {
      notice(
        "We couldn’t confirm your response. Check your connection and try again.",
        true,
      );
      if (!data) {
        edit.hidden = false;
        edit.textContent = "Try again";
      }
    } finally {
      busy = false;
      for (const field of form.elements) field.disabled = false;
      edit.disabled = false;
    }
  }
  async function reloadCurrent() {
    const current = await request(
      "/functions/v1/mje-weekly",
      "POST",
      { action: "read", token: secret },
      false,
      null,
    );
    if (current.error) throw Error();
    return current;
  }
  edit.onclick = () => (data ? show(data, false) : submit());
  form.onsubmit = (e) => {
    e.preventDefault();
    const [friday, lunch] = meals.map((f) =>
      host ? Number(f.value) : Number(f.checked),
    );
    if (!friday && !lunch && !decline.checked)
      return notice("Select a meal or choose “Not available this week”.", true);
    submit({
      friday,
      lunch,
      notes: host || decline.checked ? "" : byId("notes").value.trim(),
      version: data.version,
    });
  };
  if (/^[0-9a-f]{64}$/.test(secret)) submit();
  else
    notice("Open your original weekly invitation to access this form.", true);
})();
