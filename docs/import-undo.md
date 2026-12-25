# Undo last import

After a successful CSV or XLSX import, choose **Undo last import** below **Import CSV / Excel** and review the confirmation. The action removes a glossary created by the import, or removes the rows added by a merge and restores the previous values and review status of replaced rows. Other glossaries and settings are unaffected. The source file is not needed.

Only the most recent committed, non-empty import can be undone. The action survives restarts. Reviewing and cancelling an import do not replace it; undo consumes it. The button appears and is enabled only while undo is available. It is hidden when there is no undo, while edits are saving, or when the affected glossary has been edited or deleted. Compendium does not erase later work or roll back part of the import. Open **Library backups** via the icon next to the language switcher. Restoring a whole-library backup clears the undo state, and backups do not contain the undo journal. Editing the database in an older Compendium version also invalidates the journal, because it cannot preserve glossary identity.

## Verification

```sh
npm run build
node --test
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --features ui-smoke --manifest-path src-tauri/Cargo.toml
bash tests/native-import-undo.sh
bash tests/native-merge.sh
bash tests/native-backup.sh
```

The Linux smoke cases use disposable SQLite profiles under Xvfb. They test CSV merge, XLSX creation, undo after a restart, RU/EN labels, cancellation and blocking after an edit, with direct SQLite assertions. Store tests additionally cover revision races, identity changes, atomic failure, and prior-schema writes. The existing backup schema and dependencies are unchanged.
