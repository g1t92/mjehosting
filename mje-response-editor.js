// Staff see the saved response until they explicitly open an editor.
function renderWeeklyResponse(parent, personRecord, reply, date) {
  const { id, role } = personRecord;
  const host = role === "host";
  const selected = week;
  const meals = [
    ["friday", "Friday dinner"],
    ["lunch", "Shabbat lunch"],
  ];
  const original = meals.map(([meal]) => reply?.[field(meal)] ?? 0);
  const reserved = meals.map(([meal]) =>
    host
      ? used(id, meal)
      : Number(
          matches.some((match) => (match.guest_id === id || match.companion_id === id) && match.meal === meal),
        ),
  );
  const section = el("section", undefined, parent);
  section.className = "saved-response";
  const heading = el("div", undefined, section);
  heading.className = "row";
  el("h3", "Shabbat · " + date, heading);
  const edit = el(
    "button",
    host ? "Edit availability" : "Edit request",
    heading,
  );
  edit.type = "button";
  edit.className = "secondary";
  const summary = el("div", undefined, section);
  if (!reply || !original.some(Boolean)) {
    el(
      "p",
      reply ? "Unavailable this week" : "Awaiting weekly response",
      summary,
    ).className = "muted";
  } else {
    summary.className = "meal-summary";
    meals.forEach(([, label], i) => {
      const block = el("div", undefined, summary);
      el("small", label, block);
      if (host) {
        el("strong", original[i] - reserved[i] + " available", block);
        el(
          "small",
          original[i] + " offered · " + reserved[i] + " reserved",
          block,
        );
      } else {
        el(
          "strong",
          original[i]
            ? original[i] === 2
              ? "Two requested"
              : "Requested"
            : "Not requested",
          block,
        );
      }
    });
  }
  if (reply?.companion_name)
    el(
      "p",
      "Companion · " + reply.companion_name + " (" + reply.companion_kind + ")",
      section,
    );
  if (reply?.notes) el("p", "Notes · " + reply.notes, section);
  edit.onclick = () => {
    if (edit.hidden) return;
    edit.hidden = summary.hidden = true;
    const editor = el("div", undefined, section);
    editor.className = "meal-editor";
    el(
      "p",
      host
        ? "Enter total seats offered for each meal."
        : "Check each meal for one seat. Select Two seats to include a companion.",
      editor,
    );
    const fields = el("div", undefined, editor);
    fields.className = "meal-fields";
    const inputs = meals.map(([, label], i) => {
      const item = el("label", label, fields);
      const input = el("input", undefined, item);
      if (host) {
        input.type = "number";
        input.min = reserved[i];
        input.max = 30;
        input.required = true;
        input.value = original[i];
      } else {
        input.type = "checkbox";
        input.checked = original[i] > 0;
        input.disabled = reserved[i] > 0;
      }
      return input;
    });
    const extras = [];
    let companion, kind;
    if (!host) {
      for (const [i, [, label]] of meals.entries()) {
        const line = el("label", "Two seats · " + label, editor);
        const check = el("input", undefined, line);
        check.type = "checkbox";
        check.checked = original[i] === 2;
        check.disabled = !!reserved[i];
        check.onchange = () => {
          if (check.checked) inputs[i].checked = true;
          validate();
        };
        inputs[i].onchange = () => {
          if (!inputs[i].checked) check.checked = false;
          validate();
        };
        extras.push(check);
      }
      kind = el("select", undefined, el("label", "Companion", editor));
      for (const [v, t] of [
        ["spouse", "Spouse"],
        ["guest", "Approved guest"],
      ])
        el("option", t, kind).value = v;
      kind.value = reply?.companion_kind || "spouse";
      companion = el(
        "input",
        undefined,
        el("label", "Companion’s full name", editor),
      );
      companion.maxLength = 100;
      companion.value = reply?.companion_name || personRecord.spouse_name || "";
      companion.disabled = kind.disabled = reserved.some(
        (r, i) => r && original[i] === 2,
      );
    }
    if (reserved.some(Boolean))
      el(
        "p",
        "Cancel the affected match before reducing reserved seats or changing a matched guest party.",
        editor,
      ).className = "muted";
    const actions = el("div", undefined, editor);
    actions.className = "edit-actions";
    const save = el("button", "Save changes", actions);
    const cancel = el("button", "Cancel", actions);
    save.type = cancel.type = "button";
    cancel.className = "secondary";
    const error = el("div", undefined, editor);
    error.setAttribute("role", "alert");
    const values = () =>
      inputs.map((input, i) =>
        host
          ? input.valueAsNumber
          : input.checked
            ? extras[i].checked
              ? 2
              : 1
            : 0,
      );
    const validate = () => {
      const paired = !host && values().includes(2);
      if (!host)
        companion.parentElement.hidden = kind.parentElement.hidden = !paired;
      save.disabled =
        (paired && companion.value.trim().length < 2) ||
        inputs.some((input) => !input.validity.valid) ||
        (!!reply &&
          (!paired ||
            (companion.value.trim() === reply.companion_name &&
              kind.value === reply.companion_kind)) &&
          values().every((value, i) => value === original[i]));
    };
    editor.oninput = validate;
    validate();
    (inputs.find((i) => !i.disabled) || cancel).focus();
    cancel.onclick = () => {
      editor.remove();
      edit.hidden = summary.hidden = false;
      edit.focus();
    };
    editor.onkeydown = (e) => {
      if (e.key === "Escape" && !cancel.disabled) cancel.click();
    };
    save.onclick = async () => {
      if (save.disabled) return;
      error.textContent = "";
      if (selectedWeek() !== selected || week !== selected) {
        error.textContent = "Load the selected week before editing.";
        return;
      }
      const [friday, lunch] = values();
      if (
        !friday &&
        !lunch &&
        !confirm(
          "Mark " + name(personRecord) + " unavailable for " + date + "?",
        )
      )
        return;
      const payload = { friday_seats: friday, lunch_seats: lunch };
      if (!host && (values().includes(2) || reply?.companion_name)) {
        payload.companion_name = values().includes(2)
          ? companion.value.trim()
          : null;
        payload.companion_kind = values().includes(2) ? kind.value : null;
      }
      save.disabled = cancel.disabled = true;
      inputs.forEach((input) => (input.disabled = true));
      save.textContent = "Saving…";
      let saved;
      try {
        // Never replace a newer reply, including one submitted while the
        // dashboard still showed no response.
        saved = reply
          ? await db(
              "mje_responses",
              "?participant_id=eq." +
                q(id) +
                "&shabbat=eq." +
                q(selected) +
                "&updated_at=eq." +
                q(reply.updated_at) +
                "&friday_seats=eq." +
                original[0] +
                "&lunch_seats=eq." +
                original[1],
              "PATCH",
              payload,
              "return=representation",
            )
          : await db(
              "mje_responses",
              "?on_conflict=participant_id,shabbat",
              "POST",
              { participant_id: id, shabbat: selected, ...payload },
              "resolution=ignore-duplicates,return=representation",
            );
        if (saved?.length !== 1) {
          error.textContent =
            "The response changed. Load the week again before editing.";
          return;
        }
        if (selectedWeek() === selected && week === selected) {
          await load();
          status(
            "Weekly response saved for " + name(personRecord) + " · " + date,
          );
          const updated = $("participant-" + id);
          if (updated && !updated.hidden)
            updated.querySelector(".saved-response button")?.focus();
          else $("weekly-dashboard").focus();
        } else {
          error.textContent =
            "Response saved for " +
            date +
            ". Load the selected week to continue.";
        }
      } catch {
        error.textContent = saved?.length
          ? "Response saved. Reload the week to refresh the dashboard."
          : "Couldn’t confirm the update. Reload the week to check the saved response.";
      } finally {
        save.textContent = "Save changes";
        cancel.disabled = false;
      }
    };
  };
}
