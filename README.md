# Compendium

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) · [Download the latest release](https://github.com/0ptiRus/Compendium/releases/latest)

Compendium is a desktop glossary editor for translators on Windows and Linux. Create bilingual glossaries, import existing terminology, and track which translations still need review. The editor works offline and does not require an account.

## Features

- Keep a glossary per project. Each entry has a term, a translation, a note, and a review status.
- Use `Ctrl+K` to search the whole library or `Ctrl+F` to search the open glossary. Open **Keyboard shortcuts** beside the save status, or see the [shortcut reference](docs/keyboard-shortcuts.md).
- Search and filter entries. Resize columns with the mouse or keyboard; double-click a column divider to restore equal widths.
- Switch between English and Russian, and between light and dark themes. The glossary language pair is independent of the interface: use full names such as `German → French` or codes such as `DE → FR`.
- The library starts empty. Create a glossary or import an existing one.

## Downloads

Choose an x64 build from [GitHub Releases](https://github.com/0ptiRus/Compendium/releases/latest).

| Platform | File to download |
| --- | --- |
| Windows | `*-setup.exe` for a regular installation or `*-portable.exe` to run without installing Compendium |
| Debian / Ubuntu | `.deb` |
| Fedora | `.rpm` |
| Linux | `.AppImage` |

## Installation

- **Windows:** run the installer or open the portable executable from a writable folder. Portable requires the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
- **Debian / Ubuntu:** `sudo apt install ./Compendium_1.4.0_amd64.deb`.
- **Fedora:** `sudo dnf install ./Compendium-1.4.0-1.x86_64.rpm`.
- **AppImage:** run `chmod +x Compendium_1.4.0_amd64.AppImage`, then open the file. The AppImage uses your system's GTK 3 and WebKitGTK 4.1.

Builds are unsigned, so Windows may show a SmartScreen warning. Each release includes a `SHA256SUMS.txt` file.

## Updates

Close Compendium first. On Windows, run the new installer over the existing installation under the same user account. For Portable, replace only the `.exe` and leave `data` beside it. On Linux, install the new package with `apt` or `dnf`, or replace the AppImage. There is no automatic updater yet.

## Import and export

| Action | Formats | What happens |
| --- | --- | --- |
| Import | CSV (UTF-8), XLSX | Map the columns, then create a new glossary or update the open one. |
| Export | CSV, XLSX, DOCX | Export the selected glossary, including entries hidden by the current filter. |

CSV supports commas, semicolons, and tabs. XLSX import reads values from the first sheet. Imports are limited to 10 MB, 10,000 entries, and 32 columns. Rows without a term are skipped. When creating a new glossary, duplicates in the file are kept.

When updating a glossary, review new entries, duplicates and unchanged entries, and conflicts. The current entry is kept unless you explicitly accept a change. Blank cells do not erase data, and ambiguous matches are skipped. A changed translation is marked for review.

**Undo last import** appears below Import only when undo is available. It survives a restart but never overwrites later edits to the affected glossary. See [Import undo](docs/import-undo.md).

## AI assistance

- **Extract terms:** paste an excerpt or open a UTF-8 `.txt` file (up to 24,000 characters). Review suggested terms against excerpts from the source and choose which ones to add. The source text and excerpts are not stored in the glossary database.
- **Fill with AI:** get suggestions for untranslated entries using the glossary's language pair. Edit the proposals or apply only the ones you select. Existing translations are left alone.

## AI connections

- **ChatGPT:** sign in to OpenAI in your browser. You don't need a terminal or API key. On the first connection, Compendium downloads the official [OpenAI component](https://github.com/openai/codex) (about 100 MB). Signing in does not affect other apps' sessions.
- **Other connections:** use the OpenAI API or a compatible API, such as LM Studio. OpenAI API usage is billed separately from ChatGPT. Remote endpoints require HTTPS; plain HTTP is allowed only on loopback addresses.

## What AI providers receive

A cloud provider receives only the data for the operation you run: an excerpt, source language, and subject for term extraction, or the terms, language pair, and subject for translation. API keys stay in memory until the app exits. For material you cannot send to a cloud provider, use a local compatible server or translate by hand.

## Data storage

| Edition | Glossary database |
| --- | --- |
| Windows, installed | `%APPDATA%\app.compendium.glossary\library.sqlite3` |
| Windows Portable | `data\library.sqlite3` beside the `.exe` |
| Linux | `$XDG_DATA_HOME/app.compendium.glossary/library.sqlite3` (usually `~/.local/share/app.compendium.glossary/library.sqlite3`) |

The installed and portable editions do not copy each other's libraries automatically. ChatGPT sign-in stays in your user profile, not in the library.

## Library backups

Use the **Library backups** icon next to the language switcher, then choose **Save backup…**. The file includes all glossaries and library settings, but no sign-in data. To move a library to another computer, select the file with **Open backup…**. Compendium validates it and shows the glossary and entry counts before and after replacement. If you confirm, Compendium saves the previous library to `backups` beside the database before replacing it.

The file is not encrypted. You can save it into a folder synced by your cloud client; Compendium does not upload the library itself. See [Library backups](docs/library-backups.md) for details.

## Technology

Compendium uses Tauri 2, Svelte 5, TypeScript and JavaScript for the interface, and Rust with SQLite for local storage. It is designed for small glossaries: saving writes the full library in one transaction.

## Building from source

You need Node.js 24 LTS, npm, stable Rust, and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/). From the repository root, run:

```sh
npm ci
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

The executable is in `src-tauri/target/debug/`. See [RELEASE.md](RELEASE.md) for packaging and verification commands and [CHANGELOG.md](CHANGELOG.md) for release history.

## License

Compendium is licensed under the [MIT License](LICENSE). Releases include notices for third-party components. The optional OpenAI Codex component is Apache-2.0 and is not included in Compendium installers.

<details>
<summary>Описание на русском</summary>

# Compendium — редактор глоссариев

[![Лицензия: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) · [Скачать последнюю версию](https://github.com/0ptiRus/Compendium/releases/latest)

**Compendium** — настольный редактор глоссариев для переводчиков на Windows и Linux. В нём можно создавать двуязычные глоссарии, импортировать готовые списки и отмечать переводы, которые ещё нужно проверить. Редактор работает без интернета и учётной записи.

## Возможности

- Создавайте отдельные глоссарии для проектов. У каждой записи есть термин, перевод, примечание и статус.
- Ищите по всей библиотеке через `Ctrl+K` или в открытом глоссарии через `Ctrl+F`. Список сочетаний — в кнопке **«Горячие клавиши»** рядом со статусом сохранения и в [справке](docs/keyboard-shortcuts.md).
- Ищите и фильтруйте записи. Ширину столбцов можно менять мышью или клавиатурой, а двойной щелчок по границе возвращает равные размеры.
- Выбирайте русский или английский интерфейс, светлую или тёмную тему. Языки интерфейса и глоссария независимы: для пары можно указать, например, `Немецкий → Французский` или `DE → FR`.
- При первом запуске библиотека пуста. Создайте глоссарий вручную или импортируйте файл.

## Загрузка

Сборки x64 доступны в разделе [Releases](https://github.com/0ptiRus/Compendium/releases/latest).

| Платформа | Что скачать |
| --- | --- |
| Windows | `*-setup.exe` для обычной установки или `*-portable.exe` для запуска без установки Compendium |
| Debian / Ubuntu | `.deb` |
| Fedora | `.rpm` |
| Linux | `.AppImage` |

## Установка

- **Windows:** запустите установщик или откройте Portable из папки с правом записи. Для Portable нужен [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
- **Debian / Ubuntu:** `sudo apt install ./Compendium_1.4.0_amd64.deb`.
- **Fedora:** `sudo dnf install ./Compendium-1.4.0-1.x86_64.rpm`.
- **AppImage:** выполните `chmod +x Compendium_1.4.0_amd64.AppImage` и откройте файл. Нужны системные GTK 3 и WebKitGTK 4.1.

Сборки не подписаны, поэтому Windows может показать предупреждение SmartScreen. Контрольные суммы прилагаются к релизу в `SHA256SUMS.txt`.

## Обновление

Закройте приложение. На Windows запустите установщик новой версии поверх старой под той же учётной записью. Для Portable замените только `.exe`, оставив папку `data` рядом. На Linux установите новый пакет через `apt` или `dnf` либо замените AppImage. Автообновления пока нет.

## Импорт и экспорт

| Операция | Форматы | Как работает |
| --- | --- | --- |
| Импорт | CSV (UTF-8), XLSX | Сопоставьте столбцы, затем создайте новый глоссарий или обновите открытый. |
| Экспорт | CSV, XLSX, DOCX | Экспортируются все записи выбранного глоссария, включая скрытые фильтром. |

CSV поддерживает запятую, точку с запятой и табуляцию. При импорте XLSX читается первый лист. Ограничения импорта: 10 МБ, 10 000 записей, 32 столбца. Строки без термина пропускаются. При создании нового глоссария дубликаты из файла сохраняются.

При обновлении загляните в категории «Новые», «Дубли и без изменений» и «Конфликты». Существующая запись сохраняется, пока вы явно не примете изменение. Пустые ячейки не стирают данные; строки с несколькими возможными соответствиями пропускаются. Изменённый перевод возвращается на проверку.

**Отменить последний импорт** появляется под кнопкой импорта, когда откат доступен. Он сохраняется после перезапуска, но не перезаписывает правки, сделанные после импорта в затронутом глоссарии. Подробнее — [откат импорта](docs/import-undo.md).

## Помощь ИИ

- **«Термины из текста»**: вставьте фрагмент или откройте UTF-8 `.txt` (до 24 000 символов). Приложение показывает предложенные термины и фрагменты источника. Вы сами выбираете, что добавить. Исходный текст и фрагменты не сохраняются в базе.
- **«Заполнить с ИИ»**: предложит переводы для незаполненных записей в направлении, заданном языками глоссария. Вы можете отредактировать предложения и применить только нужные. Готовые переводы не изменяются.

## Подключение ИИ

- **ChatGPT:** войдите на странице OpenAI в браузере. Терминал и API-ключ не нужны. При первом подключении приложение скачивает официальный [компонент OpenAI](https://github.com/openai/codex) (около 100 МБ). Вход не меняет сессии других приложений.
- **Другие подключения:** OpenAI API или совместимый API, например LM Studio. OpenAI API оплачивается отдельно от ChatGPT. Для удалённого API требуется HTTPS; обычный HTTP разрешён только на `localhost` или другом loopback-адресе.

## Что отправляется провайдеру

Облачный провайдер получает только данные выбранной операции: фрагмент текста, исходный язык и тему для извлечения терминов либо термины, языковую пару и тему для перевода. Ключи API хранятся в памяти до выхода из программы. Если материал нельзя отправлять в облако, используйте локальный совместимый сервер или переводите вручную.

## Хранение данных

| Версия | База глоссариев |
| --- | --- |
| Windows, установленная | `%APPDATA%\app.compendium.glossary\library.sqlite3` |
| Windows Portable | `data\library.sqlite3` рядом с `.exe` |
| Linux | `$XDG_DATA_HOME/app.compendium.glossary/library.sqlite3` (обычно `~/.local/share/app.compendium.glossary/library.sqlite3`) |

Установленная и портативная версии не копируют базы друг друга автоматически. Сессия ChatGPT остаётся в профиле пользователя, а не в библиотеке.

## Резервные копии

Нажмите иконку **Резервные копии** рядом с выбором языка и выберите **Сохранить копию…**. Файл содержит все глоссарии и настройки библиотеки, но не данные входа. Для переноса на другой компьютер откройте этот файл через **Открыть копию…**. Compendium проверит файл и покажет число глоссариев и записей до и после замены. Перед подтверждённой заменой старая библиотека сохраняется в `backups` рядом с базой.

Файл не зашифрован. Можно сохранить его в папку, которую синхронизирует ваш облачный клиент; Compendium сам не отправляет библиотеку в облако. Подробнее — [Library backups](docs/library-backups.md).

## Технологии

Tauri 2, Svelte 5, TypeScript и JavaScript для интерфейса, Rust и SQLite для локальных данных. Приложение рассчитано на небольшие глоссарии: при сохранении база записывает библиотеку целиком.

## Сборка из исходников

Нужны Node.js 24 LTS, npm, стабильный Rust и [системные зависимости Tauri](https://v2.tauri.app/start/prerequisites/). Из корня репозитория выполните:

```sh
npm ci
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

Бинарник появится в `src-tauri/target/debug/`. Упаковка и проверки описаны в [RELEASE.md](RELEASE.md), история изменений — в [CHANGELOG.md](CHANGELOG.md).

## Лицензия

Код Compendium распространяется по [лицензии MIT](LICENSE). Уведомления о лицензиях сторонних компонентов прилагаются к релизу. Загружаемый компонент OpenAI Codex распространяется по Apache-2.0 и не входит в установщики Compendium.

</details>
