use crate::storage::{Book, Entry, Library, Store};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct EditorState {
    library: Library,
    keys: Vec<String>,
    undo: UndoStatus,
}

#[derive(Serialize)]
pub struct Saved {
    revision: i64,
    undo: UndoStatus,
}

#[derive(Debug, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum UndoStatus {
    None,
    Blocked,
    Available { operation: i64, revision: i64, name: String, created: bool, added: usize, replaced: usize },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ImportAction {
    Create { book: Book },
    Merge { target: String, rows: Vec<Entry> },
}

#[derive(Serialize, Deserialize)]
struct Journal {
    operation: i64,
    target: String,
    previous: Option<Book>,
    added: usize,
    replaced: usize,
    blocked: bool,
}

type Result<T> = std::result::Result<T, &'static str>;
trait DbResult<T> {
    fn db(self) -> Result<T>;
}
impl<T, E> DbResult<T> for std::result::Result<T, E> {
    fn db(self) -> Result<T> { self.map_err(|_| "database") }
}

pub fn ensure_tables(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("BEGIN;
        CREATE TABLE IF NOT EXISTS import_identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL, keys_json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS import_undo(singleton INTEGER PRIMARY KEY CHECK(singleton=1), journal_json TEXT NOT NULL);
        COMMIT;")
}

fn new_key(tx: &Transaction<'_>) -> Result<String> {
    tx.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0)).db()
}
fn valid_keys(keys: &[String], len: usize) -> bool {
    use std::collections::HashSet;
    let mut seen = HashSet::new();
    keys.len() == len && keys.iter().all(|key| key.len() == 32
        && key.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && seen.insert(key))
}
fn read_keys(tx: &Transaction<'_>, library: &Library) -> Result<Option<Vec<String>>> {
    let value: Option<String> = tx.query_row("SELECT keys_json FROM import_identity WHERE singleton=1 AND revision=?", [library.revision], |r| r.get(0)).optional().db()?;
    value.map(|value| {
        let keys: Vec<String> = serde_json::from_str(&value).db()?;
        if valid_keys(&keys, library.books.len()) { Ok(keys) } else { Err("database") }
    }).transpose()
}
fn write_keys(tx: &Transaction<'_>, library: &Library, keys: &[String]) -> Result<()> {
    if !valid_keys(keys, library.books.len()) { return Err("invalid"); }
    tx.execute("INSERT OR REPLACE INTO import_identity VALUES(1,?,?)", params![library.revision, serde_json::to_string(keys).db()?]).db()?;
    Ok(())
}
fn keys_or_initialize(tx: &Transaction<'_>, library: &Library) -> Result<Vec<String>> {
    if let Some(keys) = read_keys(tx, library)? { return Ok(keys); }
    // An older version can still write the library, but cannot preserve identity.
    let keys = (0..library.books.len()).map(|_| new_key(tx)).collect::<Result<Vec<_>>>()?;
    clear_journal(tx)?;
    write_keys(tx, library, &keys)?;
    Ok(keys)
}
fn read_journal(tx: &Transaction<'_>) -> Result<Option<Journal>> {
    let value: Option<String> = tx.query_row("SELECT journal_json FROM import_undo WHERE singleton=1", [], |r| r.get(0)).optional().db()?;
    value.map(|s| serde_json::from_str(&s).db()).transpose()
}
fn write_journal(tx: &Transaction<'_>, journal: &Journal) -> Result<()> {
    tx.execute("INSERT OR REPLACE INTO import_undo VALUES(1,?)", [serde_json::to_string(journal).db()?]).db()?;
    Ok(())
}
fn clear_journal(tx: &Transaction<'_>) -> Result<()> {
    tx.execute("DELETE FROM import_undo", []).db()?;
    Ok(())
}
fn locate(keys: &[String], key: &str) -> Option<usize> {
    keys.iter().position(|k| k == key)
}
fn undo_status(library: &Library, keys: &[String], journal: Option<&Journal>) -> UndoStatus {
    let Some(j) = journal else { return UndoStatus::None; };
    let Some(i) = locate(keys, &j.target).filter(|_| !j.blocked) else { return UndoStatus::Blocked; };
    UndoStatus::Available {operation: j.operation, revision: library.revision, name: library.books[i].name.clone(), created: j.previous.is_none(), added: j.added, replaced: j.replaced}
}
fn current(tx: &Transaction<'_>, revision: i64) -> Result<Library> {
    Store::read_library(tx).db()?.filter(|lib| lib.revision == revision).ok_or("stale")
}
fn persist(tx: &Transaction<'_>, library: &mut Library, keys: &[String]) -> Result<()> {
    if !library.valid_snapshot() { return Err("invalid"); }
    library.revision = Store::write_library(tx, library).db()?;
    write_keys(tx, library, keys)
}

