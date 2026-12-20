import { reviewMerge } from "./merge-review.js";

export function preview(
  { name, rows },
  { form, t, esc, notice, popup, commit, target, merge },
) {
  if (!rows.length)
    return notice(t("В файле нет записей", "No records in file"));
  const first = rows[0];
  const width = Math.max(...rows.map((row) => row.length));
  const names = [
    t("Термин", "Term"),
    t("Перевод", "Translation"),
    t("Примечание", "Note"),
    t("Статус", "Status"),
  ];
  const patterns = [
    /^(термин|term|source|оригинал|слово|word|исходный термин)(\s|$)/i,
    /^(перевод|translation|target|эквивалент)(\s|$)/i,
    /^(примечани[ея]|комментарий|notes?|comment)(\s|$)/i,
    /^(статус|status)(\s|$)/i,
  ];
  const detected = patterns.map((p) =>
    first.findIndex((s) => p.test(s.trim())),
  );
  const header = detected.filter((i) => i >= 0).length >= 2;
  const mapping = header
    ? detected
    : [0, width > 1 ? 1 : -1, width > 2 ? 2 : -1, width > 3 ? 3 : -1];
  if (mapping[0] < 0) mapping[0] = 0;
  const headerLanguage = (i) =>
    first[mapping[i]]?.match(/\(([^()]*)\)\s*$/)?.[1].trim() || "";
  const lang = (i, fallback) => (header && headerLanguage(i)) || fallback;
  const field = (id, label, value) =>
    `<label>${label}<input required maxlength="80" pattern=".*\\S.*" name="${id}" value="${esc(value.slice(0, 80))}"></label>`;
  let parsed = [];
  let skipped = 0;
  const createLabel = t("Создать", "Create");
  form(
    t("Импорт глоссария", "Import glossary"),
    `<section class="importer">${
      target
        ? `<fieldset class="import-destination"><legend>${t("Куда импортировать", "Import destination")}</legend>
    <label><input type="radio" name="destination" checked> ${t("Создать новый глоссарий", "Create a new glossary")}</label>
    <label><input type="radio" name="destination" id="merge-existing"> <span>${t("Обновить открытый глоссарий", "Update the open glossary")}: <strong>${esc(target.name)}</strong></span></label></fieldset>`
        : ""
    }
    <div class="import-new-fields">${field("name", t("Новый глоссарий", "New glossary"), name)}<div class="flex">${field("from", t("Исходный язык", "Source language"), lang(0, "EN"))} → ${field("to", t("Язык перевода", "Target language"), lang(1, "RU"))}</div></div>
  <label class="header-check"><input type="checkbox" id="hasHeading" ${header ? "checked" : ""}>${t("Первая строка — заголовки", "First row contains headers")}</label>
  <div class="mapping">${names.map((n, i) => `<label>${n}<button type="button" class="border map" data-map="${i}"></button></label>`).join("")}</div>
  <div id="sample"></div><p id="summary" role="status"></p></section>`,
    createLabel,
    ({ name: bookName, from, to }) => {
      if (mode?.checked) {
        const pair = check.checked
          ? [headerLanguage(0), headerLanguage(1)]
          : ["", ""];
        reviewMerge(
          { target, file: name, rows: parsed, pair, skipped },
          { form, t, esc, commit: merge },
        );
      } else commit({ name: bookName, from, to, topic: "", rows: parsed });
    },
  );
  const modal = document.querySelector("#modal");
  const check = modal.querySelector("#hasHeading");
  const mode = modal.querySelector("#merge-existing");
  const fields = modal.querySelector(".import-new-fields");
  const primary = modal.querySelector(".primary");
  const buttons = [...modal.querySelectorAll(".map")];
  function update() {
    const merging = mode?.checked ?? false;
    fields.hidden = merging;
    fields
      .querySelectorAll("input")
      .forEach((input) => (input.disabled = merging));
    primary.textContent = merging
      ? t("Проверить изменения", "Review changes")
      : createLabel;
    const options = Array.from({ length: width }, (_, i) => [
      "list",
      `${i + 1} · ${first[i]?.slice(0, 24) || "—"}`,
    ]);
    const used = mapping.filter((i) => i >= 0);
    const duplicate = new Set(used).size !== used.length;
    buttons.forEach((b, i) => {
      const skip = t("Пропустить", "Skip");
      b.textContent = mapping[i] < 0 ? skip : options[mapping[i]][1];
      b.title = names[i];
      b.onclick = () =>
        popup(
          b,
          i ? [["close", skip], ...options] : options,
          mapping[i] + Number(i > 0),
          (k) => {
            mapping[i] = k - Number(i > 0);
            update();
          },
        );
    });
    parsed = [];
    skipped = 0;
    for (const row of rows.slice(Number(check.checked))) {
      const [term, translation, note, state] = mapping.map((i) =>
        (row[i] ?? "").replace(/[\r\n]+/g, " ").trim(),
      );
      if (!term) {
        skipped++;
        continue;
      }
      parsed.push([
        term,
        translation,
        note,
        !translation
          ? 0
          : /^(проверено|reviewed|verified)$/i.test(state)
            ? 1
            : 2,
      ]);
    }
    const sample = modal.querySelector("#sample");
    sample.innerHTML = parsed
      .slice(0, 3)
      .map((r) => `<div><b>${esc(r[0])}</b> → ${esc(r[1]) || "—"}</div>`)
      .join("");
    modal.querySelector("#summary").textContent = duplicate
      ? t("Выберите разные столбцы", "Choose distinct columns")
      : t(
          `К импорту: ${parsed.length}. Без термина: ${skipped}.`,
          `To import: ${parsed.length}. No term: ${skipped}.`,
        );
    primary.disabled = duplicate || !parsed.length || parsed.length > 10000;
  }
  check.onchange = update;
  modal
    .querySelectorAll('[name="destination"]')
    .forEach((radio) => (radio.onchange = update));
  update();
}
