use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};
fn text(value: &str) -> String {
    value
        .chars()
        .filter(|c| !c.is_control() || matches!(c, '\n' | '\t'))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('\n', r#"</w:t><w:br/><w:t xml:space="preserve">"#)
}
pub fn document(title: &str, rows: &[[String; 4]]) -> zip::result::ZipResult<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default();
    zip.start_file("[Content_Types].xml", options)?;
    zip.write_all(br#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#)?;
    zip.start_file("_rels/.rels", options)?;
    zip.write_all(br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#)?;
    zip.start_file("word/document.xml", options)?;
    write!(
        zip,
        r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:keepNext/><w:spacing w:after="220"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:b/><w:color w:val="315E4B"/><w:sz w:val="36"/></w:rPr><w:t>{}</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders><w:insideH w:val="single" w:sz="4" w:color="D2DDD5"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="85" w:type="dxa"/><w:left w:w="95" w:type="dxa"/><w:bottom w:w="85" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>"#,
        text(title)
    )?;
    let widths = [2350, 2600, 2700, 1950];
    for w in widths {
        write!(zip, r#"<w:gridCol w:w="{w}"/>"#)?;
    }
    write!(zip, "</w:tblGrid>")?;
    for (i, row) in rows.iter().enumerate() {
        let (flag, fill, color, bold) = if i == 0 {
            ("<w:tblHeader/>", "315E4B", "FFFFFF", "<w:b/>")
        } else {
            (
                "",
                if i % 2 == 0 { "F0F5F1" } else { "FFFFFF" },
                "23312A",
                "",
            )
        };
        write!(zip, "<w:tr><w:trPr><w:cantSplit/>{flag}</w:trPr>")?;
        for (v, w) in row.iter().zip(widths) {
            write!(
                zip,
                r#"<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/><w:shd w:val="clear" w:fill="{fill}"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>{bold}<w:color w:val="{color}"/><w:sz w:val="21"/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p></w:tc>"#,
                text(v)
            )?;
        }
        write!(zip, "</w:tr>")?;
    }
    write!(
        zip,
        r#"</w:tbl><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1153" w:bottom="1134" w:left="1153" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>"#
    )?;
    Ok(zip.finish()?.into_inner())
}
