import { assertEquals } from 'jsr:@std/assert@1';
import { mapRows, parseDelimited, toIsoDate, type Mapping } from './import.ts';

const KNOWN = ['cmj', 'sj', 'sway', 'kneeExt', 'reaction'];
const MAP: Mapping = {
  code_column: 'athlete_id', date_column: 'test_date', date_format: 'DD/MM/YYYY', device: 'TecnoBody',
  columns: { CMJ_height_cm: { metric: 'cmj' }, Knee_ext_L: { metric: 'kneeExt', side: 'L' }, Knee_ext_R: { metric: 'kneeExt', side: 'R' }, RT_s: { metric: 'reaction', scale: 1000 } },
};

Deno.test('parses semicolon files with decimal commas, quotes and a BOM', () => {
  const t = parseDelimited('\uFEFFathlete_id;test_date;CMJ_height_cm;note\nA360-0125;20/12/2026;33,4;"said ""ok""; fine"\n');
  assertEquals(t, [['athlete_id', 'test_date', 'CMJ_height_cm', 'note'], ['A360-0125', '20/12/2026', '33.4', 'said "ok"; fine']]);
});

Deno.test('dates: formats and impossible dates', () => {
  assertEquals(toIsoDate('2026-12-20', 'YYYY-MM-DD'), '2026-12-20');
  assertEquals(toIsoDate('5/1/2027', 'DD/MM/YYYY'), '2027-01-05');
  assertEquals(toIsoDate('1/5/2027', 'MM/DD/YYYY'), '2027-01-05');
  assertEquals(toIsoDate('31/02/2027', 'DD/MM/YYYY'), null);
});

Deno.test('maps columns, sides and units; skips bad cells with reasons', () => {
  const table = parseDelimited([
    'athlete_id,test_date,CMJ_height_cm,Knee_ext_L,Knee_ext_R,RT_s',
    'a360-0125,20/12/2026,33.0,2.46,2.58,0.389',
    'A360-0140,20/12/2026,,3.30,abc,0.340',
    'Salma,20/12/2026,30,,,',
    'A360-0131,2026-12-20,29,,,',
  ].join('\n'));
  const { rows, skipped } = mapRows(table, MAP, KNOWN);
  assertEquals(rows.filter((r) => r.code === 'A360-0125'), [
    { code: 'A360-0125', date: '2026-12-20', metric: 'cmj', value: 33, side: undefined, device: 'TecnoBody' },
    { code: 'A360-0125', date: '2026-12-20', metric: 'kneeExt', value: 2.46, side: 'L', device: 'TecnoBody' },
    { code: 'A360-0125', date: '2026-12-20', metric: 'kneeExt', value: 2.58, side: 'R', device: 'TecnoBody' },
    { code: 'A360-0125', date: '2026-12-20', metric: 'reaction', value: 389, side: undefined, device: 'TecnoBody' },
  ]);
  assertEquals(rows.filter((r) => r.code === 'A360-0140').length, 2);
  assertEquals(skipped.map((s) => [s.line, s.reason.split(':')[0]]), [[3, 'Not a number'], [4, 'Not an athlete code'], [5, 'Unreadable date "2026-12-20"']]);
});

Deno.test('missing columns are reported, not guessed', () => {
  const { rows, skipped } = mapRows(parseDelimited('code,date\nA360-0125,20/12/2026'), MAP, KNOWN);
  assertEquals(rows, []);
  assertEquals(skipped[0].reason, 'Athlete code column not found');
});

Deno.test('impossible values and dates are reported and left out', () => {
  const { rows, skipped } = mapRows(parseDelimited('athlete_id,test_date,x\nA360-0125,2026-12-20,-5\nA360-0125,2099-01-01,30\nA360-0125,2026-12-20,31'),
    { code_column: 'athlete_id', date_column: 'test_date', date_format: 'YYYY-MM-DD', columns: { x: { metric: 'cmj' } } }, ['cmj']);
  assertEquals(rows.map((r) => r.value), [31]);
  assertEquals(skipped.map((s) => s.line), [2, 3]);
});
