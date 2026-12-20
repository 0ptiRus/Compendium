// Executed inside the Linux test-only WebView by smoke.rs.
(async () => {
  const $ = (s) => document.querySelector(s);
  const ipc = (action, data) => window.__TAURI_INTERNALS__.invoke(action, data);
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const check = (v, message) => {
    if (!v) throw Error(message);
  };
  async function until(fn, message) {
    for (let i = 0; i < 60; i++) {
      const value = await fn();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw Error(message);
  }
  async function preview() {
    $('[data-act="import"]').click();
    await until(() => $(".importer"), "file mapping not shown");
    check($("#hasHeading").checked, "headers not recognized");
    const mode = $("#merge-existing");
    check(mode, "existing-glossary option not shown");
    mode.click();
    $("#modal .primary").click();
    check($(".merge-review"), "did not advance to review");
  }
  try {
    if (__PAIR_MISMATCH__) {
      $('[data-act="lang"]').click();
      $(".pop button:nth-child(2)").click();
      $('[data-act="theme"]').click();
      $(".pop button:nth-child(3)").click();
      check(
        document.body.classList.contains("dark"),
        "dark theme not selected",
      );
      await until(async () => {
        const lib = await ipc("load");
        return lib.lang === "en" && lib.theme === 2;
      }, "language and theme weren't persisted");
    }
    const before = await ipc("load");
    await preview();
    check(
      document.activeElement.id === "merge-intro",
      "review focus did not move to the dialog",
    );
    check(
      $("#modal h2").textContent ===
        (__PAIR_MISMATCH__ ? "Review glossary update" : "Проверка обновления"),
      "Incorrect review locale",
    );
    if (__CAPTURE__) await new Promise((resolve) => setTimeout(resolve, 3500));
    const changes = () => [
      ...document.querySelectorAll(".merge-conflict input[type=checkbox]"),
    ];
    const accept = () => $("#modal .primary");
    const checkLanguage = $("#merge-confirm-pair");
    check(
      Boolean(checkLanguage) === __PAIR_MISMATCH__,
      "incorrect language warning",
    );
    if (checkLanguage) {
      check(
        accept().disabled,
        "different language labels allowed without confirmation",
      );
      checkLanguage.click();
    }
    check(
      changes().length === 2 && changes().every((el) => !el.checked),
      "conflicts are not opt-in",
    );
    changes()[0].click();
    check(equal(await ipc("load"), before), "preview wrote to SQLite");
    $('#modal .end [data-act="cancel"]').click();
    check(
      !$("#modal").open && equal(await ipc("load"), before),
      "cancel changed the library",
    );
    await preview();
    $("#merge-confirm-pair")?.click();
    check(
      changes().every((el) => !el.checked),
      "cancelled choices leaked into a different review",
    );
    $('[data-merge-kind="duplicates"]').click();
    check(
      $(".merge-list").textContent.includes("Armour class"),
      "duplicate absent from review",
    );
    $('[data-merge-kind="added"]').click();
    check(
      $(".merge-list").textContent.includes("<kbd>Save point</kbd>") &&
        !$(".merge-list kbd"),
      "imported description rendered as markup",
    );
    $('[data-merge-kind="conflicts"]').click();
    check(
      $(".merge-list").textContent.includes("Case"),
      "ambiguous group not shown",
    );
    changes()[0].click();
    check(
      !accept().disabled && equal(await ipc("load"), before),
      "invalid pending change or unexpected save",
    );
    accept().click();
    const after = await until(async () => {
      const lib = await ipc("load");
      return lib.revision > before.revision && lib;
    }, "merge wasn't persisted to SQLite");
    const expected = structuredClone(before.books);
    expected[0].rows[0][1] = "Испытание";
    expected[0].rows[0][3] = 2;
    expected[0].rows.push(["<kbd>Save point</kbd>", "Точка сохранения", "", 2]);
    check(
      equal(after.books, expected) && after.id === before.id,
      "merge touched other rows, metadata or glossaries",
    );
    await preview();
    $("#merge-confirm-pair")?.click();
    check(
      changes().length === 1 && accept().disabled,
      "re-import would reapply a row or allow a no-op",
    );
    changes()[0].click();
    check(
      !accept().disabled,
      "explicit conflict selection does not enable apply",
    );
    changes()[0].click();
    check(
      accept().disabled && equal(await ipc("load"), after),
      "discarding the last choice did not restore no-op state",
    );
    $('#modal .end [data-act="cancel"]').click();
    await window.flushAndClose();
  } catch (error) {
    const library = await ipc("load");
    library.books[2].rows[0][2] = `MERGE_FAIL: ${error.message}`;
    await ipc("save", { library });
    await ipc("finish");
  }
})();
