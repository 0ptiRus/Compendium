use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::path::Path;
pub type Entry = (String, String, String, u8);
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Book {
    pub(crate) name: String,
    from: String,
    to: String,
    topic: String,
    pub(crate) rows: Vec<Entry>,
}
#[derive(Serialize, Deserialize, PartialEq, Debug)]
pub struct Library {
    pub revision: i64,
    lang: String,
    theme: u8,
    pub(crate) id: usize,
    pub(crate) books: Vec<Book>,
}
impl Library {
    pub fn valid_snapshot(&self) -> bool {
        self.revision >= 0
            && self.id < self.books.len().max(1)
            && self.theme <= 2
            && matches!(self.lang.as_str(), "ru" | "en")
            && self.books.iter().flat_map(|b| &b.rows).all(|row| row.3 <= 2)
    }

    pub fn counts(&self) -> (usize, usize) {
        (
            self.books.len(),
            self.books.iter().map(|b| b.rows.len()).sum(),
        )
    }
}
pub struct Store(pub Connection);

fn sqlite_index(index: usize) -> rusqlite::Result<i64> {
    i64::try_from(index).map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA foreign_keys=ON; BEGIN; CREATE TABLE IF NOT EXISTS settings(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL,lang TEXT NOT NULL,theme INTEGER NOT NULL,active INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS glossaries(id INTEGER PRIMARY KEY,name TEXT NOT NULL,src TEXT NOT NULL,dst TEXT NOT NULL,topic TEXT NOT NULL); CREATE TABLE IF NOT EXISTS entries(book INTEGER NOT NULL REFERENCES glossaries ON DELETE CASCADE,pos INTEGER NOT NULL,term TEXT NOT NULL,translation TEXT NOT NULL,note TEXT NOT NULL,status INTEGER NOT NULL CHECK(status BETWEEN 0 AND 2),PRIMARY KEY(book,pos));COMMIT;")?;
        crate::import_undo::ensure_tables(&db)?;
        Ok(Self(db))
    }
    pub fn load(&mut self) -> rusqlite::Result<Option<Library>> {
        let tx = self.0.transaction()?;
        Self::read_library(&tx)
    }
    pub(crate) fn read_library(tx: &Transaction<'_>) -> rusqlite::Result<Option<Library>> {
        let Some(mut lib) = tx
            .query_row(
                "SELECT revision,lang,theme,active FROM settings WHERE singleton=1",
                [],
                |r| {
                    let active = r.get::<_, i64>(3)?;
                    Ok(Library {
                        revision: r.get(0)?,
                        lang: r.get(1)?,
                        theme: r.get(2)?,
                        id: usize::try_from(active)
                            .map_err(|_| rusqlite::Error::IntegralValueOutOfRange(3, active))?,
                        books: vec![],
                    })
                },
            )
            .optional()?
        else {
            return Ok(None);
        };
        let mut books = tx.prepare("SELECT id,name,src,dst,topic FROM glossaries ORDER BY id")?;
        let mut terms = tx.prepare(
            "SELECT term,translation,note,status FROM entries WHERE book=? ORDER BY pos",
        )?;
        let mut rows = books.query([])?;
        while let Some(r) = rows.next()? {
            let id: i64 = r.get(0)?;
            let entries = terms
                .query_map([id], |v| Ok((v.get(0)?, v.get(1)?, v.get(2)?, v.get(3)?)))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            lib.books.push(Book {
                name: r.get(1)?,
                from: r.get(2)?,
                to: r.get(3)?,
                topic: r.get(4)?,
                rows: entries,
            })
        }
        Ok(Some(lib))
    }
    pub fn save(&mut self, lib: &Library) -> rusqlite::Result<i64> {
        let tx = self.0.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let revision = Self::write_library(&tx, lib)?;
        // Full-library replacement (including backup restore) has no surviving identities.
        tx.execute("DELETE FROM import_identity", [])?;
        tx.execute("DELETE FROM import_undo", [])?;
        tx.commit()?;
        Ok(revision)
    }
    pub(crate) fn write_library(tx: &Transaction<'_>, lib: &Library) -> rusqlite::Result<i64> {
        if lib.id >= lib.books.len().max(1)
            || lib.theme > 2
            || !matches!(lib.lang.as_str(), "ru" | "en")
        {
            return Err(rusqlite::Error::InvalidQuery);
        }
        let rev: i64 = tx.query_row("SELECT COALESCE(MAX(revision),0) FROM settings", [], |r| {
            r.get(0)
        })?;
        if rev != lib.revision {
            return Err(rusqlite::Error::InvalidParameterName(
                "Library changed in another window".into(),
            ));
        }
        let next = rev.checked_add(1).ok_or(rusqlite::Error::InvalidQuery)?;
        tx.execute(
            "INSERT OR REPLACE INTO settings VALUES(1,?,?,?,?)",
            params![next, lib.lang, lib.theme, sqlite_index(lib.id)?],
        )?;
        tx.execute("DELETE FROM glossaries", [])?;
        {
            let mut b = tx.prepare("INSERT INTO glossaries VALUES(?,?,?,?,?)")?;
            let mut e = tx.prepare("INSERT INTO entries VALUES(?,?,?,?,?,?)")?;
            for (i, book) in lib.books.iter().enumerate() {
                let i = sqlite_index(i)?;
                b.execute(params![i, book.name, book.from, book.to, book.topic])?;
                for (j, (src, dst, note, status)) in book.rows.iter().enumerate() {
                    e.execute(params![i, sqlite_index(j)?, src, dst, note, status])?;
                }
            }
        }
        Ok(next)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_library_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.sqlite3");
        let mut library = Library {
            revision: 0,
            lang: "en".into(),
            theme: 2,
            id: 0,
            books: vec![],
        };
        let mut store = Store::open(&path).unwrap();
        assert!(store.load().unwrap().is_none());
        library.revision = store.save(&library).expect("save empty library");
        drop(store);
        assert_eq!(Store::open(&path).unwrap().load().unwrap(), Some(library));
    }

    #[test]
    fn active_glossary_index_matches_existing_sqlite_format() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(&dir.path().join("library.sqlite3")).unwrap();
        let mut library: Library = serde_json::from_str(include_str!("smoke-fixture.json")).unwrap();
        library.id = 1;
        library.revision = store.save(&library).unwrap();
        assert_eq!(store.load().unwrap(), Some(library));
        store
            .0
            .execute("UPDATE settings SET active = -1", [])
            .unwrap();
        assert!(matches!(
            store.load(),
            Err(rusqlite::Error::IntegralValueOutOfRange(3, -1))
        ));
    }

    #[test]
    fn reopen_and_rollback() {
        let path = std::env::temp_dir().join(format!(
            "compendium-{}-{}.sqlite",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut store = Store::open(&path).unwrap();
        assert!(store.load().unwrap().is_none());
        let mut lib = Library {
            revision: 0,
            lang: "ru".into(),
            theme: 2,
            id: 0,
            books: vec![Book {
                name: "А & Б".into(),
                from: "EN".into(),
                to: "RU".into(),
                topic: "право".into(),
                rows: vec![("party".into(), "сторона".into(), "’".into(), 1)],
            }],
        };
        let revision = store.save(&lib).unwrap();
        assert!(store.save(&lib).is_err());
        lib.revision = revision;
        drop(store);
        let mut store = Store::open(&path).unwrap();
        assert_eq!(store.load().unwrap().unwrap(), lib);
        lib.books[0].rows[0].3 = 8;
        assert!(store.save(&lib).is_err());
        lib.books[0].rows[0].3 = 1;
        assert_eq!(store.load().unwrap().unwrap(), lib);
        drop(store);
        std::fs::remove_file(path).unwrap();
    }
}
