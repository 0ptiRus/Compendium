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
  const preview = async () => {
    click(undo);
    await until(() => $("#modal[open] .import-undo-summary"), "undo preview not shown");
  };
  try {
    const before = await load();
    check($(undo) && !$(undo).hidden && $(undo).disabled === (mode !== "resume"), "undo button must be visible with correct startup availability");
    if (mode === "resume") {
      check(before.lang === "en", "English did not persist");
      await preview();
      check($("#title").textContent === "Undo last import", "English undo not shown");
      check($(".import-undo-summary").textContent.includes(before.books.at(-1).name), "created book absent from preview");
      click("#modal .primary");
      const after = await until(async () => { const lib = await load(); return lib.books.length === before.books.length - 1 && lib; }, "restart undo not committed");
      check(JSON.stringify(after.books) === JSON.stringify(before.books.slice(0, -1)), "restart undo touched an unrelated book");
    } else {
      click('[data-act="import"]');
      await until(() => $(".importer"), "mapping not shown");
      if (mode === "create") {
        $("#modal input[name=name]").value = before.books[0].name;
        click("#modal .primary");
        await until(async () => (await load()).books.length === before.books.length + 1, "XLSX create not committed");
        await until(() => $(undo) && !$(undo).disabled, "undo not available after create");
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
        await until(() => $(undo) && !$(undo).disabled, "undo not available after merge");
        if (mode === "block") {
          const field = $('tr[data-i="0"] input[data-j="2"]');
          field.value = "manual note";
          field.dispatchEvent(new Event("input", {bubbles:true}));
          check($(undo).disabled, "undo enabled while edit was pending");
          await until(async () => (await load()).books[0].rows[0][2] === "manual note", "manual edit not committed");
          await until(() => $(undo).disabled && $(undo).title.includes("изменён"), "missing disabled blocked state");
          $(undo).click();
          check(!$(undo).hidden && !$("#modal").open, "blocked undo hidden or could be confirmed");
        } else {
          await preview();
          check($("#title").textContent === "Отменить последний импорт", "Russian undo not shown");
          check($("#modal .end [data-act=cancel]") === document.activeElement, "cancel should receive initial focus: " + document.activeElement?.outerHTML.slice(0, 180));
          click('#modal [data-act="cancel"]');
          check(JSON.stringify(await load()) === JSON.stringify(merged), "preview/cancel wrote to SQLite");
          await preview();
          click("#modal .primary");
          await until(async () => JSON.stringify((await load()).books) === JSON.stringify(before.books), "rows not restored exactly");
          await until(() => $(undo)?.disabled && !$(undo).hidden, "completed undo must stay visible and disabled");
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