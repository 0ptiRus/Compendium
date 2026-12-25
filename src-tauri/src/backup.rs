use crate::storage::{Library, Store};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{atomic::{AtomicU32, Ordering}, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const FORMAT: &str = "compendium-library";
const VERSION: u32 = 1;
const MAX_BYTES: usize = 64 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Snapshot<T> {
    format: String,
    version: u32,
    sha256: String,
    library: T,
}

fn checksum(library: &Library) -> Result<String, &'static str> {
    serde_json::to_vec(library)
        .map(|bytes| Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect())
        .map_err(|_| "invalid")
}

fn write_snapshot(path: &Path, library: &Library) -> Result<(), &'static str> {
    if !library.valid_snapshot() {
        return Err("invalid");
    }
    let bytes = serde_json::to_vec(&Snapshot {
        format: FORMAT.into(),
        version: VERSION,
        sha256: checksum(library)?,
        library,
    })
    .map_err(|_| "invalid")?;
    if bytes.len() > MAX_BYTES {
        return Err("too_large");
    }
    let parent = path.parent().ok_or("write")?;
    let mut temporary = tempfile::Builder::new()
        .prefix(".compendium-")
        .suffix(".partial")
        .tempfile_in(parent)
        .map_err(|_| "write")?;
    temporary.write_all(&bytes).map_err(|_| "write")?;
    temporary.as_file().sync_all().map_err(|_| "write")?;
    temporary.persist_noclobber(path).map_err(|e| {
        if e.error.kind() == ErrorKind::AlreadyExists {
            "exists"
        } else {
            "write"
        }
    })?;
    Ok(())
}

fn read_snapshot(path: &Path) -> Result<Library, &'static str> {
    if !path.metadata().map_err(|_| "read")?.is_file() {
        return Err("invalid");
    }
    let file = std::fs::File::open(path).map_err(|_| "read")?;
    let meta = file.metadata().map_err(|_| "read")?;
    if !meta.is_file() || meta.len() > MAX_BYTES as u64 {
        return Err("too_large");
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "read")?;
    if bytes.len() > MAX_BYTES {
        return Err("too_large");
    }
    let snapshot: Snapshot<Library> = serde_json::from_slice(&bytes).map_err(|_| "invalid")?;
    if snapshot.format != FORMAT {
        return Err("invalid");
    }
    if snapshot.version != VERSION {
        return Err("unsupported");
    }
    if !snapshot.library.valid_snapshot() || checksum(&snapshot.library)? != snapshot.sha256 {
        return Err("invalid");
    }
    Ok(snapshot.library)
}

fn restore_snapshot(
    store: &mut Store,
    revision: i64,
    mut library: Library,
    recovery: &Path,
) -> Result<PathBuf, &'static str> {
    if !library.valid_snapshot() {
        return Err("invalid");
    }
    let current = store.load().map_err(|_| "database")?.ok_or("database")?;
    if current.revision != revision || revision == i64::MAX {
        return Err("stale");
    }
    std::fs::create_dir_all(recovery).map_err(|_| "recovery")?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "recovery")?.as_millis();
    let path = recovery.join(format!("before-restore-{stamp}-{revision}.compendium-backup.json"));
    write_snapshot(&path, &current).map_err(|_| "recovery")?;
    #[cfg(unix)]
    {
        for dir in [recovery, recovery.parent().ok_or("recovery")?] {
            std::fs::File::open(dir).and_then(|f| f.sync_all()).map_err(|_| "recovery")?;
        }
    }
    library.revision = revision;
    store.save(&library).map_err(|error| match error {
        rusqlite::Error::InvalidParameterName(_) => "stale",
        _ => "database",
    })?;
    Ok(path)
}

struct Prepared {
    id: u32,
    revision: i64,
    library: Library,
}

#[derive(Default)]
pub struct Pending {
    next: AtomicU32,
    prepared: Mutex<Option<Prepared>>,
}

#[derive(Serialize)]
pub struct Preview {
    id: u32,
    filename: String,
    incoming: (usize, usize),
    current: (usize, usize),
}

fn at_revision(store: &mut Store, revision: i64) -> Result<Library, &'static str> {
    let library = store.load().map_err(|_| "database")?.ok_or("database")?;
    if library.revision == revision { Ok(library) } else { Err("stale") }
}

#[tauri::command]
pub async fn backup_create(app: AppHandle, revision: i64, stamp: String) -> Result<bool, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let stamp = if stamp.len() == 23 && stamp.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'-' | b'_')) {
            stamp.as_str()
        } else { "backup" };
        let Some(mut path) = rfd::FileDialog::new()
            .set_file_name(format!("Compendium-{stamp}.compendium-backup.json"))
            .add_filter("Compendium backup", &["json"])
            .save_file()
        else { return Ok(false); };
        if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("json")) {
            path.as_mut_os_string().push(".compendium-backup.json");
        }
        let db = app.state::<Mutex<Store>>();
        let library = at_revision(&mut *db.lock().map_err(|_| "database")?, revision)?;
        write_snapshot(&path, &library)?;
        Ok(true)
    }).await.map_err(|_| "write")?
}

#[tauri::command]
pub async fn backup_preview(app: AppHandle, revision: i64) -> Result<Option<Preview>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let pending = app.state::<Pending>();
        pending.prepared.lock().map_err(|_| "database")?.take();
        let Some(path) = rfd::FileDialog::new().add_filter("Compendium backup", &["json"]).pick_file() else {
            return Ok(None);
        };
        let library = read_snapshot(&path)?;
        let db = app.state::<Mutex<Store>>();
        let current = at_revision(&mut *db.lock().map_err(|_| "database")?, revision)?.counts();
        let id = pending.next.fetch_add(1, Ordering::Relaxed);
        let preview = Preview {
            id,
            filename: path.file_name().ok_or("invalid")?.to_string_lossy().into_owned(),
            incoming: library.counts(),
            current,
        };
        *pending.prepared.lock().map_err(|_| "database")? = Some(Prepared { id, revision, library });
        Ok(Some(preview))
    }).await.map_err(|_| "read")?
}

