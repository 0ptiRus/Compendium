import { Channel, invoke } from "@tauri-apps/api/core";
import { extractor } from "./extract.js";
const storage = "compendium.ai.v1";
const providers = ["codex", "openai", "compatible"];
let prefs = {
  provider: "codex",
  base: "http://127.0.0.1:1234/v1",
  openai: "gpt-4.1-mini",
  compatible: "",
};
try {
  const p = JSON.parse(localStorage.getItem(storage));
  if (providers.includes(p?.provider)) {
    for (const field of Object.keys(prefs)) {
      if (typeof p[field] === "string") prefs[field] = p[field];
    }
  }
} catch {}
// Never put credentials into SQLite, Web Storage or a URL.
const secrets = new Map();
const identity = (c) =>
  c.provider === "compatible" ? c.base.trim() : c.provider;
const languageNames = new Intl.DisplayNames(["en"], {
  type: "language",
  fallback: "none",
});
function languageName(value) {
  try {
    return languageNames.of(value.trim()) || value;
  } catch {
    return value;
  }
}
export function assistant({
  book,
  t,
  esc,
  popup,
  notice,
  settingsOnly,
  extracting = false,
  applied,
}) {
  const dlg = document.createElement("dialog");
  dlg.className = "assistant";
  dlg.setAttribute("aria-labelledby", "ai-title");
  document.body.append(dlg);
  let working = { ...prefs },
    results = [],
    stopped = false,
    connecting = false,
    revision = 0;
  const todo = (book?.rows ?? [])
    .filter((row) => row[0].trim() && !row[1].trim() && row[3] !== 1)
    .map((row) => ({ row, term: row[0] }));
  const names = [
    "ChatGPT",
    "OpenAI API",
    t("Совместимый с OpenAI", "OpenAI compatible"),
  ];
  const $ = (s) => dlg.querySelector(s);
  function close() {
    $(".pop")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    stopped = true;
    if (connecting) void invoke("chatgpt_cancel").catch(() => {});
    dlg.close();
    dlg.remove();
  }
  dlg.oncancel = (e) => {
    e.preventDefault();
    if ($(".pop")) return;
    close();
  };
  function screen(title, html, action, run) {
    revision++;
    dlg.innerHTML = `<form><h2 id="ai-title">${title}</h2>${html}<div class="flex end"><button type="button" class="dismiss">${t("Отмена", "Cancel")}</button><button type="submit" class="primary">${action}</button></div></form>`;
    $(".dismiss").onclick = close;
    $("form").onsubmit = (e) => {
      e.preventDefault();
      run();
    };
    if (!dlg.open) dlg.showModal();
    $(".dismiss").focus();
  }
  function connectionConfig() {
    const provider = prefs.provider;
    return {
      provider,
      base: provider === "compatible" ? prefs.base : "",
      model: provider === "codex" ? "" : prefs[provider],
      key: secrets.get(identity(prefs)) || "",
    };
  }
  const extraction = extracting
    ? extractor({
        book,
        t,
        esc,
        dlg,
        screen,
        close,
        isClosed: () => stopped,
        providerLabel: () =>
          names[providers.indexOf(prefs.provider)] +
          (prefs.provider === "compatible" ? " · " + prefs.base : ""),
        settings: configure,
        request: (text) => {
          const config = connectionConfig();
          if (config.provider === "openai" && !config.key)
            return Promise.reject("key");
          return invoke("extract_terms", {
            config,
            passage: {
              text,
              from: languageName(book.from),
              topic: book.topic,
              locale: document.documentElement.lang,
            },
          });
        },
        apply: applied,
      })
    : null;
  function advanced() {
    const i = providers.indexOf(working.provider),
      usesKey = i > 0;
    const info = [
      t("Вход в ChatGPT через браузер.", "Sign in to ChatGPT in your browser."),
      t(
        "Используется отдельный платный API OpenAI, не подписка ChatGPT.",
        "OpenAI API usage is billed separately from ChatGPT.",
      ),
      t(
        "Адрес API до /chat/completions. HTTP разрешён только для localhost.",
        "Base URL before /chat/completions. HTTP is allowed only on localhost.",
      ),
    ][i];
    screen(
      t("Настройки ИИ", "AI settings"),
      `<label>${t("Подключение", "Connection")}<button type="button" class="border provider" aria-haspopup="menu">${names[i]} ▾</button></label><p>${info}</p>
  ${i === 2 ? `<label>Base URL<input id="base" type="url" required value="${esc(working.base)}"></label>` : ""}
  ${i ? `<label>${t("Модель", "Model")}<input id="model" required maxlength="160" value="${esc(working[working.provider])}" placeholder="${i === 2 ? "model-id" : ""}"></label>` : ""}
  ${usesKey ? `<label>${t("API-ключ · только на время сеанса", "API key · session only")}<input type="password" autocomplete="off" id="key" ${i === 1 ? "required" : ""}></label>` : ""}<div class="issue" role="alert"></div>`,
      t("Сохранить", "Save"),
      () => {
        const model = $("#model")?.value.trim();
        if (i && !model) {
          $(".issue").textContent = t("Укажите модель", "Enter a model");
          return;
        }
        if (i === 2) {
          try {
            let u = new URL($("#base").value.trim());
            if (
              u.username ||
              u.password ||
              u.search ||
              u.hash ||
              !(
                u.protocol === "https:" ||
                (u.protocol === "http:" &&
                  ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
              )
            )
              throw Error();
            working.base = u.href.replace(/\/+$/, "");
          } catch {
            $(".issue").textContent = t(
              "Проверьте адрес сервера",
              "Check the server URL",
            );
            return;
          }
        }
        if (i) working[working.provider] = model;
        if (usesKey) secrets.set(identity(working), $("#key").value.trim());
        prefs = { ...working };
        try {
          localStorage.setItem(storage, JSON.stringify(prefs));
        } catch {
          notice(
            t("Настройки действуют до выхода", "Settings are session-only"),
          );
        }
        if (!settingsOnly) confirm();
        else if (prefs.provider === "codex") configure();
        else {
          close();
          notice(t("Настройки ИИ сохранены", "AI preferences saved"));
        }
      },
    );
    if (usesKey) $("#key").value = secrets.get(identity(working)) || "";
    if (i === 2)
      $("#base").oninput = () => {
        $("#key").value = "";
      };
    $(".provider").onclick = () =>
      popup(
        $(".provider"),
        names.map((n) => ["spark", n]),
        i,
        (k) => {
          if (i) working[working.provider] = $("#model").value.trim();
          working.provider = providers[k];
          advanced();
        },
      );
  }
  function accountError(code) {
    return (
      {
        download: t(
          "Не удалось загрузить компонент. Проверь интернет и доступ к GitHub, затем повтори попытку.",
          "The download failed. Check your internet connection and access to GitHub, then try again.",
        ),
        integrity: t(
          "Проверка загрузки не прошла. Файл не был запущен.",
          "The download could not be verified and was not run.",
        ),
        unsupported: t(
          "Вход через браузер пока недоступен на этой платформе.",
          "Browser sign-in is not supported on this platform yet.",
        ),
        browser: t(
          "Не удалось открыть браузер по умолчанию.",
          "Could not open your default browser.",
        ),
        login_timeout: t(
          "Время входа истекло. Начни вход заново.",
          "Sign-in timed out. Start again.",
        ),
        storage: t(
          "Не удалось записать файлы подключения. Проверь свободное место и права доступа.",
          "Could not save connection files. Check free space and permissions.",
        ),
        busy: t(
          "Вход уже выполняется. Дождись завершения или отмени его.",
          "Sign-in is already in progress. Wait for it to finish or cancel it.",
        ),
      }[code] ||
      t(
        "Не удалось подтвердить вход. Попробуй подключиться снова.",
        "Could not confirm sign-in. Try connecting again.",
      )
    );
  }
  async function connect() {
    connecting = true;
    const phase = new Channel();
    phase.onmessage = (step) => {
      if (stopped) return;
      $(".account-status").textContent =
        {
          starting: t("Открываем браузер…", "Opening your browser…"),
          download: t(
            "Загружаем компонент подключения (около 100 МБ)…",
            "Downloading the connection component (about 100 MB)…",
          ),
          browser: t(
            "Заверши вход в браузере и вернись сюда. Пароль вводится только на странице OpenAI.",
            "Finish signing in in your browser and return here. Enter your password only on the OpenAI page.",
          ),
        }[step] || "";
    };
    screen(
      t("Вход в ChatGPT", "ChatGPT sign-in"),
      `<p class="account-status" role="status">${t("Подключаем ChatGPT…", "Connecting to ChatGPT…")}</p>`,
      t("Отменить вход", "Cancel sign-in"),
      close,
    );
    $(".dismiss").remove();
    $(".primary").focus();
    let error = "";
    try {
      await invoke("chatgpt_connect", { phase });
    } catch (e) {
      error = String(e);
    } finally {
      connecting = false;
    }
    if (stopped) return;
    if (error || settingsOnly)
      showAccount(error ? "signed_out" : "connected", error);
    else showConfirmation();
  }
  function showAccount(status, error = "") {
    const ready = status === "connected",
      pending = status === "connecting";
    screen(
      t("ChatGPT", "ChatGPT"),
      `<p>${
        ready
          ? t(
              "Аккаунт подключён. Переводы используют лимит ChatGPT.",
              "Account connected. Translation uses your ChatGPT usage limits.",
            )
          : pending
            ? t(
                "Открой окно браузера, чтобы завершить вход, или проверь состояние ещё раз.",
                "Finish signing in in your browser, or check the connection again.",
              )
            : t(
                "Войди через браузер. Ничего устанавливать вручную не нужно. При первом подключении приложение загрузит около 100 МБ.",
                "Sign in in your browser. Nothing to install manually. First connection downloads about 100 MB.",
              )
      }</p>${error ? `<p class="issue" role="alert">${accountError(error)}</p>` : ""}<div class="flex"><button type="button" class="border other">${t("Другие подключения", "Other connections")}</button>${ready ? `<button type="button" class="border push signout">${t("Выйти", "Sign out")}</button>` : ""}</div>`,
      ready
        ? t("Готово", "Done")
        : pending
          ? t("Проверить", "Check again")
          : t("Войти в ChatGPT", "Sign in to ChatGPT"),
      ready
        ? () => (settingsOnly ? close() : showConfirmation())
        : pending
          ? configure
          : connect,
    );
    $(".other").onclick = advanced;
    if (ready)
      $(".signout").onclick = async () => {
        const page = revision;
        $(".signout").disabled = true;
        try {
          await invoke("chatgpt_disconnect");
          if (!stopped && revision === page) showAccount("signed_out");
        } catch (e) {
          if (!stopped && revision === page)
            showAccount("connected", String(e));
        }
      };
  }
  async function checkAccount(forTranslation) {
    screen(
      t("ChatGPT", "ChatGPT"),
      `<p role="status">${t("Проверяем подключение…", "Checking connection…")}</p>`,
      t("Подождите", "Please wait"),
      () => {},
    );
    $(".primary").disabled = true;
    const page = revision;
    try {
      const status = await invoke("chatgpt_status");
      if (stopped || revision !== page) return;
      if (status === "connected" && forTranslation) showConfirmation();
      else showAccount(status);
    } catch (e) {
      if (!stopped && revision === page) showAccount("signed_out", String(e));
    }
  }
  function configure() {
    return prefs.provider === "codex" ? checkAccount(false) : advanced();
  }
  function confirm() {
    if (extraction) return extraction.source();
    return prefs.provider === "codex" && todo.length
      ? checkAccount(true)
      : showConfirmation();
  }
  function showConfirmation() {
    if (extraction) return extraction.source();
    const p = prefs.provider,
      label = names[providers.indexOf(p)];
    screen(
      t("Заполнить с ИИ", "Fill with AI"),
      `<div class="flex ai-config"><strong>${label}</strong><button class="push border config" type="button">${t("Настроить", "Settings")}</button></div>
  <div class="muted">${p === "compatible" ? esc(prefs.base) + " · " : ""}${p === "codex" ? t("Лимит аккаунта ChatGPT", "ChatGPT plan usage") : esc(prefs[p])}</div>
  <p>${esc(book.from)} → ${esc(book.to)} · ${esc(book.topic || t("Без темы", "No subject"))}</p>
  ${
    todo.length
      ? `<b>${t("Без перевода", "Untranslated")}: ${todo.length}</b><p>${t("Будут отправлены только эти термины, языковая пара и тематика. Примечания и готовые переводы не отправляются. Результаты можно проверить перед записью.", "Only the untranslated terms, language pair and subject will be sent. Notes and existing translations stay private. Review results before saving.")}</p><div class="sample-ai">${esc(
          todo
            .slice(0, 5)
            .map((x) => x.term)
            .join(" · "),
        )}${todo.length > 5 ? " …" : ""}</div>`
      : `<p>${t("Все термины уже переведены.", "All terms already have translations.")}</p>`
  }`,
      todo.length ? t("Перевести", "Translate") : t("Готово", "Done"),
      () => (todo.length ? translate() : close()),
    );
    $(".config").onclick = configure;
  }
  function review(failure = "") {
    const count = results.length;
    const noSuggestions =
      !count && !failure
        ? t(
            "Модель не предложила переводов. Попробуйте другую модель или уточните тему глоссария.",
            "The model returned no suggestions. Try another model or refine the glossary subject.",
          )
        : "";
    screen(
      t("Проверка переводов", "Review translations"),
      `${failure ? `<p class="issue" role="alert">${esc(failure)}</p>` : noSuggestions ? `<p>${noSuggestions}</p>` : ""}<p>${t("Предложений", "Suggestions")}: ${count} / ${todo.length}</p><div class="suggestions">${results.map(({ term, value }, i) => `<label><input type="checkbox" checked aria-label="${esc(term)}"><span>${esc(term)}</span><input aria-label="${t("Перевод", "Translation")} ${i + 1}" type="text" value="${esc(value)}"></label>`).join("")}</div>${failure || noSuggestions ? `<button class="config border" type="button">${t("Настройки ИИ", "AI settings")}</button>` : ""}`,
      count
        ? t("Применить выбранные", "Apply selected")
        : t("Вернуться", "Back"),
      () => {
        if (!count) {
          confirm();
          return;
        }
        let added = 0;
        dlg.querySelectorAll(".suggestions label").forEach((el, i) => {
          const { row, term } = results[i],
            value = el.querySelector("[type=text]").value.trim();
          if (
            el.querySelector("[type=checkbox]").checked &&
            value &&
            row[0] === term &&
            !row[1].trim() &&
            row[3] !== 1 &&
            book.rows.includes(row)
          ) {
            row[1] = value;
            row[3] = 2;
            added++;
          }
        });
        close();
        if (added) applied();
        notice(
          t(
            `Добавлено: ${added} · На проверке`,
            `Added: ${added} · For review`,
          ),
        );
      },
    );
    if (failure || noSuggestions) $(".config").onclick = configure;
  }
  async function translate() {
    const config = connectionConfig();
    if (config.provider === "openai" && !config.key) return advanced();
    results = [];
    screen(
      t("Перевод терминов", "Translating terms"),
      `<p class="progress" role="status"></p><progress max="${todo.length}" value="0"></progress><p>${t("Закрытие отменит применение и следующие пакеты. Уже отправленный запрос может завершиться.", "Closing discards results and stops future batches. An in-flight request may still complete.")}</p>`,
      t("Остановить", "Stop"),
      close,
    );
    $(".dismiss").remove();
    $(".primary").focus();
    const size = 12;
    try {
      for (let i = 0; i < todo.length; i += size) {
        const slice = todo.slice(i, i + size);
        $(".progress").textContent =
          `${i + 1}–${i + slice.length} / ${todo.length}`;
        $("progress").value = i;
        const values = await invoke("translate", {
          config,
          batch: {
            from: languageName(book.from),
            to: languageName(book.to),
            topic: book.topic,
            terms: slice.map((x) => x.term),
          },
        });
        if (stopped) return;
        values.forEach((value, k) => {
          if (value) results.push({ ...slice[k], value });
        });
      }
      review();
    } catch (e) {
      if (stopped) return;
      const errors = {
        signed_out: t(
          "Войди в ChatGPT, чтобы продолжить.",
          "Sign in to ChatGPT to continue.",
        ),
        not_installed: t(
          "Подключи ChatGPT в настройках ИИ.",
          "Connect ChatGPT in AI settings.",
        ),
        missing: t(
          "Компонент ChatGPT не запускается. Попробуй подключиться снова.",
          "Could not start ChatGPT. Try connecting again.",
        ),
        codex: t(
          "ChatGPT не выполнил запрос. Проверь соединение и лимит аккаунта.",
          "ChatGPT could not complete the request. Check your connection and account usage limit.",
        ),
        network: t(
          "Нет связи с сервером. Проверьте адрес и запуск сервера.",
          "Cannot reach server. Check address and server status.",
        ),
        invalid: t(
          "Модель не вернула корректный список переводов. Попробуйте другую модель.",
          "Unexpected translation format. Try another model.",
        ),
        timeout: t(
          "Сервер не ответил за 120 секунд.",
          "No response within 120 seconds.",
        ),
        length: t("Слишком длинный термин.", "Term is too long."),
        "HTTP 401": t("Проверьте API-ключ.", "Check your API key."),
        "HTTP 404": t(
          "Проверьте адрес и название модели.",
          "Check the URL and model name.",
        ),
        "HTTP 429": t("Превышен лимит запросов.", "Rate limit exceeded."),
      };
      review(errors[String(e)] || String(e));
    }
  }
  settingsOnly ? configure() : confirm();
}
