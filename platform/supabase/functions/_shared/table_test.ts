import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { decodeText, parseDelimited, readTables } from './table.ts';
import { bytes, xlsx } from './table_fixture.ts';

Deno.test('text: semicolons with decimal commas, quotes, a byte-order mark and Arabic digits', () => {
  assertEquals(parseDelimited('\uFEFFID;CMJ;note\r\nA360-0125;33,4;"said ""ok""; fine"\r\n\r\n;٣٣٫٤;'), [['ID', 'CMJ', 'note'], ['A360-0125', '33,4', 'said "ok"; fine'], ['', '33.4', '']]);
  assertEquals(parseDelimited('sep=;\n"Area, left";b\n1;2'), [['Area, left', 'b'], ['1', '2']]);
  assertEquals(parseDelimited('Report 1, page 2\na\tb\n1,5\t2\n3\t4,25'), [['Report 1, page 2'], ['a', 'b'], ['1,5', '2'], ['3', '4,25']]);
});

Deno.test('text: UTF-16 and the old Windows code page', () => {
  assertEquals(decodeText(new Uint8Array([0xff, 0xfe, 0x35, 0, 0xb0, 0])), '5°');
  assertEquals(decodeText(new Uint8Array([0x6d, 0x6d, 0xb2])), 'mm²');
});

Deno.test('Excel: text, numbers, dates, empty cells and several sheets', async () => {
  const file = await xlsx([
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>46380</v></c><c r="B2" s="2"><v>46380.4375</v></c><c r="C2"><v>0.30000000000000004</v></c><c r="D2" t="e"><v>#N/A</v></c></row>',
    '', '<row r="1"><c r="B1" t="inlineStr"><is><t>a</t><r><t> b</t></r></is></c></row>',
  ], ['Data &amp; ora', ' CMJ [cm] ']);
  assertEquals(await readTables(file), [[['Data & ora', '', 'CMJ [cm]'], ['2026-12-24', '2026-12-24 10:30', '0.3', '']], [['', 'a b']]]);
});

Deno.test('files it cannot read say why', async () => {
  await assertRejects(() => readTables(bytes('%PDF-1.7')), Error, 'pdf');
  await assertRejects(() => readTables(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0])), Error, 'old_excel');
  await assertRejects(() => readTables(bytes('PK\x03\x04 but not a zip file at all')), Error, 'unreadable');
  await assertRejects(() => readTables(bytes(' \n ')), Error, 'unreadable');
});

Deno.test('a small file that unpacks into something huge is stopped', async () => {
  await assertRejects(async () => readTables(await xlsx([`<row r="1"><c r="A1"><v>1</v></c></row>${' '.repeat(51_000_000)}`])), Error, 'too_big');
});
