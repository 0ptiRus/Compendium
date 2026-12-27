const resultLimit = 50;
const fold = (text) => text.trim().normalize("NFC").toLowerCase();

export function findLibraryEntries(books, rawQuery) {
  const query = fold(rawQuery);
  if (!query) return { hits: [], total: 0 };
  const ranked = [[], [], []];
  let total = 0;
  for (const glossary of books) {
    for (const row of glossary.rows) {
      const a = fold(row[0]), b = fold(row[1]);
      const rank = a === query || b === query ? 0
        : a.startsWith(query) || b.startsWith(query) ? 1
          : a.includes(query) || b.includes(query) ? 2 : -1;
      if (rank < 0) continue;
      total++;
      if (ranked[rank].length < resultLimit) ranked[rank].push({ glossary, row });
    }
  }
  return { hits: ranked.flat().slice(0, resultLimit), total };
}

export function createLibrarySearch({ t, getBooks, fallbackFocus, activate }) {
  const dialog = document.createElement("dialog");
  dialog.id = "library-search";
  dialog.setAttribute("aria-labelledby", "library-search-title");
  dialog.innerHTML = `<div class="flex">
    <h2 id="library-search-title"></h2><button class="icon push" type="button"></button>
  </div>
  <label for="library-query"></label>
  <input id="library-query" role="combobox" aria-autocomplete="list" aria-controls="library-results" aria-expanded="false" autocomplete="off" autofocus>
  <p id="library-search-status" role="status"></p>
  <div id="library-results" role="listbox" aria-labelledby="library-search-title" hidden></div>`;
  document.body.append(dialog);
  const $ = (selector) => dialog.querySelector(selector);
  const field = $("#library-query"), list = $("#library-results"),
    status = $("#library-search-status"), dismiss = $("button");
  let opener, hits = [], selected = -1;

  function select(index, scroll = false) {
    list.children[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const option = list.children[selected];
    if (!option) field.removeAttribute("aria-activedescendant");
    else {
      field.setAttribute("aria-activedescendant", option.id);
      option.setAttribute("aria-selected", "true");
      if (scroll) option.scrollIntoView({ block: "nearest" });
    }
  }
  function update() {
    const books = getBooks();
    const result = findLibraryEntries(books, field.value);
    hits = result.hits;
    list.replaceChildren(...hits.map(({ glossary, row }, i) => {
      const option = document.createElement("div");
      option.id = `library-hit-${i}`;
      option.dataset.index = i;
      option.role = "option";
      option.setAttribute("aria-selected", "false");
      const term = document.createElement("strong"), translation = document.createElement("span"),
        name = document.createElement("small");
      term.textContent = row[0] || t("Без термина", "No term");
      translation.textContent = row[1] || t("Без перевода", "No translation");
      name.textContent = glossary.name;
      option.append(term, translation, name);
      return option;
    }));
    list.hidden = !hits.length;
    field.setAttribute("aria-expanded", String(!list.hidden));
    status.textContent = !books.length ? t("Библиотека пуста.", "The library is empty.")
      : !field.value.trim() ? t("Введите часть термина или перевода.", "Type part of a term or translation.")
        : !hits.length ? t("Совпадений нет.", "No matches.")
          : result.total > hits.length
            ? t(`Показано ${hits.length} из ${result.total}. Уточните запрос.`, `Showing ${hits.length} of ${result.total}. Refine the query.`)
            : t(`Совпадений: ${result.total}`, `Matches: ${result.total}`);
    selected = -1;
    select(hits.length ? 0 : -1);
    list.scrollTop = 0;
  }
  function close(restore = true) {
    if (!dialog.open) return false;
    dialog.close();
    if (restore) (opener?.isConnected && opener !== document.body ? opener : fallbackFocus())?.focus();
    opener = null;
    field.value = "";
    status.textContent = "";
    hits = [];
    select(-1);
    list.replaceChildren();
    list.hidden = true;
    field.setAttribute("aria-expanded", "false");
    return true;
  }
  function choose(index) {
    const hit = hits[index];
    if (!dialog.open || !hit) return;
    const bookIndex = getBooks().indexOf(hit.glossary);
    const rowIndex = hit.glossary.rows.indexOf(hit.row);
    if (bookIndex === -1 || rowIndex === -1) return update();
    close(false);
    activate(bookIndex, rowIndex);
  }
  field.oninput = update;
  dialog.onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.target === field && hits.length && !event.ctrlKey && !event.altKey && !event.metaKey) {
      if (event.key === "Enter") {
        event.preventDefault();
        choose(selected);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        select(Math.max(0, Math.min(hits.length - 1, selected + (event.key === "ArrowDown" ? 1 : -1))), true);
      }
    }
  };
  dialog.oncancel = (event) => { event.preventDefault(); close(); };
  dismiss.onclick = () => close();
  list.onclick = (event) => { const option = event.target.closest("[data-index]"); if (option) choose(Number(option.dataset.index)); };
  return {
    open(from) {
      if (dialog.open) return;
      opener = from;
      $("h2").textContent = t("Поиск по библиотеке", "Search library");
      $("label").textContent = t("Термин или перевод", "Term or translation");
      dismiss.textContent = t("Закрыть", "Close");
      update();
      dialog.showModal();
      field.focus();
    },
    close,
  };
}
