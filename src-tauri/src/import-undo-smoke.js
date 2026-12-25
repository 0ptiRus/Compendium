// Runs in the native test-only WebView. File selection is served by smoke.rs.
(async () => {
  const mode = __MODE__;
  const $ = (s) => document.querySelector(s);
  const ipc = (action, data) => window.__TAURI_INTERNALS__.invoke(action, data);
  const load = () => ipc("load");
  const check = (v, message) => { if (!v) throw Error(message); };
  const click = (s) => { const el = $(s); check(el && !el.disabled, s); el.click(); };
  const until = async (fn, message) => {
    for (let i = 0; i < 80; i++) {
      const value = await fn();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 125));
    }
    throw Error(message);
  };
  const undo = '[data-act="undo-import"]';
  const offered = (expected) => {
    const button = $(undo);
    return button && button.hidden === !expected && button.disabled === !expected
      && (getComputedStyle(button).display !== "none") === expected;
  };
  const preview = async () => {
    click(undo);
    await until(() => $("#modal[open] .import-undo-summary"), "undo preview not shown");
  };
  try {
    const before = await load();
    check(offered(mode === "resume"), "undo button must be visible and enabled only when available at startup");
    if (mode === "resume") {
      check(before.lang === "en", "English did not persist");
      await preview();
      check($("#title").textContent === "Undo last import", "English undo not shown");
      check($(".import-undo-summary").textContent.includes(before.books.at(-1).name), "created book absent from preview");
      click("#modal .primary");
      const after = await until(async () => { const lib = await load(); return lib.books.length === before.books.length - 1 && lib; }, "restart undo not committed");
      check(JSON.stringify(after.books) === JSON.stringify(before.books.slice(0, -1)), "restart undo touched an unrelated book");
      await until(() => offered(false), "undo still visible after restart undo");
    } else {
      click('[data-act="import"]');
      await until(() => $(".importer"), "mapping not shown");
      if (mode === "create") {
        $("#modal input[name=name]").value = before.books[0].name;
        click("#modal .primary");
        await until(async () => (await load()).books.length === before.books.length + 1, "XLSX create not committed");
        await until(() => offered(true), "undo not visible and enabled after create");
        click('[data-act="lang"]');
        click(".pop button:nth-child(2)");
        await until(async () => (await load()).lang === "en", "English not saved");
      } else {
        click("#merge-existing");
        click("#modal .primary");
        click('.merge-conflict input[type="checkbox"]');
        click("#modal .primary");
        const merged = await until(async () => { const lib = await load(); return lib.books[0].rows.length === before.books[0].rows.length + 1 && lib; }, "CSV merge not committed");
        check(merged.books[0].rows[0][1] === "Испытание", "expected selected conflict to change");
        await until(() => offered(true), "undo not visible and enabled after merge");
        if (mode === "block") {
          const field = $('tr[data-i="0"] input[data-j="2"]');
          field.value = "manual note";
          field.dispatchEvent(new Event("input", {bubbles:true}));
          check(offered(false), "undo visible or enabled while edit was pending");
          await until(async () => (await load()).books[0].rows[0][2] === "manual note", "manual edit not committed");
          await until(() => $("footer [role=status]").textContent.trim() === "Сохранено локально", "editor did not settle after the edit");
          check(offered(false), "blocked undo became visible or enabled after saving");
          $(undo).click();
          check(!$("#modal").open, "blocked undo could be confirmed");
        } else {
          await preview();
          check($("#title").textContent === "Отменить последний импорт", "Russian undo not shown");
          check($("#modal .end [data-act=cancel]") === document.activeElement, "cancel should receive initial focus: " + document.activeElement?.outerHTML.slice(0, 180));
          click('#modal [data-act="cancel"]');
          check(JSON.stringify(await load()) === JSON.stringify(merged), "preview/cancel wrote to SQLite");
          await preview();
          click("#modal .primary");
          await until(async () => JSON.stringify((await load()).books) === JSON.stringify(before.books), "rows not restored exactly");
          await until(() => offered(false), "undo still visible or enabled after completion");
        }
      }
    }
    await window.flushAndClose();
  } catch (error) {
    const library = await load();
    library.books[2].rows[0][2] = `UNDO_FAIL: ${error.message}`;
    await ipc("save", { library });
    await ipc("finish");
  }
})();