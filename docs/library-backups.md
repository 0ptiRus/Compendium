# Library backups

Use the **Library backups** icon next to the language switcher to save a dated `*.compendium-backup.json` file or open one for restore. In Russian, the button is **Резервные копии**. Save into a local or desktop-sync folder; Compendium does not connect to a cloud account. Existing files are never overwritten. The copy includes all glossaries, translations, notes, statuses, and library settings (language, theme, active glossary). It excludes AI settings, account data, and the WebView profile. Backup files are plain text; keep them somewhere appropriate for the sensitivity of the glossary contents.

To restore, select the file and review the current and incoming counts. **Replace library** replaces the whole library, not just the current glossary. The file is validated before preview. If the library changed while reviewing, retry from a new preview. Compendium writes a restorable copy of the previous library to `backups` beside `library.sqlite3` before committing a restore. The success notice contains its full path. In Windows Portable, this folder is `data/backups` beside the executable. Recovery copies can be opened through the same dialog. There is no automatic backup or cleanup.

## Format and invariants

Keep the live SQLite database local. A v1 snapshot is a UTF-8 JSON envelope with `format` (`compendium-library`), `version` (`1`), `sha256` (checksum of the normalized, UTF-8 JSON serialization of the typed `library`), and `library`. The checksum detects accidental corruption, not authenticity. A bounded logical snapshot makes the format portable and keeps non-library data out. A live database copy could miss SQLite sidecar state and should never be synced while open.

Files are capped at 64 MiB. The native backend checks the version, checksum and library invariants, then retains the exact previewed payload in memory. Confirming doesn't reread the selected file. The existing SQLite write transaction checks the local revision and increments it instead of adopting the revision from the file. A failed recovery copy or a stale revision prevents replacement. The backup format is unchanged. Restoring a library clears the import undo journal; the journal is never included in a backup.

## Testing

Run `npm run build`, `node --test` and `cargo test --locked --manifest-path src-tauri/Cargo.toml`. On Linux, build the GTK test harness with `cargo build --locked --manifest-path src-tauri/Cargo.toml --features ui-smoke`, then run `bash tests/native-backup.sh` with Xvfb and D-Bus available. The script uses isolated synthetic profiles in both languages and opens actual GTK file choosers.