#[tauri::command]
pub fn backup_discard(pending: State<'_, Pending>, id: u32) {
    if let Ok(mut prepared) = pending.prepared.lock() {
        if prepared.as_ref().is_some_and(|p| p.id == id) { prepared.take(); }
    }
}

#[tauri::command]
pub async fn backup_restore(app: AppHandle, id: u32, revision: i64) -> Result<String, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let pending = app.state::<Pending>();
        let prepared = {
            let mut slot = pending.prepared.lock().map_err(|_| "database")?;
            let preview = slot.as_ref().ok_or("stale")?;
            if preview.id != id || preview.revision != revision { return Err("stale"); }
            slot.take().ok_or("stale")?
        };
        let db = app.state::<Mutex<Store>>();
        let mut store = db.lock().map_err(|_| "database")?;
        let recovery = Path::new(store.0.path().ok_or("recovery")?).parent().ok_or("recovery")?.join("backups");
        restore_snapshot(&mut store, prepared.revision, prepared.library, &recovery)
            .map(|path| path.to_string_lossy().into_owned())
    }).await.map_err(|_| "database")?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Library {
        serde_json::from_str(include_str!("smoke-fixture.json")).unwrap()
    }

    #[test]
    fn snapshot_preserves_library_without_overwriting_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("日本語.comp backup.json");
        let library = sample();
        assert_eq!(write_snapshot(&path, &library), Ok(()));
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(read_snapshot(&path).unwrap(), library);
        assert_eq!(write_snapshot(&path, &library), Err("exists"));
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }

    #[test]
    fn snapshot_rejects_modified_unrecognized_and_oversized_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("snapshot.json");
        write_snapshot(&path, &sample()).unwrap();
        let original: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let mut modified = original.clone();
        modified["library"]["books"][0]["rows"][0][1] = "altered".into();
        std::fs::write(&path, serde_json::to_vec(&modified).unwrap()).unwrap();
        assert_eq!(read_snapshot(&path), Err("invalid"));
        modified = original;
        modified["version"] = (VERSION + 1).into();
        std::fs::write(&path, serde_json::to_vec(&modified).unwrap()).unwrap();
        assert_eq!(read_snapshot(&path), Err("unsupported"));
        let file = std::fs::File::create(&path).unwrap();
        file.set_len(MAX_BYTES as u64 + 1).unwrap();
        assert_eq!(read_snapshot(&path), Err("too_large"));
    }

    #[test]
    fn restore_keeps_a_recovery_snapshot_and_advances_live_revision() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("library.sqlite3");
        let recovery = dir.path().join("recovery");
        let mut store = Store::open(&database).unwrap();
        let mut current = sample();
        current.revision = store.save(&current).unwrap();
        let mut target: serde_json::Value = serde_json::to_value(sample()).unwrap();
        target["books"][0]["rows"][0][2] = "Recovered note".into();
        target["revision"] = 50.into();
        let mut target: Library = serde_json::from_value(target).unwrap();
        let path = restore_snapshot(&mut store, current.revision, target, &recovery).unwrap();
        assert_eq!(read_snapshot(&path).unwrap(), current);
        let mut expected = serde_json::to_value(sample()).unwrap();
        expected["books"][0]["rows"][0][2] = "Recovered note".into();
        expected["revision"] = (current.revision + 1).into();
        target = serde_json::from_value(expected).unwrap();
        assert_eq!(Store::open(&database).unwrap().load().unwrap(), Some(target));
    }

    #[test]
    fn restore_refuses_stale_preview_and_failed_recovery_without_changes() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("library.sqlite3");
        let recovery = dir.path().join("recovery");
        let mut store = Store::open(&database).unwrap();
        let mut current = sample();
        current.revision = store.save(&current).unwrap();
        let initial = std::fs::read(&database).unwrap();
        assert_eq!(restore_snapshot(&mut store, 0, sample(), &recovery), Err("stale"));
        assert!(!recovery.exists());
        std::fs::write(&recovery, b"unavailable folder").unwrap();
        assert_eq!(restore_snapshot(&mut store, current.revision, sample(), &recovery), Err("recovery"));
        assert_eq!(std::fs::read(&database).unwrap(), initial);
        assert_eq!(store.load().unwrap(), Some(current));
    }

    #[test]
    fn interrupted_sqlite_write_rolls_back_after_recovery_copy() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("library.sqlite3");
        let recovery = dir.path().join("recovery");
        let mut store = Store::open(&database).unwrap();
        let mut current = sample();
        current.revision = store.save(&current).unwrap();
        store.0.execute_batch("CREATE TEMP TRIGGER stop_restore BEFORE INSERT ON entries BEGIN SELECT RAISE(ABORT, 'test write failure'); END;").unwrap();
        assert_eq!(restore_snapshot(&mut store, current.revision, sample(), &recovery), Err("database"));
        let copies: Vec<_> = std::fs::read_dir(&recovery).unwrap().collect();
        assert_eq!(copies.len(), 1);
        assert_eq!(read_snapshot(&copies.into_iter().next().unwrap().unwrap().path()).unwrap(), current);
        assert_eq!(Store::open(&database).unwrap().load().unwrap(), Some(current));
    }
}
