// Test helper: makes small Excel files, so no real file has to be kept in this public repository.
export const bytes = (x: string) => new TextEncoder().encode(x);

/** A small .xlsx, packed the way Excel packs it. */
export async function xlsx(sheets: string[], shared: string[] = []): Promise<Uint8Array> {
  const files: Record<string, string> = {
    'xl/workbook.xml': `<workbook><sheets>${sheets.map((_, i) => `<sheet name="S${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`,
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${s}</sheetData></worksheet>`])),
  };
  const parts: Uint8Array[] = [], index: Uint8Array[] = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const local = new DataView(new ArrayBuffer(30)), entry = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true); local.setUint16(8, 8, true); local.setUint32(18, packed.length, true); local.setUint16(26, name.length, true);
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(10, 8, true); entry.setUint32(20, packed.length, true); entry.setUint16(28, name.length, true); entry.setUint32(42, at, true);
    parts.push(new Uint8Array(local.buffer), bytes(name), packed); index.push(new Uint8Array(entry.buffer), bytes(name));
    at += 30 + name.length + packed.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(10, Object.keys(files).length, true); end.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...parts, ...index, new Uint8Array(end.buffer)] as BlobPart[]).arrayBuffer());
}