impl Store {
    pub fn load_editor(&mut self) -> Result<Option<EditorState>> {
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate).db()?;
        let Some(library) = Store::read_library(&tx).db()? else { return Ok(None); };
        let keys = keys_or_initialize(&tx, &library)?;
        let undo = undo_status(&library, &keys, read_journal(&tx)?.as_ref());
        tx.commit().db()?;
        Ok(Some(EditorState {library, keys, undo}))
    }
    pub fn save_editor(&mut self, library: &mut Library, keys: Vec<String>) -> Result<UndoStatus> {
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate).db()?;
        let old = Store::read_library(&tx).db()?;
        if old.as_ref().map_or(0, |lib| lib.revision) != library.revision { return Err("stale"); }
        if !valid_keys(&keys, library.books.len()) { return Err("invalid"); }
        let mut journal = None;
        if let Some(old) = &old {
            if let Some(old_keys) = read_keys(&tx, old)? {
                journal = read_journal(&tx)?;
                if let Some(j) = journal.as_mut().filter(|j| !j.blocked) {
                    let before = locate(&old_keys, &j.target).map(|i| &old.books[i]);
                    let after = locate(&keys, &j.target).map(|i| &library.books[i]);
                    if before.is_none() || before != after {
                        j.blocked = true;
                        j.previous = None;
                        write_journal(&tx, j)?;
                    }
                }
            } else {
                clear_journal(&tx)?;
            }
        }
        persist(&tx, library, &keys)?;
        let undo = undo_status(library, &keys, journal.as_ref());
        tx.commit().db()?;
        Ok(undo)
    }
    pub fn apply_import(&mut self, revision: i64, action: ImportAction) -> Result<EditorState> {
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate).db()?;
        let mut library = current(&tx, revision)?;
        let mut keys = keys_or_initialize(&tx, &library)?;
        let (target, previous, added, replaced) = match action {
            ImportAction::Create { book } => {
                if book.rows.is_empty() { return Err("no_change"); }
                let target = new_key(&tx)?;
                let added = book.rows.len();
                library.id = library.books.len();
                library.books.push(book);
                keys.push(target.clone());
                (target, None, added, 0)
            }
            ImportAction::Merge { target, rows } => {
                let i = locate(&keys, &target).ok_or("stale")?;
                let book = &mut library.books[i];
                let added = rows.len().checked_sub(book.rows.len()).ok_or("invalid")?;
                if book.rows.iter().zip(&rows).any(|(before, after)| before.0 != after.0) { return Err("invalid"); }
                let replaced = book.rows.iter().zip(&rows).filter(|(before, after)| before != after).count();
                if added == 0 && replaced == 0 { return Err("no_change"); }
                let old_rows = std::mem::take(&mut book.rows);
                let mut previous = book.clone();
                previous.rows = old_rows;
                book.rows = rows;
                (target, Some(previous), added, replaced)
            }
        };
        persist(&tx, &mut library, &keys)?;
        let journal = Journal { operation: library.revision, target, previous, added, replaced, blocked: false };
        write_journal(&tx, &journal)?;
        let undo = undo_status(&library, &keys, Some(&journal));
        tx.commit().db()?;
        Ok(EditorState {library, keys, undo})
    }

    pub fn preview_import_undo(&mut self, revision: i64) -> Result<UndoStatus> {
        let tx = self.0.transaction().db()?;
        let library = current(&tx, revision)?;
        let Some(keys) = read_keys(&tx, &library)? else { return Ok(UndoStatus::None); };
        Ok(undo_status(&library, &keys, read_journal(&tx)?.as_ref()))
    }

    pub fn apply_import_undo(&mut self, revision: i64, operation: i64) -> Result<EditorState> {
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate).db()?;
        let mut library = current(&tx, revision)?;
        let mut keys = read_keys(&tx, &library)?.ok_or("stale")?;
        let j = read_journal(&tx)?.filter(|j| j.operation == operation).ok_or("stale")?;
        let i = locate(&keys, &j.target).filter(|_| !j.blocked).ok_or("blocked")?;
        if let Some(previous) = j.previous {
            library.books[i] = previous;
        } else {
            library.books.remove(i);
            keys.remove(i);
            library.id = match library.id.cmp(&i) {
                std::cmp::Ordering::Less => library.id,
                std::cmp::Ordering::Equal => i.min(library.books.len().saturating_sub(1)),
                std::cmp::Ordering::Greater => library.id - 1,
            };
        }
        persist(&tx, &mut library, &keys)?;
        clear_journal(&tx)?;
        tx.commit().db()?;
        Ok(EditorState {library, keys, undo: UndoStatus::None})
    }
}

