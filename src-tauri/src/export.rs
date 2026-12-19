use rust_xlsxwriter::{Format, Workbook, XlsxError};
use serde::Deserialize;
type Row = [String; 4];
#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Csv,
    Xlsx,
    Docx,
}
impl Kind {
    fn extension(self) -> &'static str {
        match self {
            Self::Csv => "csv",
            Self::Xlsx => "xlsx",
            Self::Docx => "docx",
        }
    }
}
fn filename(name: &str, kind: Kind) -> String {
    let mut stem: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    while stem.len() > 240 {
        stem.pop();
    }
    let stem = stem.trim_end_matches(['.', ' ']);
    let first = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_uppercase();
    let reserved = matches!(first.as_str(), "CON" | "NUL" | "AUX" | "PRN")
        || ((first.starts_with("COM") || first.starts_with("LPT"))
            && first.len() == 4
            && first.as_bytes()[3].is_ascii_digit());
    let stem = if stem.is_empty() { "Compendium" } else { stem };
    format!(
        "{}{}.{}",
        if reserved { "_" } else { "" },
        stem,
        kind.extension()
    )
}
fn csv(rows: &[Row]) -> Vec<u8> {
    let mut out = String::from("\u{feff}");
    for row in rows {
        for (idx, value) in row.iter().enumerate() {
            if idx > 0 {
                out.push(',')
            };
            out.push('"');
            if value.trim_start().starts_with(['=', '+', '-', '@']) {
                out.push('\'')
            };
            out.push_str(&value.replace('"', "\"\""));
            out.push('"')
        }
        out.push_str("\r\n");
    }
    out.into_bytes()
}
fn xlsx(rows: &[Row]) -> Result<Vec<u8>, XlsxError> {
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    let header = Format::new()
        .set_bold()
        .set_font_color(0xffffff)
        .set_background_color(0x315e4b)
        .set_text_wrap();
    let body = Format::new().set_text_wrap();
    for (i, width) in [32, 36, 48, 22].iter().enumerate() {
        sheet.set_column_width(i as u16, *width)?;
    }
    sheet.set_freeze_panes(1, 0)?;
    sheet.set_row_height(0, 30)?;
    if rows.len() > 1 {
        sheet.autofilter(0, 0, (rows.len() - 1) as u32, 3)?;
    }
    for (i, row) in rows.iter().enumerate() {
        for (j, s) in row.iter().enumerate() {
            sheet.write_string_with_format(
                i as u32,
                j as u16,
                s,
                if i == 0 { &header } else { &body },
            )?;
        }
    }
    workbook.save_to_buffer()
}
#[tauri::command]
pub async fn export_book(name: String, kind: Kind, rows: Vec<Row>) -> Result<bool, String> {
    // The GTK thread must be free while the native chooser is active.
    tauri::async_runtime::spawn_blocking(move || {
        let ext = kind.extension();
        let Some(path) = rfd::FileDialog::new()
            .set_file_name(filename(&name, kind))
            .add_filter(ext.to_uppercase(), &[ext])
            .save_file()
        else {
            return Ok(false);
        };
        let bytes = match kind {
            Kind::Csv => csv(&rows),
            Kind::Docx => crate::word::document(&name, &rows).map_err(|e| e.to_string())?,
            Kind::Xlsx => xlsx(&rows).map_err(|e| e.to_string())?,
        };
        std::fs::write(path, bytes).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn file_names() {
        assert_eq!(filename("Право ЕС", Kind::Csv), "Право ЕС.csv");
        assert_eq!(filename("EN/RU: игра?", Kind::Xlsx), "EN_RU_ игра_.xlsx");
        assert_eq!(filename("CON", Kind::Csv), "_CON.csv");
        assert_eq!(filename("...", Kind::Xlsx), "Compendium.xlsx");
    }
    #[test]
    fn csv_text() {
        let b = csv(&[["=1+2".into(), "А, Б".into(), "a\"b".into(), "".into()]]);
        assert_eq!(
            String::from_utf8(b).unwrap(),
            "\u{feff}\"'=1+2\",\"А, Б\",\"a\"\"b\",\"\"\r\n"
        );
    }
}
