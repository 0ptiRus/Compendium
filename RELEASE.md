# Проверка сборки Compendium

## Команды разработчика

Используйте Node.js 24 LTS и Rust stable. `npm ci` и `--locked` обязательны для локальной сборки и CI. Системные зависимости Linux перечислены в README. Windows нужен Visual Studio Build Tools с C++ и Windows SDK (целевой Rust toolchain `x86_64-pc-windows-msvc`).

```sh
npm ci
npm audit --audit-level=high
node --test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Соберите пакет в подходящем окружении. Для Fedora:

```sh
npm run tauri build -- --bundles rpm -- --locked
```

На Windows x64, из среды MSVC:

```powershell
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS = '-C target-feature=+crt-static'
npm run tauri build -- --bundles nsis --target x86_64-pc-windows-msvc -- --locked
Remove-Item Env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS
```

На Debian 12 amd64 с теми же зависимостями Tauri, что в Actions, соберите `.deb`:

```sh
npm run tauri build -- --bundles deb -- --locked
bash .github/scripts/build-appimage.sh src-tauri/target/release/bundle/deb/Compendium_1.4.0_amd64.deb ./Compendium_1.4.0_amd64.AppImage
```

Отдельно, на Windows x64, портативный файл без установщика (статический MSVC CRT):

```powershell
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS = '-C target-feature=+crt-static'
npm run tauri build -- --no-bundle --features portable --target x86_64-pc-windows-msvc -- --locked
Remove-Item Env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS
Copy-Item src-tauri/target/x86_64-pc-windows-msvc/release/compendium.exe Compendium_1.4.0_x64-portable.exe
```

Не передавайте `--features portable` для NSIS. Проверьте запуск `.exe` из папки с пробелами и из другого рабочего каталога, переместите папку целиком и убедитесь, что `data/library.sqlite3` сохранилась и глоссарий отображается. WebView2 остаётся системной зависимостью.

Установщики появляются в `src-tauri/target/.../release/bundle`. Для Debian-пакета используйте Debian 12; для проверки CI используется Ubuntu 24.04. Не считайте сборки Fedora совместимыми со старыми Linux. Workflow **Desktop packages** собирает и проверяет Windows-варианты на Windows и загружает артефакты только в запуск Actions; он не подписывает пакеты и не публикует релизы.

Windows-сборке с динамическим MSVC CRT нужен [Microsoft Visual C++ Redistributable x64](https://aka.ms/vc14/vc_redist.x64.exe), если он ещё не установлен. Это отдельная зависимость от WebView2. Проверяйте состав пакета и реальный запуск отдельно: успешная кросс-сборка не подтверждает работу WebView2 на Windows.

Не обновляйте `tauri-build` и `tauri-codegen` независимо от `tauri` и `tauri-macros`. Ветку Tauri 2.11 собираем с `tauri-build`, `tauri-codegen` и `tauri-macros` 2.6.3: более новый генератор использует Windows API иконок, которых в Tauri 2.11 нет.

## Перед распространением

1. Запустить сборку на обеих целевых платформах. Проверить установку, запуск и выход на чистой учётной записи, открытие из меню приложений, удаление приложения без потери библиотеки. Windows: отдельная проверка новой системы без WebView2 и повторной установки с готовым WebView2.
2. Создать глоссарий и добавить термины. Перезапустить приложение и убедиться, что изменения сохранены. Проверить RU/EN, обе темы, CSV/XLSX в обе стороны и открытие DOCX; базовые функции должны работать без сети.
3. Проверить вход через браузер, отмену, выход и повторный вход. Прогнать «Термины из текста» и «Заполнить с ИИ» на вымышленном тексте. До подтверждения база не меняется.
4. Проверить сохранение бэкапа, отмену предпросмотра, восстановление и содержимое страховочной копии в `backups`. Проверить обновление на копии заполненной библиотеки 1.2.0: SQLite добавляет служебные таблицы, но не изменяет существующие пользовательские строки. Проверить откат импорта после перезапуска и его недоступность после правки затронутого глоссария.
5. Перед публичным релизом согласовать лицензию, репозиторий и статус подписи, собрать установщики из одного коммита, проверить контрольные суммы и задокументировать платформенные ограничения. Тесты под Wine не заменяют запуск на Windows.