#[tauri::command]
pub fn load_editor(db: crate::Db<'_>) -> Result<Option<EditorState>> {
    db.lock().db()?.load_editor()
}

#[tauri::command]
pub fn save_editor(db: crate::Db<'_>, mut library: Library, keys: Vec<String>) -> Result<Saved> {
    let undo = db.lock().db()?.save_editor(&mut library, keys)?;
    Ok(Saved { revision: library.revision, undo })
}

#[tauri::command]
pub fn apply_import(db: crate::Db<'_>, revision: i64, action: ImportAction) -> Result<EditorState> {
    db.lock().db()?.apply_import(revision, action)
}

#[tauri::command]
pub fn preview_import_undo(db: crate::Db<'_>, revision: i64) -> Result<UndoStatus> {
    db.lock().db()?.preview_import_undo(revision)
}

#[tauri::command]
pub fn apply_import_undo(db: crate::Db<'_>, revision: i64, operation: i64) -> Result<EditorState> {
    db.lock().db()?.apply_import_undo(revision, operation)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book(label: &str) -> Book {
        serde_json::from_value(serde_json::json!({"name":"Same", "from":"EN", "to":"RU", "topic":"", "rows":[[label,"","",0]]})).unwrap()
    }

    fn library() -> Library {
        serde_json::from_value(serde_json::json!({"revision":0,"lang":"en","theme":0,"id":0,"books":[book("original")]})).unwrap()
    }

    #[test]
    fn undo_created_glossary_after_reopen_keeps_same_named_original() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("library.sqlite3");
        let mut store = Store::open(&db).unwrap();
        let mut original = library();
        let revision = store.save(&original).unwrap();
        let after = store.apply_import(revision, ImportAction::Create { book: book("new") }).unwrap();
        assert_eq!(after.library.counts(), (2, 2));
        assert_ne!(after.keys[0], after.keys[1]);
        drop(store);
        let mut store = Store::open(&db).unwrap();
        let revision = after.library.revision;
        let UndoStatus::Available {operation, created: true, added: 1, ..} = store.preview_import_undo(revision).unwrap() else { panic!("expected a persisted create undo") };
        let restored = store.apply_import_undo(revision, operation).unwrap();
        original.revision = restored.library.revision;
        assert_eq!(restored.library, original);
        assert!(matches!(restored.undo, UndoStatus::None));
        assert_eq!(store.load().unwrap(), Some(original));
    }

    fn sample() -> (tempfile::TempDir, Store, Library, Vec<String>) {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(&dir.path().join("db.sqlite3")).unwrap();
        let mut original = library();
        original.books.push(book("unrelated"));
        original.revision = store.save(&original).unwrap();
        let tx = store.0.transaction().unwrap();
        let keys = keys_or_initialize(&tx, &original).unwrap();
        tx.commit().unwrap();
        (dir, store, original, keys)
    }

    fn merge(store: &mut Store, original: &Library, target: &str) -> EditorState {
        let mut rows = original.books[0].rows.clone();
        rows[0].1 = "translation".into();
        rows[0].3 = 2;
        rows.push(("added".into(), "".into(), "a note".into(), 0));
        store.apply_import(original.revision, ImportAction::Merge { target: target.into(), rows }).unwrap()
    }

    #[test]
    fn undo_merge_restores_rows_and_preserves_unrelated_changes() {
        let (_dir, mut store, original, keys) = sample();
        let mut imported = merge(&mut store, &original, &keys[0]).library;
        imported.books[1].rows[0].2 = "unrelated edit".into();
        imported.id = 1;
        let old_rev = imported.revision;
        let UndoStatus::Available {operation, revision, created: false, added: 1, replaced: 1, ..} = store.save_editor(&mut imported, keys.clone()).unwrap() else { panic!("unrelated edit should preserve undo") };
        assert_eq!(store.apply_import_undo(old_rev, operation).unwrap_err(), "stale");
        let after = store.apply_import_undo(revision, operation).unwrap();
        assert_eq!(after.library.books[0], original.books[0]);
        assert_eq!(after.library.books[1].rows[0].2, "unrelated edit");
        assert_eq!(after.library.id, 1);
        assert_eq!(store.apply_import_undo(after.library.revision, operation).unwrap_err(), "stale");
    }

    #[test]
    fn target_edit_permanently_blocks_the_current_undo() {
        let (_dir, mut store, original, keys) = sample();
        let state = merge(&mut store, &original, &keys[0]);
        let UndoStatus::Available {operation, ..} = state.undo else { panic!("expected a merge undo") };
        let mut edited = state.library;
        edited.books[0].rows[0].2 = "manual".into();
        assert!(matches!(store.save_editor(&mut edited, keys.clone()).unwrap(), UndoStatus::Blocked));
        let mut edited = store.load().unwrap().unwrap();
        edited.books[0].rows[0].2.clear();
        assert!(matches!(store.save_editor(&mut edited, keys).unwrap(), UndoStatus::Blocked));
        let before = store.load().unwrap().unwrap();
        assert_eq!(store.apply_import_undo(before.revision, operation).unwrap_err(), "blocked");
        assert_eq!(store.load().unwrap(), Some(before));
    }

    #[test]
    fn failed_import_and_failed_undo_preserve_the_same_journal() {
        let (_dir, mut store, original, keys) = sample();
        let state = merge(&mut store, &original, &keys[0]);
        let UndoStatus::Available {operation, revision, ..} = state.undo else { panic!("expected a merge undo") };
        store.0.execute_batch("CREATE TEMP TRIGGER fail_write BEFORE INSERT ON import_undo BEGIN SELECT RAISE(ABORT,'write failure'); END;").unwrap();
        assert_eq!(store.apply_import(revision, ImportAction::Create {book: book("new")}).unwrap_err(), "database");
        store.0.execute_batch("DROP TRIGGER fail_write; CREATE TEMP TRIGGER fail_consume BEFORE DELETE ON import_undo BEGIN SELECT RAISE(ABORT,'consume failure'); END;").unwrap();
        assert_eq!(store.apply_import_undo(revision, operation).unwrap_err(), "database");
        assert_eq!(store.load().unwrap().unwrap(), state.library);
        assert!(matches!(store.preview_import_undo(revision).unwrap(), UndoStatus::Available {operation: id, ..} if id == operation));
    }

    #[test]
    fn a_new_successful_import_supersedes_the_old_one_but_a_noop_does_not() {
        let (_dir, mut store, original, keys) = sample();
        let first = merge(&mut store, &original, &keys[0]);
        let UndoStatus::Available {operation, revision, ..} = first.undo else { panic!("expected a merge undo") };
        let rows = first.library.books[0].rows.clone();
        assert_eq!(store.apply_import(revision, ImportAction::Merge {target: keys[0].clone(), rows}).unwrap_err(), "no_change");
        assert!(matches!(store.preview_import_undo(revision).unwrap(), UndoStatus::Available {operation: id, ..} if id == operation));
        let second = store.apply_import(revision, ImportAction::Create {book: book("second")}).unwrap();
        let UndoStatus::Available {operation: latest, revision, ..} = second.undo else { panic!("expected the second import") };
        assert_ne!(latest, operation);
        assert_eq!(store.apply_import_undo(revision, operation).unwrap_err(), "stale");
        let remaining = store.apply_import_undo(revision, latest).unwrap();
        assert_eq!(remaining.library.books, first.library.books);
        assert!(matches!(remaining.undo, UndoStatus::None));
    }

    #[test]
    fn removing_an_earlier_glossary_does_not_redirect_undo() {
        let (_dir, mut store, original, _) = sample();
        let EditorState {mut library, mut keys, ..} = store.apply_import(original.revision, ImportAction::Create {book: book("imported")}).unwrap();
        // All books share one name. Removing the first shifts the import's position.
        library.books.remove(0);
        keys.remove(0);
        library.id = 0;
        let UndoStatus::Available {operation, revision, ..} = store.save_editor(&mut library, keys).unwrap() else { panic!("other deletion should not block") };
        let after = store.apply_import_undo(revision, operation).unwrap();
        assert_eq!(after.library.books, vec![book("unrelated")]);
        assert_eq!(after.library.id, 0);
    }

    #[test]
    fn removing_then_recreating_an_identical_book_does_not_retarget_undo() {
        let (_dir, mut store, original, keys) = sample();
        let EditorState { mut library, keys: mut imported_keys, undo } = merge(&mut store, &original, &keys[0]);
        let UndoStatus::Available {operation, ..} = undo else { panic!("expected a merge undo") };
        // The replacement has identical contents at the same index, but is a new object.
        let tx = store.0.transaction().unwrap();
        imported_keys[0] = new_key(&tx).unwrap();
        tx.commit().unwrap();
        assert!(matches!(store.save_editor(&mut library, imported_keys).unwrap(), UndoStatus::Blocked));
        assert_eq!(store.apply_import_undo(library.revision, operation).unwrap_err(), "blocked");
        assert_eq!(store.load().unwrap(), Some(library));
    }

    #[test]
    fn an_old_version_write_invalidates_the_journal_without_replacing_library() {
        let (_dir, mut store, original, keys) = sample();
        let mut library = merge(&mut store, &original, &keys[0]).library;
        let tx = store.0.transaction_with_behavior(TransactionBehavior::Immediate).unwrap();
        // v1.2.0 wrote only the original tables, including the revision.
        library.revision = Store::write_library(&tx, &library).unwrap();
        tx.commit().unwrap();
        assert!(matches!(store.preview_import_undo(library.revision).unwrap(), UndoStatus::None));
        let reopened = store.load_editor().unwrap().unwrap();
        assert_eq!(reopened.library, library);
        assert_ne!(reopened.keys, keys);
        assert!(read_journal(&store.0.transaction().unwrap()).unwrap().is_none());
    }

    #[test]
    fn replacing_the_library_clears_the_journal_in_the_same_write() {
        let (_dir, mut store, original, keys) = sample();
        let mut replacement = merge(&mut store, &original, &keys[0]).library;
        replacement.books.clear();
        replacement.id = 0;
        replacement.revision = store.save(&replacement).unwrap();
        assert!(matches!(store.preview_import_undo(replacement.revision).unwrap(), UndoStatus::None));
        assert!(read_journal(&store.0.transaction().unwrap()).unwrap().is_none());
        assert_eq!(store.load().unwrap(), Some(replacement));
    }
}