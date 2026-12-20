# Import into an existing glossary

The existing CSV/XLSX import can still create a new glossary. With a glossary open, the same mapping dialog can instead review changes for that named glossary and language pair. Reading the file, mapping fields, choosing a conflict and cancelling do not write to the library. Only Apply changes the target glossary; its metadata, row order and other glossaries are preserved.

- Match terms using the same normalized key as term extraction (case, canonical Unicode and whitespace do not distinguish terms). Preserve the spelling of the existing term.
- Append unique new rows in file order. Skip repeated identical rows and rows with no effective change. Blank incoming fields never erase existing fields; file status alone never replaces local status.
- Show the current and proposed values together. Conflicts default to keeping the current row. A chosen changed translation goes back to review; a note-only edit preserves its review state. When either side has multiple plausible matches, skip ambiguous entries rather than guessing.
- Show counts for new terms, duplicates and conflicts, and additions/replacements pending application. Prevent no-op applications. Keep the active glossary languages; flag differing file header labels so the user confirms the pair explicitly.

Verify with `node --test`, `npm run build`, and `cargo test --locked --manifest-path src-tauri/Cargo.toml`. Linux native verification (requires GTK3/WebKitGTK development files, Xvfb, `dbus-run-session`, and Python 3):

```sh
npm run build
cargo build --locked --features ui-smoke --manifest-path src-tauri/Cargo.toml
bash tests/native-merge.sh
```

The smoke runs both formats using private directories, checks confirmation and cancellation in the native WebView, and reads back the SQLite rows. No schema change, new dependency, AI integration, auto-updater or release publication in this feature.
