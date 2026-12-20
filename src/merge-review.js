import { termKey } from "./extract.js";
import { applyMerge, planMerge } from "./merge.js";

const pageSize = 24;

export function reviewMerge(
  { target, file, rows, pair, skipped },
  { form, t, esc, commit },
) {
  const base = JSON.stringify(target);
  const plan = planMerge(target.rows, rows);
  const selected = new Set();
  const candidates = [...plan.conflicts, ...plan.blocked];
  const groups = {
    added: [t("Новые", "New"), plan.added],
    duplicates: [
      t("Дубли и без изменений", "Duplicates and unchanged"),
      plan.duplicates,
    ],
    conflicts: [t("Конфликты", "Conflicts"), candidates],
  };
  const mismatch = pair.some(
    (value, i) =>
      value && termKey(value) !== termKey([target.from, target.to][i]),
  );
  let group = candidates.length
    ? "conflicts"
    : plan.added.length
      ? "added"
      : "duplicates";
  let page = 0;
  const unknown = t("не указан", "not specified");
  form(
    t("Проверка обновления", "Review glossary update"),
    `<section class="merge-review">
      <p class="merge-target" id="merge-intro" tabindex="-1"><strong>${esc(target.name)}</strong> · ${esc(target.from)} → ${esc(target.to)}<br><small>${t("Файл", "File")}: ${esc(file)}</small></p>
      ${mismatch ? `<label class="merge-warning"><input type="checkbox" id="merge-confirm-pair"> <span>${t("В заголовках указана другая языковая пара:", "The column headers indicate a different language pair:")} <strong>${esc(pair[0] || unknown)} → ${esc(pair[1] || unknown)}</strong>. ${t("Подтверждаю импорт в выбранную языковую пару.", "I confirm the import into the selected language pair.")}</span></label>` : ""}
      <p>${t("Новые термины будут добавлены. В конфликтах сохранится текущая запись, если не выбрать другую.", "New terms will be added. In a conflict, the current entry is kept unless you choose otherwise.")}</p>
      <div class="merge-groups" role="group" aria-label="${t("Категории строк", "Row groups")}">
        ${Object.entries(groups)
          .map(
            ([kind, [label, items]]) =>
              `<button type="button" class="border" data-merge-kind="${kind}" aria-pressed="false" aria-controls="merge-list">${label} <strong>${items.length}</strong></button>`,
          )
          .join("")}
      </div>
      <div class="merge-list" id="merge-list" tabindex="0" role="region" aria-label="${t("Строки для проверки", "Rows to review")}"></div>
      <div class="merge-pages flex" hidden>
        <button type="button" class="border merge-prev">${t("Назад", "Previous")}</button><span class="merge-page" aria-live="polite"></span><button type="button" class="border merge-next">${t("Далее", "Next")}</button>
      </div>
      <p class="merge-count" role="status"></p>
    </section>`,
    t("Применить изменения", "Apply changes"),
    () => {
      if (!canApply()) return;
      commit({
        target,
        base,
        rows: applyMerge(target.rows, plan, selected),
        added: plan.added.length,
        replaced: selected.size,
      });
    },
  );
  const modal = document.querySelector("#modal");
  const $ = (s) => modal.querySelector(s);
  const list = $(".merge-list");
  const pairCheck = $("#merge-confirm-pair");
  const groupButtons = [...modal.querySelectorAll("[data-merge-kind]")];
  const canApply = () =>
    (!pairCheck || pairCheck.checked) &&
    (plan.added.length > 0 || selected.size > 0);
  const record = (row) =>
    `<span>${esc(row[1] || "—")}</span>${row[2] ? `<small>${esc(row[2])}</small>` : ""}`;
  const status = (row) =>
    [
      t("Без перевода", "Untranslated"),
      t("Проверено", "Reviewed"),
      t("На проверке", "For review"),
    ][row[3]];
  const item = (entry) => {
    if (group !== "conflicts")
      return `<li><strong>${esc(entry[0])}</strong> · ${record(entry)}</li>`;
    if (entry.reason) {
      const message =
        entry.reason === "file"
          ? t(
              "В файле несколько вариантов. Термин пропущен.",
              "Several versions in the file. This term is skipped.",
            )
          : t(
              "В глоссарии несколько совпадений. Термин пропущен.",
              "Several matches in the glossary. This term is skipped.",
            );
      return `<li><strong>${esc(entry.term)}</strong><small>${message}</small></li>`;
    }
    const { before, after, index } = entry;
    return `<li class="merge-conflict"><strong>${esc(before[0])}</strong>
      <div class="merge-values"><div><small>${t("Сейчас", "Current")} · ${status(before)}</small>${record(before)}</div><div><small>${t("После замены", "After replacement")} · ${status(after)}</small>${record(after)}</div></div>
      <label><input type="checkbox" data-merge-index="${index}" aria-label="${t("Принять изменение", "Accept this change")}: ${esc(before[0])}" ${selected.has(index) ? "checked" : ""}> ${t("Принять изменение", "Accept this change")}</label>
    </li>`;
  };
  function updateSummary() {
    $(".merge-count").textContent = t(
      `К применению: новых — ${plan.added.length}, замен — ${selected.size}${skipped ? `. Без термина: ${skipped}` : ""}.`,
      `To apply: ${plan.added.length} new, ${selected.size} replacements${skipped ? `. No term: ${skipped}` : ""}.`,
    );
    $(".primary").disabled = !canApply();
  }
  function showPage() {
    const entries = groups[group][1];
    const pages = Math.ceil(entries.length / pageSize);
    groupButtons.forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.mergeKind === group)),
    );
    list.innerHTML = entries.length
      ? `<ul>${entries
          .slice(page * pageSize, (page + 1) * pageSize)
          .map(item)
          .join("")}</ul>`
      : `<p>${t("В этой категории нет строк.", "No rows in this group.")}</p>`;
    list.scrollTop = 0;
    $(".merge-pages").hidden = pages <= 1;
    $(".merge-prev").disabled = !page;
    $(".merge-next").disabled = page + 1 >= pages;
    $(".merge-page").textContent = `${page + 1} / ${pages}`;
  }
  groupButtons.forEach((button) => {
    button.onclick = () => {
      group = button.dataset.mergeKind;
      page = 0;
      showPage();
    };
  });
  $(".merge-prev").onclick = () => {
    page--;
    showPage();
  };
  $(".merge-next").onclick = () => {
    page++;
    showPage();
  };
  list.onchange = ({ target: input }) => {
    if (!input.matches("[data-merge-index]")) return;
    const index = Number(input.dataset.mergeIndex);
    if (input.checked) selected.add(index);
    else selected.delete(index);
    updateSummary();
  };
  if (pairCheck) pairCheck.onchange = updateSummary;
  showPage();
  updateSummary();
  $("#merge-intro").focus();
}
