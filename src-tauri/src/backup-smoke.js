setTimeout(async () => {
  const $ = (s) => document.querySelector(s);
  const ipc = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const load = () => ipc("load");
  const check = (v, message) => { if (!v) throw Error(message); };
  async function waitFor(test, label) {
    for (let i = 0; i < 80; i++) {
      if (await test()) return;
      if ($(".library-backup [role=alert]")) throw Error($(".library-backup [role=alert]").textContent);
      await new Promise((resolve) => setTimeout(resolve, 125));
    }
    throw Error(`wait failed: ${label}`);
  }
  const click = (s) => { const el = $(s); check(el && !el.disabled, s); el.click(); };
  const note = () => $("tr[data-i='0'] input[data-j='2']");
  const setNote = (value) => {
    note().value = value;
    note().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const trigger = ".backup-trigger";
  let step = "start";
  try {
    check($(trigger)?.previousElementSibling?.dataset.act === "lang" && $(trigger).closest(".bar"), "backup is not next to language in the toolbar");
    check($(trigger).querySelector('svg[aria-hidden="true"]') && !$(trigger).textContent.trim(), "backup trigger is not icon-only");
    check(!$("footer " + trigger), "old backup trigger remains in footer");
    if (__RESTORED__) {
      check(note()?.value === "Saved in snapshot", "restored note was not rendered");
      check((await load()).books[0].rows[0][2] === "Saved in snapshot", "snapshot was not persisted");
      check($(".backup-notice")?.textContent.includes("before-restore-"), "missing recovery path notice");
      await window.flushAndClose();
      return;
    }
    if (__ENGLISH__) {
      click("[data-act=lang]");
      document.querySelectorAll(".pop button")[1].click();
      await waitFor(() => $(trigger).getAttribute("aria-label") === "Library backups" && $(trigger).title === "Library backups", "English label and tooltip");
    } else {
      check($(trigger).getAttribute("aria-label") === "Резервные копии" && $(trigger).title === "Резервные копии", "Russian label and tooltip");
    }
    setNote("Saved in snapshot");
    step = "save";
    click(trigger);
    check(document.activeElement.id === "backup-title", "backup dialog did not focus its heading");
    click("#backup-create");
    await waitFor(() => $(".backup-notice") && !$(".library-backup").open, "backup written");
    setNote("Saved before restore");
    step = "cancel chooser";
    click(trigger);
    await waitFor(() => $(".library-backup").open && $("#backup-select")?.disabled === false, "backup dialog reopened");
    click("#backup-select");
    await waitFor(() => $("#backup-select")?.disabled === true, "native chooser opened");
    await waitFor(() => $("#backup-select")?.disabled === false, "native chooser cancellation");
    check(!$("#backup-apply"), "cancelled chooser prepared a restore");
    step = "discard preview";
    click("#backup-select");
    await waitFor(() => $("#backup-apply") && document.activeElement.tagName === "BUTTON", "restore preview");
    check(document.activeElement.textContent.trim() === (__ENGLISH__ ? "Back" : "Назад"), "restore focuses a destructive action");
    const before = await load();
    check(before.books[0].rows[0][2] === "Saved before restore", "preview wrote into the library");
    document.activeElement.click();
    await waitFor(() => !$("#backup-apply") && $("#backup-select")?.disabled === false, "Back discards preview");
    check(JSON.stringify(await load()) === JSON.stringify(before), "discard modified the library");
    step = "apply preview";
    click("#backup-select");
    await waitFor(() => $("#backup-apply"), "second restore preview");
    click("#backup-apply");
  } catch (e) {
    const library = await load();
    library.books[0].rows[0][2] = `BACKUP_FAIL (${step}): ${e.message}`;
    await ipc("save", { library });
    await ipc("finish");
  }
}, 220);
