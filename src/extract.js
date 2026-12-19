const limit = 24000;
const size = (text) => Array.from(text).length;
export const termKey = (term) =>
  term.trim().normalize("NFC").replace(/\s+/gu, " ").toLowerCase();

// The source and evidence live only in this dialog; apply receives terms and an optional subject.
export function extractor({
  book,
  t,
  esc,
  dlg,
  screen,
  close,
  isClosed,
  providerLabel,
  settings,
  request,
  apply,
}) {
  const $ = (s) => dlg.querySelector(s);
  const title = t("Термины из текста", "Extract terms");
  let text = "",
    filename = "";

  function source(error = "") {
    screen(
      title,
      `<div class="flex ai-config"><strong>${esc(providerLabel())}</strong><button type="button" class="push border config">${t("Настроить", "Settings")}</button></div>
      <p>${t("Будут отправлены текст, исходный язык и тема глоссария выбранному провайдеру. Не отправляйте конфиденциальный текст в облако.", "The text, source language and glossary subject will be sent to the selected provider. Do not send confidential text to a cloud provider.")}</p>
      <label>${t("Исходный текст", "Source text")}<textarea class="extract-source" rows="9" spellcheck="false" required placeholder="${t("Вставьте фрагмент статьи или документа…", "Paste an excerpt from an article or document…")}">${esc(text)}</textarea></label>
      <div class="flex extract-controls"><button type="button" class="border open-text">${t("Открыть TXT", "Open TXT")}</button><input type="file" accept=".txt,text/plain" class="extract-file" hidden><small class="file-name muted">${esc(filename)}</small><small class="push muted text-size"></small></div>
      <p class="issue" role="alert" ${error ? "" : "hidden"}>${esc(error)}</p>`,
      t("Найти термины", "Find terms"),
      analyze,
    );
    const area = $(".extract-source");
    const sizeLabel = $(".text-size");
    const update = () => {
      const count = size(area.value);
      sizeLabel.textContent = `${count.toLocaleString()} / ${limit.toLocaleString()}`;
      sizeLabel.classList.toggle("issue", count > limit);
      $(".primary").disabled =
        count > limit || !/[\p{L}\p{N}]/u.test(area.value);
    };
    function errorMessage(message) {
      const issue = $(".issue[role=alert]");
      issue.textContent = message;
      issue.hidden = !message;
    }
    update();
    area.oninput = () => {
      text = area.value;
      errorMessage("");
      update();
    };
    $(".config").onclick = settings;
    const file = $(".extract-file");
    $(".open-text").onclick = () => file.click();
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      file.value = "";
      if (!/\.txt$/i.test(chosen.name)) {
        errorMessage(
          t(
            "Выберите текстовый файл .txt в UTF-8.",
            "Choose a UTF-8 .txt file.",
          ),
        );
        return;
      }
      if (chosen.size > limit * 4 + 3) {
        errorMessage(
          t(
            "Файл слишком большой. Вставьте фрагмент текста.",
            "This file is too large. Paste a shorter excerpt.",
          ),
        );
        return;
      }
      try {
        const value = new TextDecoder("utf-8", { fatal: true }).decode(
          await chosen.arrayBuffer(),
        );
        if (!area.isConnected) return;
        if (size(value) > limit || value.includes("\0")) {
          errorMessage(
            t(
              "Нужен обычный текст, не более 24 000 символов.",
              "Use plain text with no more than 24,000 characters.",
            ),
          );
          return;
        }
        area.value = text = value;
        filename = chosen.name;
        $(".file-name").textContent = filename;
        errorMessage("");
        update();
        area.focus();
      } catch {
        if (area.isConnected)
          errorMessage(
            t(
              "Не удалось прочитать файл как UTF-8.",
              "The file could not be read as UTF-8.",
            ),
          );
      }
    };
  }

  async function analyze() {
    text = $(".extract-source").value;
    if (size(text) > limit || !/[\p{L}\p{N}]/u.test(text)) return;
    screen(
      title,
      `<p role="status">${t("Ищем термины и проверяем их по исходному тексту…", "Finding terms and checking them against the source…")}</p><progress aria-label="${t("Поиск терминов", "Term extraction")}"></progress><p>${t("Отмена не добавит ничего в глоссарий. Уже отправленный запрос может завершиться.", "Canceling won’t add anything to the glossary. An in-flight request may still complete.")}</p>`,
      t("Остановить", "Stop"),
      close,
    );
    $(".dismiss").remove();
    $(".primary").focus();
    try {
      const result = await request(text);
      if (!isClosed()) review(result);
    } catch (e) {
      if (isClosed()) return;
      if (["not_installed", "signed_out", "key"].includes(String(e))) {
        settings();
        return;
      }
      const errors = {
        invalid: t(
          "Модель вернула ответ не в ожидаемом формате. Попробуйте ещё раз или смените подключение.",
          "The model returned an unexpected format. Try again or change the connection.",
        ),
        timeout: t(
          "Провайдер не ответил вовремя. Попробуйте более короткий фрагмент.",
          "The provider did not respond in time. Try a shorter passage.",
        ),
        network: t(
          "Нет связи с провайдером. Проверьте подключение.",
          "Cannot reach the provider. Check the connection.",
        ),
        length: t(
          "Проверьте размер текста и название темы.",
          "Check the text length and glossary subject.",
        ),
        "HTTP 429": t(
          "Достигнут лимит запросов. Попробуйте позже.",
          "Usage limit reached. Try again later.",
        ),
      };
      source(
        errors[String(e)] ??
          t(
            "Не удалось получить термины. Проверьте настройки ИИ или попробуйте ещё раз.",
            "Could not extract terms. Check AI settings or try again.",
          ),
      );
    }
  }

  function review(result) {
    const present = new Set(book.rows.map((row) => termKey(row[0])));
    const candidates = result.terms.filter(
      (row) => !present.has(termKey(row.term)),
    );
    const skipped = result.terms.length - candidates.length;
    const topic = result.topic;
    const eligibleTopic = topic && !book.topic.trim();
    screen(
      t("Найденные термины", "Extracted terms"),
      `${
        topic
          ? eligibleTopic
            ? `<label class="extract-topic"><input type="checkbox" class="use-topic"><span>${t("Заполнить пустую тему глоссария:", "Set the empty glossary subject to:")} <strong>${esc(topic)}</strong></span></label>`
            : `<p>${t("Предложенная тема:", "Suggested subject:")} <strong>${esc(topic)}</strong></p>`
          : ""
      }
      <p>${candidates.length ? t("Отметьте, что добавить. Фрагменты показаны для проверки и не сохраняются.", "Select what to add. Excerpts are for review and won’t be saved.") : t("Новых терминов в этом фрагменте не найдено.", "No new terms were found in this excerpt.")}${skipped ? ` ${t("Уже в глоссарии:", "Already in the glossary:")} ${skipped}.` : ""}</p>
      <div class="suggestions">${candidates.map(({ term, context }, i) => `<div class="extract-candidate"><input type="checkbox" checked aria-label="${esc(term)}"><input type="text" maxlength="140" aria-label="${t("Термин", "Term")} ${i + 1}" value="${esc(term)}"><small>${esc(context)}</small></div>`).join("")}</div>
      ${candidates.length ? `<button type="button" class="border back-text">${t("Изменить текст", "Edit text")}</button>` : ""}`,
      candidates.length
        ? t("Добавить выбранные", "Add selected")
        : t("Вернуться к тексту", "Back to text"),
      () => {
        if (!candidates.length) return source();
        const terms = selected();
        if (!terms.length) return;
        const suggestedSubject = $(".use-topic")?.checked ? topic : "";
        close();
        apply(terms, suggestedSubject);
      },
    );
    if (!candidates.length) return;
    $(".back-text").onclick = () => source();
    $(".suggestions").oninput = () => {
      $(".primary").disabled = !selected().length;
    };
    function selected() {
      const seen = new Set(present);
      return [...dlg.querySelectorAll(".extract-candidate")].flatMap((row) => {
        const term = row
          .querySelector("[type=text]")
          .value.trim()
          .replace(/\s+/gu, " ");
        const key = termKey(term);
        if (
          !row.querySelector("[type=checkbox]").checked ||
          !key ||
          seen.has(key)
        )
          return [];
        seen.add(key);
        return [term];
      });
    }
  }

  return { source };
}
