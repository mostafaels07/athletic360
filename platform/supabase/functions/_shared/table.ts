// Reads an export file (CSV, text or Excel .xlsx) into tables of text cells, whatever program saved it.
// Used by the lab's import screen and by the import-results function, so both read a file the same way.
// Pure functions: no network, easy to test (table_test.ts).

export type Table = string[][];
export type FileProblem = 'pdf' | 'old_excel' | 'too_big' | 'unreadable';
const stop = (p: FileProblem): never => { throw new Error(p); };

/** Unpacked size at most. A few hundred kilobytes of Excel can hide gigabytes. */
const MAX_UNPACKED = 50_000_000;
const MAX_COLUMNS = 1000;

/** One table for a text file, one for every sheet of an Excel file. Throws a FileProblem as its message. */
export async function readTables(bytes: Uint8Array): Promise<Table[]> {
  const starts = (...x: number[]) => x.every((v, i) => bytes[i] === v);
  if (starts(0x25, 0x50, 0x44, 0x46)) stop('pdf');
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) stop('old_excel');
  const tables = starts(0x50, 0x4b) ? await readXlsx(bytes) : [parseDelimited(decodeText(bytes))];
  const full = tables.filter((t) => t.length);
  if (!full.length) stop('unreadable');
  return full;
}

/* ---------------- Text files ---------------- */

/** Text saved as UTF-8, UTF-16 (Excel "Unicode text") or the old Windows code page. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  if (b.subarray(0, 200).filter((x, i) => x === 0 && i % 2).length > 20) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** Arabic and Persian digits as 0 to 9, and nothing invisible or running backwards: what is read is what the screen shows. */
export const plainText = (x: string) => x.replace(/[\u0000-\u0008\u00AD\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '').replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
/** A cell without outer spaces, and with ordinary digits when a computer set to Arabic wrote ١٢٫٥. */
const cellText = (x: string) => plainText(x).replace(/[\u00a0\u202f]/g, ' ').replace(/٫/g, '.').trim();

function split(t: string, sep: string): Table {
  const out: Table = []; let row: string[] = []; let cell = ''; let quoted = false;
  const endCell = () => { row.push(cellText(cell)); cell = ''; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === sep) endCell();
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; endCell(); out.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { endCell(); out.push(row); }
  return out.filter((r) => r.some((x) => x !== ''));
}

/** CSV or TSV with quotes, a byte-order mark, Excel's "sep=;" line, and any of the usual separators. */
export function parseDelimited(text: string): Table {
  const t = text.replace(/^\uFEFF/, '');
  const named = t.match(/^sep=(.)\r?\n/i);
  if (named) return split(t.slice(named[0].length), named[1]);
  // The right separator gives the most lines of one same width. In "33,4;389" the comma gives fewer.
  const head = t.slice(0, 20_000);
  const best = [';', '\t', ',', '|'].map((sep) => {
    const widths = split(head, sep).slice(0, 40).map((r) => r.length).filter((n) => n > 1);
    return { sep, same: Math.max(0, ...widths.map((w) => widths.filter((x) => x === w).length)) };
  }).sort((a, b) => b.same - a.same)[0];
  return split(t, best.same ? best.sep : ',');
}

/* ---------------- Excel ---------------- */

const xmlText = (x: string) => x.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()]);
const attr = (tag: string, name: string) => xmlText(tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] ?? '');
/** All the text of a shared string or an inline cell, without the reading aids of East Asian Excel. */
const runs = (x: string) => xmlText([...x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

/** Unpacks the files of a zip whose name passes the test. */
async function unzip(b: Uint8Array, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) stop('unreadable');
  const out = new Map<string, string>();
  let at = v.getUint32(end + 16, true), room = MAX_UNPACKED;
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) stop('unreadable');
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!wanted(name)) continue;
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const packed = new Blob([b.slice(from, from + size)]).stream();
    const reader = (method === 0 ? packed : packed.pipeThrough(new DecompressionStream('deflate-raw'))).getReader();
    const text = new TextDecoder(); let body = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      room -= value.length;
      if (room < 0) { await reader.cancel(); stop('too_big'); }
      body += text.decode(value, { stream: true });
    }
    out.set(name, body + text.decode());
  }
  return out;
}

const isDateFormat = (code: string) => /y/i.test(code) || /d+[^a-z]*m|m+[^a-z]*d/i.test(code);
/** Excel counts days from 1900 (or 1904 on an old Mac). */
const excelDate = (days: number, from1904: boolean) => {
  const iso = new Date(Math.round((days + (from1904 ? 1462 : 0) - 25569) * 86400) * 1000).toISOString();
  return days % 1 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
};
const column = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

async function readXlsx(bytes: Uint8Array): Promise<Table[]> {
  const files = await unzip(bytes, (n) => /^xl\/(workbook|styles|sharedStrings)\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const book = files.get('xl/workbook.xml') ?? stop('unreadable');
  const strings = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => runs(m[1] ?? ''));
  const styles = files.get('xl/styles.xml') ?? '';
  const formats = new Map([...styles.matchAll(/<numFmt\s[^>]*>/g)].map((m) => [attr(m[0], 'numFmtId'), attr(m[0], 'formatCode').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')]));
  const dateStyle = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] ?? '').matchAll(/<xf\s[^>]*>/g)].map((m) => {
    const id = attr(m[0], 'numFmtId');
    return (+id >= 14 && +id <= 17) || +id === 22 || isDateFormat(formats.get(id) ?? '');
  });
  const target = new Map([...(files.get('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  const from1904 = /date1904="(1|true)"/.test(book);

  return [...book.matchAll(/<sheet\s[^>]*>/g)].flatMap((sheet) => {
    const xml = files.get(target.get(attr(sheet[0], 'r:id')) ?? '');
    if (!xml) return [];
    const rows: Table = [];
    for (const r of xml.matchAll(/<row(\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
      const row: string[] = [];
      for (const c of r[2].matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1] ?? '', 'r'), i = ref ? column(ref) : row.length, type = attr(c[1] ?? '', 't');
        if (i >= MAX_COLUMNS) continue;
        const raw = c[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? '';
        while (row.length < i) row.push('');
        row[i] = cellText(type === 's' ? strings[+raw] ?? '' : type === 'inlineStr' ? runs(c[2] ?? '') : type === 'str' || type === 'd' ? xmlText(raw)
          : type === 'e' || raw === '' ? '' : dateStyle[+attr(c[1] ?? '', 's')] ? excelDate(+raw, from1904) : String(+(+raw).toPrecision(12)));
      }
      rows.push(row);
    }
    return [rows.filter((r) => r.some((x) => x !== ''))];
  });
}
