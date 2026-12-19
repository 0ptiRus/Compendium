use calamine::{Data, Reader, Xlsx};
use serde::Serialize;
use std::{collections::BTreeMap, io::Cursor};
type Rows = Vec<Vec<String>>;
#[derive(Serialize)]
pub struct Preview {
    name: String,
    rows: Rows,
}
const LIMIT: &str = "Лимит / Limit: 10 MB, 10 000 rows, 32 columns";
fn csv_rows(bytes: &[u8]) -> Result<Rows, String> {
    let mut best = (0, 0, b',');
    for sep in [b',', b';', b'\t'] {
        let mut counts = [0usize; 33];
        let mut r = csv::ReaderBuilder::new()
            .delimiter(sep)
            .has_headers(false)
            .flexible(true)
            .from_reader(bytes);
        for row in r.byte_records().take(20).flatten() {
            let n = row.len().min(32);
            if n >= 2 {
                counts[n] += 1;
                if (counts[n], n) > (best.0, best.1) {
                    best = (counts[n], n, sep)
                }
            }
        }
    }
    let mut r = csv::ReaderBuilder::new()
        .delimiter(best.2)
        .has_headers(false)
        .flexible(true)
        .from_reader(bytes);
    let mut rows = vec![];
    for record in r.records() {
        let values = record.map_err(|e| format!("CSV (UTF-8): {e}"))?;
        if values.len() > 32 || rows.len() >= 10001 {
            return Err(LIMIT.into());
        }
        rows.push(values.iter().map(str::to_string).collect())
    }
    Ok(rows)
}
fn excel(bytes: &[u8]) -> Result<Rows, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut total = 0u64;
    for i in 0..archive.len() {
        total = total.saturating_add(archive.by_index_raw(i).map_err(|e| e.to_string())?.size());
        if total > 64 * 1024 * 1024 {
            return Err(LIMIT.into());
        }
    }
    let mut workbook = Xlsx::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let name = workbook
        .sheet_names()
        .first()
        .cloned()
        .ok_or("No worksheet")?;
    let mut reader = workbook
        .worksheet_cells_reader(&name)
        .map_err(|e| e.to_string())?;
    let mut rows = BTreeMap::<u32, Vec<String>>::new();
    let mut size = 0;
    while let Some(cell) = reader.next_cell().map_err(|e| e.to_string())? {
        let (row, col) = cell.get_position();
        let value = Data::from(cell.get_value().clone()).to_string();
        if value.is_empty() {
            continue;
        }
        size += value.len();
        if col >= 32 || size > 16 * 1024 * 1024 {
            return Err(LIMIT.into());
        }
        let fields = rows.entry(row).or_default();
        let j = col as usize;
        if fields.len() <= j {
            fields.resize(j + 1, String::new())
        }
        fields[j] = value;
        if rows.len() > 10001 {
            return Err(LIMIT.into());
        }
    }
    Ok(rows.into_values().collect())
}
#[tauri::command]
pub async fn import_book() -> Result<Option<Preview>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("CSV / Excel", &["csv", "xlsx", "CSV", "XLSX"])
            .pick_file()
        else {
            return Ok(None);
        };
        if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 10 * 1024 * 1024 {
            return Err(LIMIT.into());
        }
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        let mut rows = match path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or_default()
            .to_lowercase()
            .as_str()
        {
            "xlsx" => excel(&bytes)?,
            "csv" => csv_rows(&bytes)?,
            _ => return Err("CSV / XLSX only".into()),
        };
        rows.retain(|row| row.iter().any(|v| !v.trim().is_empty()));
        Ok(Some(Preview {
            name: path
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
            rows,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn delimited() {
        for d in [",", ";", "\t"] {
            let data = format!("\u{feff}Term{d}Translation\r\n\"One, two\"{d}\"раз; два\"\r\n");
            let rows = csv_rows(data.as_bytes()).unwrap();
            assert_eq!(rows[0][0], "Term");
            assert_eq!(rows[1], ["One, two", "раз; два"]);
        }
    }
    #[test]
    fn spreadsheet() {
        let mut w = rust_xlsxwriter::Workbook::new();
        let s = w.add_worksheet();
        s.write_string(0, 0, "cat").unwrap();
        s.write_string(0, 2, "кот").unwrap();
        let bytes = w.save_to_buffer().unwrap();
        assert_eq!(excel(&bytes).unwrap()[0], ["cat", "", "кот"]);
        assert!(excel(b"bad").is_err());
    }
}
