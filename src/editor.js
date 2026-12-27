import { invoke } from "@tauri-apps/api/core";
import { version } from "../package.json";
import { preview } from "./import.js";
import { assistant } from "./ai.js";
import { termKey } from "./extract.js";
import { resizeColumns } from "./columns.js";
import { createLibrarySearch } from "./library-search.js";

const shortcuts = { new: "Shift+N", add: "N", import: "I", export: "E", search: "F", "library-search": "K" };

export function start(initial, changed, onStats, importOperation, showBackup) {
  let exporting = false;
  const $ = (s) => document.querySelector(s),
    app = $("#app"),
    modal = $("#modal"),
    scheme = matchMedia("(prefers-color-scheme:dark)"),
    narrow = matchMedia("(max-width:900px)");
  const paths = {
    more: "M5 12h.2M12 12h.2M19 12h.2M5 11.5v1M12 11.5v1M19 11.5v1",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
    book: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15M5 2l7 2 7-2",
    vol: "M19 3H7a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h12V3M4 19q0 2 3 2h12M17 16v5M8 7h7",
    panel: "M3 4h18v16H3zM9 4v16",
    plus: "M12 5v14M5 12h14",
    down: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
    search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5",
    spark: "M10 4Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-9M19 2v6m-3-3h6",
    ok: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6",
    blank: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    close: "M6 6l12 12M6 18 18 6",
    moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12",
    sun: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
    screen: "M2 4h20v13H2zM12 17v4M8 21h8",
    edit: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",
    list: "M4 5h16M4 12h16M4 19h16",
    tick: "M5 12l5 5L20 6",
    undo: "M9 10 4 5m0 0h8M4 5v8m0-8h8a7 7 0 0 1 0 14H8",
    backup: "M4 8h16v12H4zM3 4h18v4H3zM10 12h4",
  };
  const icon = (k) =>
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`,
    esc = (x) =>
      String(x)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
  let db = initial?.library ?? { revision: 0, lang: "ru", theme: 0, id: 0, books: [] };
  let undo = initial?.undo ?? { state: "none" };
  let savePending = false, backupReady = false;
  const keys = new WeakMap();
  function rememberKeys(state) {
    state.library.books.forEach((b, i) => keys.set(b, state.keys[i]));
  }
  if (initial) rememberKeys(initial);
  function bookKey(b) {
    if (!keys.has(b)) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      keys.set(b, Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join(""));
    }
    return keys.get(b);
  }
  let collapsed = narrow.matches,
    q = "",
    filter = -1,
    book,
    timer,
    stored = false;
  const t = (ru, en) => (db.lang === "ru" ? ru : en),
    labels = () => [
      t("Без перевода", "Untranslated"),
      t("Проверено", "Reviewed"),
      t("На проверке", "For review"),
    ],
    cols = () => [
      t("Термин", "Term"),
      t("Перевод", "Translation"),
      t("Примечание", "Note"),
    ];
  function notice(text) {
    clearTimeout(timer);
    $("#toast").textContent = text;
    timer = setTimeout(() => ($("#toast").textContent = ""), 3500);
  }
  // Only a freshly appended row can be discarded. Existing entries are never pruned.
  let draft = null;
  const blank = (row) => row && row.slice(0, 3).every((value) => !value.trim());
  function leaveDraft(target) {
    if (!draft) return;
    const index = book.rows.indexOf(draft);
    const tr = $(`tbody tr[data-i="${index}"]`);
    if (target && tr?.contains(target)) return;
    const remove = index >= 0 && blank(draft);
    draft = null;
    if (!remove) return;
    book.rows.splice(index, 1);
    tr?.remove();
    const badge = $("nav .active small");
    if (badge) badge.textContent = book.rows.length;
    if (!book.rows.length) rows();
    else count();
    save();
  }
  for (const event of ["pointerdown", "focusin", "click"])
    document.addEventListener(event, (e) => leaveDraft(e.target), true);
  function serialize() {
    const library = blank(draft)
      ? {
          ...db,
          books: db.books.map((b) =>
            b === book
              ? { ...b, rows: b.rows.filter((row) => row !== draft) }
              : b,
          ),
        }
      : db;
    return JSON.stringify({ library, keys: db.books.map(bookKey) });
  }
  let snapshot = initial ? serialize() : "";
  function save() {
    const next = serialize();
    if (next !== snapshot) {
      snapshot = next;
      setSavePending(true);
      changed(next);
    }
  }
  function btn(action, k, label, cls = "icon", show = false) {
    const shortcut = shortcuts[action] ? `Control+${shortcuts[action]}` : k === "more" ? "Shift+F10" : "";
    return `<button type="button" class="${cls}" data-act="${action}" title="${esc(label)}${shortcut ? ` (${shortcut.replace("Control", "Ctrl")})` : ""}" aria-label="${esc(label)}"${shortcut ? ` aria-keyshortcuts="${shortcut}"` : ""}${k === "more" ? ' aria-haspopup="menu"' : ""}>${icon(k)}${show ? esc(label) : ""}</button>`;
  }
  const undoTitle = () => t("Отменить последний импорт", "Undo last import");
  const canUndo = () => undo.state === "available" && !savePending;
  function enableBackup() {
    backupReady = true;
    $('[data-act="backups"]').disabled = false;
  }
  function setSavePending(pending) {
    savePending = pending;
    setUndo(undo);
  }
  function setUndo(status) {
    undo = status;
    const trigger = $('[data-act="undo-import"]');
    if (!trigger) return;
    trigger.hidden = trigger.disabled = !canUndo();
  }
  function replaceLibrary(state) {
    const wasSearching = librarySearch.close(false);
    draft = null;
    db = state.library;
    rememberKeys(state);
    undo = state.undo;
    snapshot = serialize();
    reset();
    if (wasSearching) librarySearchTrigger().focus();
  }
  function importError(error) {
    return {
      stale: t("Библиотека изменилась. Откройте предпросмотр заново.", "The library changed. Open the preview again."),
      blocked: t("Откат недоступен: глоссарий изменён или удалён после импорта.", "Cannot undo: the glossary was edited or deleted after import."),
      unsaved: t("Сначала сохраните текущие изменения.", "Save your current changes first."),
      no_change: t("Нет изменений для импорта.", "There are no changes to import."),
    }[error] || t("Не удалось записать изменения. Попробуйте ещё раз.", "Could not save the changes. Try again.");
  }
  function focusImport(action = "import") {
    const trigger = $(`[data-act="${action}"]`);
    const fallback = $('[data-act="import"]');
    (trigger?.offsetParent && !trigger.disabled ? trigger
      : fallback?.offsetParent ? fallback : $("#query") || $(".empty-library button"))?.focus();
  }
  async function undoImport() {
    leaveDraft();
    try {
      const view = await importOperation("preview_import_undo");
      if (view.state !== "available") {
        focusImport("undo-import");
        return notice(view.state === "blocked" ? importError("blocked") : t("Нет импорта для отмены.", "There is no import to undo."));
      }
      if (document.querySelector("dialog[open]")) return;
      const effect = view.created
        ? t(`Будет удалён созданный импортом глоссарий целиком. Записей: ${view.added}.`, `The entire glossary created by the import will be removed. Entries: ${view.added}.`)
        : t(`Будет удалено добавленных записей: ${view.added}. Будет восстановлено заменённых записей: ${view.replaced}.`, `Added entries to remove: ${view.added}. Replaced entries to restore: ${view.replaced}.`);
      form(undoTitle(), `<div class="import-undo-summary" id="import-undo-effect"><strong>${esc(view.name)}</strong><p>${effect}</p></div>`, t("Подтвердить отмену", "Confirm undo"), async () => {
        try {
          await importOperation("apply_import_undo", {revision: view.revision, operation: view.operation});
          focusImport();
          notice(t("Последний импорт отменён", "Last import undone"));
        } catch (error) {
          focusImport("undo-import");
          notice(importError(error));
        }
      }, true);
      modal.addEventListener("close", () => {
        if (!modal.open) focusImport("undo-import");
      }, {once: true});
    } catch (error) {
      focusImport("undo-import");
      notice(importError(error));
    }
  }
  const choices = () => [t("Все статусы", "All statuses"), ...labels()];
  function picker() {
    const trigger = $("#filter"),
      menu = $("#choices"),
      items = [...menu.children];
    function toggle(open, index = filter + 1) {
      trigger.setAttribute("aria-expanded", String(open));
      menu.hidden = !open;
      if (open) items[index].focus();
    }
    trigger.onclick = () => toggle(menu.hidden);
    trigger.onkeydown = (e) => {
      if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        toggle(true, e.key === "ArrowDown" ? 0 : 3);
      }
    };
    items.forEach(
      (item, i) =>
        (item.onclick = () => {
          filter = i - 1;
          items.forEach((x) =>
            x.setAttribute("aria-checked", String(x === item)),
          );
          trigger.firstChild.textContent = choices()[i];
          toggle(false);
          trigger.focus();
          rows();
        }),
    );
    menu.onkeydown = (e) => {
      let i = items.indexOf(e.target),
        next = {
          ArrowDown: (i + 1) % 4,
          ArrowUp: (i + 3) % 4,
          Home: 0,
          End: 3,
        }[e.key];
      if (next !== undefined) {
        e.preventDefault();
        items[next].focus();
      }
      if (e.key === "Escape") {
        e.stopPropagation();
        toggle(false);
        trigger.focus();
      }
      if (e.key === "Tab") {
        toggle(false);
        trigger.focus();
      }
    };
    document.onpointerdown = (e) => {
      if (!e.target.closest(".picker")) toggle(false);
    };
    document.onfocusin = (e) => {
      if (!e.target.closest(".picker")) toggle(false);
    };
  }
  function render(persist = true) {
    book = db.books[db.id];
    document.documentElement.lang = db.lang;
    document.body.classList.toggle(
      "dark",
      db.theme === 2 || (db.theme === 0 && scheme.matches),
    );
    app.className = collapsed ? "hidden" : "";
    let library = t("Библиотека", "Library"),
      add = t("Новый глоссарий", "New glossary"),
      search = t("Поиск терминов", "Search terms");
    app.innerHTML = `<div class="veil" data-act="panel"></div><aside><div class="brand flex">${icon("book")}Compendium${narrow.matches ? btn("panel", "close", t("Закрыть", "Close"), "icon push") : ""}</div>${btn("new", "plus", add, "border", true)}${btn("import", "list", t("Импорт CSV / Excel", "Import CSV / Excel"), "muted", true)}<div class="label">${t("Глоссарии", "Glossaries")}</div><nav>${db.books.map((b, i) => `<button data-act="go${i}" class="${db.id === i ? "active" : ""}" title="${esc(b.name)}">${icon("vol")}<span>${esc(b.name)}</span><small class="push">${b.rows.length}</small></button>`).join("")}</nav>${btn("settings", "spark", t("Настройки ИИ", "AI settings"), "muted", true)}<div class="bottom flex muted"><small>Compendium</small><small class="push">${esc(version)}</small></div></aside><main><div class="bar">${btn("panel", "panel", library)}<span class="wide">${book ? `${library}　/` : ""}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(book?.name ?? library)}</span><button class="push" aria-haspopup="menu" data-act="lang" title="English / Русский">${db.lang === "ru" ? "EN" : "RU"}</button>${btn("theme", ["screen", "sun", "moon"][db.theme], t("Тема: ", "Theme: ") + [t("системная", "system"), t("светлая", "light"), t("тёмная", "dark")][db.theme])}${book ? btn("export", "down", t("Экспорт", "Export"), "border", true) : ""}</div>${book ? `<div class="page"><div class="heading flex"><h1>${esc(book.name)}</h1>${btn("edit", "edit", t("Изменить глоссарий", "Edit glossary"), "icon muted")}</div><div class="meta flex">${esc(book.from)} → ${esc(book.to)} ${book.topic ? "　·　" + esc(book.topic) : ""}</div><div class="tools"><label class="search">${icon("search")}<input id="query" type="search" value="${esc(q)}" placeholder="${search}" aria-label="${search}"></label><div class="picker"><button id="filter" class="border" aria-expanded="false" aria-haspopup="menu" aria-controls="choices"><span>${choices()[filter + 1]}</span><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div hidden role="menu" id="choices" aria-label="${t("Статус", "Status")}">${choices()
      .map(
        (x, i) =>
          `<button role="menuitemradio" tabindex="-1" aria-checked="${i === filter + 1}">${x}${icon("tick")}</button>`,
      )
      .join(
        "",
      )}</div></div>${btn("add", "plus", t("Термин", "Term"), "border push", true)}${btn("extract", "list", t("Термины из текста", "Extract terms"), "border", true)}${btn("ai", "spark", t("Заполнить с ИИ", "Fill with AI"), "primary", true)}</div><div class="scroll"><table><thead><tr><th>№</th>${cols()
      .map((c) => `<th>${c}</th>`)
      .join(
        "",
      )}<th>${t("Статус", "Status")}</th></tr></thead><tbody></tbody></table><div id="empty"></div>${btn("bulk", "list", t("Вставить список", "Paste list"), "add", true)}</div></div>` : `<div class="page empty-library"><div class="heading"><h1>${t("Библиотека пуста", "Your library is empty")}</h1></div><p class="muted">${t("Создайте первый глоссарий или импортируйте его из файла.", "Create your first glossary or import one from a file.")}</p>${btn("new", "plus", add, "primary", true)}</div>`}</main>`;
    $('[data-act="import"]').insertAdjacentHTML("afterend", btn("undo-import", "undo", undoTitle(), "muted import-undo", true));
    setUndo(undo);
    $('[data-act="lang"]').insertAdjacentHTML("afterend", btn("backups", "backup", t("Резервные копии", "Library backups"), "icon backup-trigger"));
    $('[data-act="backups"]').disabled = !backupReady;
    $('[data-act="backups"]').insertAdjacentHTML("beforebegin", btn("library-search", "search", t("Поиск по библиотеке", "Search library")));
    librarySearchTrigger().setAttribute("aria-haspopup", "dialog");
    if (!book) {
      document.onfocusin = null;
      onStats(db.lang, t("Глоссариев: 0", "Glossaries: 0"));
      if (persist) save();
      return;
    }
    const query = $("#query");
    query.title = `${search} (Ctrl+${shortcuts.search})`;
    query.setAttribute("aria-keyshortcuts", `Control+${shortcuts.search}`);
    query.oninput = (e) => {
      q = e.target.value;
      rows();
    };
    resizeColumns($("table"), t);
    picker();
    rows();
    if (persist) save();
  }
  function status(r, i) {
    return btn(
      "state" + i,
      ["blank", "ok", "spark"][r[3]],
      labels()[r[3]] +
        " · " +
        (r[3] === 1
          ? t("Снять отметку", "Unmark")
          : r[3] === 2
            ? t("Подтвердить", "Approve")
            : t("Ввести перевод", "Enter translation")),
      "icon " + ["muted", "ok", "ai"][r[3]],
    );
  }
  function count() {
    onStats(
      db.lang,
      t("Терминов: ", "Terms: ") +
        book.rows.length +
        "　·　" +
        t("Проверено: ", "Reviewed: ") +
        book.rows.filter((r) => r[3] === 1).length,
    );
  }
  function rows() {
    let html = "";
    book.rows.forEach((r, i) => {
      if (
        (filter !== -1 && filter !== r[3]) ||
        !r.slice(0, 3).join(" ").toLowerCase().includes(q.trim().toLowerCase())
      )
        return;
      html += `<tr data-i="${i}"><td>${i + 1}</td>${cols()
        .map(
          (c, j) =>
            `<td><input data-j="${j}" aria-label="${c} ${i + 1}" value="${esc(r[j])}" placeholder="${j === 1 ? "—" : ""}"></td>`,
        )
        .join(
          "",
        )}<td><div class="flex" style="gap:0">${status(r, i)}${btn("more" + i, "more", t("Действия со строкой", "Row actions"), "icon more")}</div></td></tr>`;
    });
    $("tbody").innerHTML = html;
    $("#empty").innerHTML = html
      ? ""
      : `<div class="empty">${book.rows.length ? t("Совпадений нет. Измените запрос или фильтр.", "No matches. Change your search or filter.") : t("Добавьте термин или вставьте список через Ctrl+V.", "Add a term or paste a list with Ctrl+V.")}</div>`;
    count();
  }
  app.oninput = (e) => {
    let el = e.target;
    if (!el.hasAttribute("data-j")) return;
    let tr = el.closest("tr"),
      i = +tr.dataset.i,
      r = book.rows[i],
      j = +el.dataset.j;
    r[j] = el.value;
    if (j !== 2) r[3] = r[0].trim() && r[1].trim() ? 2 : 0;
    tr.querySelector("button").outerHTML = status(r, i);
    count();
    save();
  };
  function form(title, content, submit, fn, focusCancel = false) {
    modal.removeAttribute("aria-describedby");
    modal.innerHTML = `<form><div class="flex"><h2 id="title">${title}</h2>${btn("cancel", "close", t("Закрыть", "Close"), "icon push")}</div>${content}<div class="flex end"><button type="button" data-act="cancel"${focusCancel ? " autofocus" : ""}>${t("Отмена", "Cancel")}</button><button class="primary">${submit}</button></div></form>`;
    if (focusCancel) modal.setAttribute("aria-describedby", "import-undo-effect");
    modal.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      let data = Object.fromEntries(new FormData(e.target));
      modal.close();
      fn(data);
    };
    modal.showModal();
  }
  function focusCell(i, j = 0) {
    $(`tr[data-i="${i}"] input[data-j="${j}"]`)?.focus();
  }
  function reset(persist = true) {
    q = "";
    filter = -1;
    render(persist);
  }
  const librarySearchTrigger = () => $('[data-act="library-search"]');
  const librarySearch = createLibrarySearch({
    t, getBooks: () => db.books, fallbackFocus: librarySearchTrigger,
    activate(bookIndex, rowIndex) {
      const selector = `tbody tr[data-i="${rowIndex}"]`;
      const hideSidebar = narrow.matches && !collapsed;
      if (hideSidebar) collapsed = true;
      if (db.id !== bookIndex || !$(selector)) {
        db.id = bookIndex;
        // Navigation is not an edit; avoid writing the library just to reveal a match.
        reset(false);
      } else if (hideSidebar) render(false);
      $(selector)?.scrollIntoView({ block: "center", inline: "nearest" });
      focusCell(rowIndex);
    },
  });
  function insert(text, start = -1) {
    if (start < 0) leaveDraft();
    let seen = new Set(book.rows.map((r) => r[0].trim().toLowerCase())),
      added = 0,
      skip = 0,
      first = book.rows.length;
    for (let line of text.split(/\r?\n/)) {
      let [a, b = "", c = ""] = line.split("\t").map((s) => s.trim());
      if (!a) continue;
      if (seen.has(a.toLowerCase())) {
        skip++;
        continue;
      }
      seen.add(a.toLowerCase());
      let row = [a, b, c, b ? 2 : 0];
      if (start >= 0 && book.rows[start].slice(0, 3).every((v) => !v)) {
        first = start;
        book.rows[start] = row;
        start = -1;
      } else book.rows.push(row);
      added++;
    }
    reset();
    focusCell(first);
    notice(
      t(
        `Добавлено: ${added} · Дубликатов: ${skip}`,
        `Added: ${added} · Duplicates: ${skip}`,
      ),
    );
  }
  document.onpaste = (e) => {
    if (!book || document.querySelector("dialog[open]") || e.target.id === "query")
      return;
    let s = e.clipboardData.getData("text/plain");
    if (
      e.target.tagName === "INPUT" &&
      (e.target.dataset.j !== "0" || !/[\n\t]/.test(s.trim()))
    )
      return;
    e.preventDefault();
    insert(s, +(e.target.closest("tr")?.dataset.i ?? -1));
  };
  document.onkeydown = (e) => {
    if (e.defaultPrevented || e.isComposing || $("dialog[open]")) return;
    const shortcutsReady = !e.altKey && !e.metaKey && !e.repeat && !app.inert && !exporting && !$(".pop, #choices:not([hidden])");
    if (shortcutsReady && !e.ctrlKey && e.shiftKey && e.key === "F10") {
      const tr = e.target.closest?.("tbody tr[data-i]");
      const i = Number(tr?.dataset.i);
      const row = book?.rows[i];
      if (row && !(row === draft && blank(row)) && e.target.selectionStart === e.target.selectionEnd) {
        e.preventDefault();
        rowMenu(i, undefined, e.target);
        return;
      }
    }
    if (shortcutsReady && e.ctrlKey) {
      // Physical keys keep the printed bindings stable in RU and EN layouts.
      const chord = (e.shiftKey ? "Shift+" : "") + e.code.replace(/^Key(?=[A-Z]$)/, "");
      const action = Object.keys(shortcuts).find((key) => shortcuts[key] === chord);
      const editable = e.target.isContentEditable || e.target.closest?.("input, textarea, select");
      if (action === "search" && book) {
        e.preventDefault();
        $("#query").focus();
        $("#query").select();
        return;
      }
      if (action && action !== "search" && !editable && (book || action === "new" || action === "import" || action === "library-search")) {
        e.preventDefault();
        act(action);
        if (action === "new") modal.querySelector('[name="name"]').focus();
        return;
      }
    }
    if (e.key === "Escape") {
      leaveDraft();
      if (narrow.matches) collapsed = true;
      reset(false);
    }
    if (e.key === "Enter" && e.target.dataset.j !== undefined) {
      let i = +e.target.closest("tr").dataset.i,
        j = +e.target.dataset.j;
      if (!j) focusCell(i, 1);
      else if (e.target.closest("tr").nextElementSibling)
        focusCell(e.target.closest("tr").nextElementSibling.dataset.i);
      else act("add");
    }
  };
  function popup(anchor, options, current, choose, point, returnFocus = anchor) {
    const menu = document.createElement("div");
    menu.className = "pop";
    menu.role = "menu";
    menu.setAttribute("aria-label", anchor.title || t("Язык", "Language"));
    const parent = anchor.closest("dialog") || document.body;
    parent.append(menu);
    const close = (restore = true) => {
      menu.remove();
      if (restore) (returnFocus.isConnected ? returnFocus : anchor).focus();
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", hide);
      document.removeEventListener("scroll", scrolled, true);
    };
    const outside = (e) => {
        if (!menu.contains(e.target)) close(false);
      },
      hide = () => close(false),
      scrolled = (e) => {
        if (e.target !== menu) hide();
      };
    options.forEach(([symbol, label], i) => {
      let item = document.createElement("button");
      item.tabIndex = -1;
      item.role = current < 0 ? "menuitem" : "menuitemradio";
      if (current >= 0) item.setAttribute("aria-checked", i === current);
      item.innerHTML =
        icon(symbol) + esc(label) + (current === i ? icon("tick") : "");
      if (symbol === "trash") item.className = "danger";
      item.onclick = () => {
        close();
        choose(i);
      };
      menu.append(item);
    });
    const box = anchor.getBoundingClientRect();
    menu.style.left =
      Math.max(
        6,
        Math.min(
          innerWidth - menu.offsetWidth - 6,
          point?.x ?? box.right - menu.offsetWidth,
        ),
      ) + "px";
    menu.style.top =
      Math.max(
        6,
        Math.min(
          innerHeight - menu.offsetHeight - 6,
          point?.y ?? box.bottom + 5,
        ),
      ) + "px";
    menu.onkeydown = (e) => {
      let i = [...menu.children].indexOf(e.target),
        n = options.length,
        k = {
          ArrowDown: (i + 1) % n,
          ArrowUp: (i + n - 1) % n,
          Home: 0,
          End: n - 1,
        }[e.key];
      e.stopPropagation();
      if (k !== undefined) {
        e.preventDefault();
        menu.children[k].focus();
      }
      if (e.key === "Escape" || e.key === "Tab") close();
    };
    menu.children[Math.max(0, current)].focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", hide);
    document.addEventListener("scroll", scrolled, true);
  }
  function rowMenu(i, point, returnFocus) {
    let row = book.rows[i];
    if (row === draft && blank(row)) return;
    popup(
      $(`[data-act=more${i}]`),
      [
        ["edit", t("Изменить перевод", "Edit translation")],
        [
          row[3] === 1 ? "blank" : "ok",
          row[3] === 1
            ? t("Снять отметку", "Unmark")
            : t("Подтвердить", "Approve"),
        ],
        ["trash", t("Удалить строку", "Delete row")],
      ],
      -1,
      (k) => {
        if (!k) focusCell(i, 1);
        else act((k === 1 ? "state" : "del") + i);
      },
      point,
      returnFocus,
    );
  }
  function confirmRemoval(target) {
    form(
      t("Удалить глоссарий?", "Delete glossary?"),
      `<p style="overflow-wrap:anywhere"><strong>${esc(target.name)}</strong><br>${esc(target.from)} → ${esc(target.to)} · ${t("Терминов", "Terms")}: ${target.rows.length}</p><p>${t("Отменить удаление нельзя.", "This cannot be undone.")}</p>`,
      t("Удалить", "Delete"),
      () => {
        const index = db.books.indexOf(target);
        if (index < 0) return;
        const active = book === target;
        db.books.splice(index, 1);
        db.id = active
          ? Math.max(0, Math.min(index, db.books.length - 1))
          : db.books.indexOf(book);
        if (active) reset();
        else render();
        if (!db.books.length) $(".empty-library button").focus();
      },
    );
    modal.querySelector(".primary").classList.add("destructive");
    modal.querySelector(".end [data-act=cancel]").focus();
  }
  app.oncontextmenu = (e) => {
    const item = e.target.closest('nav button[data-act^="go"]');
    if (item) {
      e.preventDefault();
      document
        .querySelector(".pop")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      const target = db.books[Number(item.dataset.act.slice(2))];
      popup(
        item,
        [["trash", t("Удалить глоссарий", "Delete glossary")]],
        -1,
        () => confirmRemoval(target),
        e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined,
      );
      return;
    }
    const tr = e.target.closest("tbody tr");
    if (!tr || e.target.selectionStart !== e.target.selectionEnd) return;
    e.preventDefault();
    document
      .querySelector(".pop")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    rowMenu(+tr.dataset.i, { x: e.clientX, y: e.clientY });
  };
  function act(a, from = document.activeElement) {
    let i = +a.replace(/\D/g, ""),
      r = book?.rows[i];
    if (a === "cancel") return modal.close();
    if (a === "library-search" && !app.inert && !exporting && !$("dialog[open]")) {
      leaveDraft();
      return librarySearch.open(from);
    }
    if (a === "panel") {
      collapsed = !collapsed;
      app.classList.toggle("hidden", collapsed);
      return;
    }
    if (a.startsWith("go")) {
      db.id = i;
      if (narrow.matches) collapsed = true;
      return reset();
    }
    if (a.startsWith("more")) return rowMenu(i);
    if (a === "backups" && backupReady && !app.inert) {
      $('[data-act="backups"]').focus();
      return showBackup();
    }
    if (a === "lang" || a === "theme") {
      let lang = a === "lang",
        target = `[data-act=${a}]`;
      return popup(
        $(target),
        lang
          ? [
              ["vol", "Русский"],
              ["vol", "English"],
            ]
          : [
              ["screen", t("Системная", "System")],
              ["sun", t("Светлая", "Light")],
              ["moon", t("Тёмная", "Dark")],
            ],
        lang ? t(0, 1) : db.theme,
        (k) => {
          if (lang) db.lang = ["ru", "en"][k];
          else db.theme = k;
          render();
          $(target).focus();
        },
      );
    }
    if (a === "add") {
      leaveDraft();
      draft = ["", "", "", 0];
      book.rows.push(draft);
      reset();
      return focusCell(book.rows.length - 1);
    }
    if (a.startsWith("state")) {
      if (!r[0].trim() || !r[1].trim())
        return focusCell(i, r[0].trim() ? 1 : 0);
      r[3] = r[3] === 1 ? 2 : 1;
      rows();
      return save();
    }
    if (a.startsWith("del"))
      return form(
        t("Удалить строку?", "Delete row?"),
        `<p>${esc(r[0])}</p>`,
        t("Удалить", "Delete"),
        () => {
          book.rows.splice(i, 1);
          render();
        },
      );
    if (a === "new" || a === "edit") {
      let b =
        a === "edit" ? book : { name: "", from: "EN", to: "RU", topic: "" };
      let field = (k, label) =>
        `<label>${label}<input name="${k}" value="${esc(b[k])}" ${k === "topic" ? "" : 'required pattern=".*\\S.*"'} maxlength="80"></label>`;
      return form(
        a === "edit"
          ? t("Глоссарий", "Glossary")
          : t("Новый глоссарий", "New glossary"),
        field("name", t("Название", "Name")) +
          `<div class="flex">${field("from", t("Исходный язык", "Source language"))} → ${field("to", t("Язык перевода", "Target language"))}</div>` +
          field("topic", t("Тематика", "Subject")) +
          (a === "edit"
            ? `<button type="button" class="danger" data-act="remove">${t("Удалить глоссарий", "Delete glossary")}</button>`
            : ""),
        t("Сохранить", "Save"),
        (data) => {
          if (a === "new") {
            db.id = db.books.push({ ...data, rows: [] }) - 1;
          } else Object.assign(book, data);
          if (narrow.matches) collapsed = true;
          reset();
        },
      );
    }
    if (a === "remove") {
      modal.close();
      return confirmRemoval(book);
    }
    if (a === "bulk")
      return form(
        t("Вставить список", "Paste list"),
        `<label>${t("По одному термину на строку. Столбцы разделяйте табуляцией.", "One term per line. Separate columns with tabs.")}<textarea name="text" rows="8" required placeholder="Cooldown&#10;Hit points&#10;Skill tree"></textarea></label>`,
        t("Добавить", "Add"),
        (data) => insert(data.text),
      );
    if (a === "settings" || a === "ai" || a === "extract") {
      leaveDraft();
      return assistant({
        book,
        t,
        esc,
        popup,
        notice,
        settingsOnly: a === "settings",
        extracting: a === "extract",
        applied:
          a === "extract"
            ? (terms, topic) => {
                const first = book.rows.length;
                const seen = new Set(book.rows.map((row) => termKey(row[0])));
                for (const term of terms) {
                  const key = termKey(term);
                  if (!key || seen.has(key)) continue;
                  seen.add(key);
                  book.rows.push([term, "", "", 0]);
                }
                if (topic && !book.topic.trim()) book.topic = topic;
                reset();
                focusCell(first);
                const count = book.rows.length - first;
                notice(t(`Добавлено: ${count}`, `Added: ${count}`));
              }
            : () => {
                if (filter === 0) filter = 2;
                render();
                $('[data-act="ai"]').focus();
              },
      });
    }
    if (a === "undo-import" && !exporting && canUndo()) return undoImport();
    if (a === "import" && !exporting) {
      leaveDraft();
      const target = book;
      exporting = true;
      invoke("import_book")
        .then((file) => {
          if (file && !document.querySelector("dialog[open]"))
            preview(file, {
              form,
              t,
              esc,
              notice,
              popup,
              target,
              merge: async ({ target, base, rows, added, replaced }) => {
                if (!db.books.includes(target) || JSON.stringify(target) !== base)
                  return notice(t("Глоссарий изменился. Откройте импорт заново.", "The glossary changed. Open the import again."));
                try {
                  await importOperation("apply_import", {action: {kind: "merge", target: bookKey(target), rows}});
                  notice(t(`Добавлено: ${added} · Заменено: ${replaced}`, `Added: ${added} · Replaced: ${replaced}`));
                } catch (error) {
                  notice(importError(error));
                } finally {
                  focusImport();
                }
              },
              commit: async (data) => {
                try {
                  await importOperation("apply_import", {action: {kind: "create", book: data}});
                  if (narrow.matches) { collapsed = true; render(); }
                  notice(t("Глоссарий импортирован", "Glossary imported"));
                } catch (error) {
                  notice(importError(error));
                } finally {
                  focusImport();
                }
              },
            });
        })
        .catch((err) => notice(String(err)))
        .finally(() => {
          exporting = false;
        });
      return;
    }
    if (a === "export" && !exporting) {
      leaveDraft();
      popup(
        $("[data-act=export]"),
        [
          ["list", "CSV (.csv)"],
          ["vol", "Excel (.xlsx)"],
          ["book", "Word (.docx)"],
        ],
        -1,
        async (index) => {
          if (exporting) return;
          const kind = ["csv", "xlsx", "docx"][index];
          const [term, translation, note] = cols();
          const header = [
            `${term} (${book.from.trim()})`,
            `${translation} (${book.to.trim()})`,
            note,
            t("Статус", "Status"),
          ];
          const rows = [
            header,
            ...book.rows.map((r) => [...r.slice(0, 3), labels()[r[3]]]),
          ];
          exporting = true;
          try {
            if (await invoke("export_book", { name: book.name, kind, rows }))
              notice(t("Файл сохранён", "File saved"));
          } catch (err) {
            notice(String(err));
          } finally {
            exporting = false;
          }
        },
      );
    }
  }
  document.onclick = (e) => {
    let el = e.target.closest("[data-act]");
    if (el) act(el.dataset.act, el);
  };
  scheme.onchange = () => {
    if (!db.theme) render(false);
  };
  narrow.onchange = () => {
    collapsed = narrow.matches;
    render(false);
  };
  render();
  return { setUndo, setSavePending, replaceLibrary, enableBackup };
}
