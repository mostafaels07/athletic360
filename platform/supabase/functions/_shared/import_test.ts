// Made-up files and people. The names, units and layouts are the ones TecnoBody's devices are described with in
// published studies and in its own pictures of reports; no original export file is public. See platform/README.md.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { choose, codeIn, dateOrder, nameOf, readFile, toDate, toNumber, toRows, type Options, type Result } from './import.ts';
import { readTables } from './table.ts';
import { bytes, xlsx } from './table_fixture.ts';

const read = async (file: string | Uint8Array, opt?: Options) => { const sheet = readFile(await readTables(typeof file === 'string' ? bytes(file) : file)); return { sheet, ...toRows(sheet, opt) }; };
const short = (r: Result) => r.rows.map((x) => [x.code.slice(-3), x.date.slice(5), x.metric + (x.side ?? ''), x.value].join(' '));

Deno.test('names: English and Italian, with units and sides', () => {
  const tells = (label: string) => { const f = nameOf(label); return [f.metric ?? f.note ?? f.kind, f.side, f.unit].filter(Boolean).join(' '); };
  const want: Record<string, string> = {
    CMJ_height_cm: 'cmj cm', 'Counter Movement Jump - Height [cm]': 'cmj cm', CMJ_height_cm_2: 'cmj cm', 'SJ height': 'sj', 'CMJ peak power (W/kg)': 'peakPower W/kg',
    'Sprint 10 m': 'sprint10', '0-10 m (s)': 'sprint10 s', '10-20 m (s)': 'other s', '20m_time_s': 'sprint20 s', '5-0-5 L (s)': 'cod505 L s', 'Reaction time [ms]': 'reaction ms', 'Tempo di reazione (s)': 'reaction s',
    'Area ellisse SX (mm²)': 'sway L mm²', 'Ellipse area right [mm^2]': 'sway R mm²', One_leg_sway_area_mm2: 'sway mm²', 'Perimetro SX [mm]': 'other L mm',
    'Quadriceps peak torque 60°/s L [Nm]': 'kneeExt L Nm', 'Coppia massima estensione ginocchio DX (Nm/kg)': 'kneeExt R Nm/kg', Knee_ext_L_Nm_kg: 'kneeExt L Nm/kg', 'Hamstring peak torque L': 'other L',
    'Rotazione interna anca SX (°)': 'hipRom L °', 'Ankle dorsiflexion R (°)': 'ankleRom R °', 'Lancio palla medica (m)': 'mbThrow m',
    'Data prova': 'date', 'Data di nascita': 'birth', Cognome: 'person', 'Peso [kg]': 'mass kg', 'Altezza [cm]': 'height cm', 'Patient ID': 'code', Notes: 'ignore',
    // The same measurement done another way is not the test we store.
    'Jump height (m)': 'which_jump m', 'Max relative power (W/kg)': 'which_jump W/kg', 'Ellipse area (mm²)': 'one_leg mm²', 'Area ellisse OC SX (mm²)': 'eyes_closed L mm²',
    'Quadriceps peak torque 180°/s L [Nm]': 'speed L Nm', 'Isometric knee extension L (Nm)': 'isometric L Nm', 'Knee extension L (N/kg)': 'force L N/kg', 'Knee to wall L (cm)': 'wall L cm', 'CMJ asymmetry (%)': 'other %',
  };
  for (const [label, is] of Object.entries(want)) assertEquals(tells(label), is, label);
});

Deno.test('numbers, dates and Athlete IDs', () => {
  assertEquals([toNumber('1.012,4', true), toNumber('33,4', false), toNumber('1,012', false), toNumber('1,012', true), toNumber('0.389', true), toNumber('58 kg', true), toNumber('24/12', true), toNumber('abc', true)], [1012.4, 33.4, 1012, 1.012, 0.389, 58, null, null]);
  assertEquals([toDate('24/12/2026 10:35', 'DMY'), toDate('5/1/2027', 'DMY'), toDate('1/5/2027', 'MDY'), toDate('2026-12-24', 'DMY'), toDate('24 dic 2026', 'DMY'), toDate('46380', 'DMY'), toDate('31/02/2027', 'DMY')],
    ['2026-12-24', '2027-01-05', '2027-01-05', '2026-12-24', '2026-12-24', '2026-12-24', null]);
  assertEquals([dateOrder(['1/2/2027', '24/12/2026']), dateOrder(['12/24/2026']), dateOrder(['1/2/2027'])], [{ order: 'DMY', sure: true }, { order: 'MDY', sure: true }, { order: 'DMY', sure: false }]);
  assertEquals([codeIn('Farid A360-0125'), codeIn('a360 0125'), codeIn('Farid')], ['A360-0125', 'A360-0125', null]);
  // Unicode tricks: what looks like an ID either is that ID or is none, never half of it.
  assertEquals(['A360-٠١٢٥', 'A360-01\u200B25', '\u202EA360-0125', 'x_A360-0125', 'A360-0125۴', 'A360-0125４', 'A360-0125а', 'А360-0125', 'A360-０１２５', 'A360-012𝟓', 'éA360-0125'].map(codeIn),
    ['A360-0125', 'A360-0125', 'A360-0125', 'A360-0125', 'A360-01254', null, null, null, null, null, null]);
});

Deno.test('balance platform, saved on an Italian computer: IDs in the surname, decimal commas, left and right', async () => {
  const r = await read('\uFEFFCognome;Nome;Data di nascita;Peso [kg];Data prova;Area ellisse SX [mm²];Area ellisse DX [mm²];Perimetro SX [mm]\r\nFarid A360-0125;Salma;18/04/2007;58,5;24/12/2026 10:35;1.012,4;858,2;1204,5\r\nSaleh A360-0140;Omar;09/11/2005;78,0;24/12/2026 11:10;512,7;0;998,2');
  assertEquals(short(r), ['125 12-24 swayL 1012.4', '125 12-24 swayR 858.2', '140 12-24 swayL 512.7']);
  assertEquals([r.skipped, r.people, r.needsDate], [[], [], false]);
});

Deno.test('jump file for one person: details above the table, metres, best of the trials', async () => {
  const file = 'Name;Salma Farid\nWeight [kg];58\nDate;24/12/2026\n\nTrial;CMJ height (m);CMJ max power (W);Max force (N)\n1;0,31;2215;1180\n2;0,33;2314;1210';
  const asked = await read(file);
  assertEquals([asked.rows, asked.people], [[], ['Salma Farid']]); // it never guesses who that is
  const r = await read(file, { people: { 'Salma Farid': 'A360-0125' } });
  assertEquals(short(r), ['125 12-24 cmj 33', '125 12-24 peakPower 39.897']);
  assertEquals(r.trials, 2);
});

Deno.test('strength machine in Excel: two lines of names, torque divided by body weight', async () => {
  const cell = (ref: string, v: string | number) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const line = (n: number, cells: (string | number)[]) => `<row r="${n}">${cells.map((v, i) => (v === '' ? '' : cell('ABCDEF'[i] + n, v))).join('')}</row>`;
  const file = await xlsx([line(1, ['', '', '', 'Knee extension 60°/s']) + line(2, ['Athlete ID', 'Date', 'Weight [kg]', 'Left [Nm]', 'Right [Nm]']) + line(3, ['A360-0125', '2026-12-24', 58, 142.7, 149.6]) + line(4, ['A360-0140', '2026-12-24', '', 257, 266]),
    line(1, ['Athlete ID', 'Date', 'Knee extension 180°/s L [Nm]']) + line(2, ['A360-0125', '2026-12-24', 101])]);
  const r = await read(file);
  assertEquals(short(r), ['125 12-24 kneeExtL 2.46', '125 12-24 kneeExtR 2.579']);
  assertEquals(r.skipped.map((s) => [s.line, s.reason]), [[2, 'mass'], [2, 'mass']]);
  assert(r.sheet.columns.some((c) => c.note === 'speed'), 'the second sheet is there too');
});

Deno.test('printed report as a list: one name per line, left and right beside it', async () => {
  const r = await read('STABILOMETRIA MONOPODALICA\nNome;Salma Farid\nData;24/12/2026 10:35\nAltezza [cm];168\n;SX;DX;▲%\nArea ellisse (mm²);612;580;5\nPerimetro (mm);1204;1101;9', { code: 'A360-0125' });
  assertEquals(short(r), ['125 12-24 swayL 612', '125 12-24 swayR 580']);
});

Deno.test('a list with a column per date, a block per leg, and one result per line', async () => {
  assertEquals(short(await read('A360-0125\nTest,12/09/2026,24/12/2026\nCMJ (cm),31.2,33\n10 m sprint (s),2.05,1.98')), ['125 09-12 cmj 31.2', '125 09-12 sprint10 2.05', '125 12-24 cmj 33', '125 12-24 sprint10 1.98']);
  assertEquals(short(await read('A360-0125\nDate: 24/12/2026\nLeft leg\nEllipse area (mm²);612\nRight leg\nEllipse area (mm²);580')), ['125 12-24 swayL 612', '125 12-24 swayR 580']);
  assertEquals(short(await read('Athlete ID;Date;Parameter;Side;Value;Unit\nA360-0125;24/12/2026;Ellipse area;Left;612;mm²\nA360-0125;24/12/2026;Ellipse area;Right;580;mm²\nA360-0140;23/12/2026;CMJ height;;0,46;m')), ['125 12-24 swayL 612', '125 12-24 swayR 580', '140 12-23 cmj 46']);
});

Deno.test('no unit in the file: metres and seconds are recognised by their size, and it says so', async () => {
  const r = await read('ID\tDate\tCMJ\tReaction time\nA360-0125\t12/24/2026\t0.33\t0.389\nA360-0125\t12/24/2026\t0.31\t0.401');
  assertEquals([short(r), r.units, r.order], [['125 12-24 cmj 33', '125 12-24 reaction 395'], [undefined, undefined, 'm', 's'], 'MDY']);
});

Deno.test('what the tester chooses wins, but never against the unit', async () => {
  const { sheet } = await read('ID;Esame;Jump height (m);Max force (N);Knee extension L (N/kg)\nA360-0125;24/12/2026;0,33;1180;4,1');
  assertEquals(sheet.columns.map((c) => c.kind), ['code', 'date', 'known', 'known', 'known']);
  assertEquals(short(toRows(choose(sheet, { 'Jump height (m)': 'sj', 'Max force (N)': 'cmj', 'Knee extension L (N/kg)': 'kneeExt L' }))), ['125 12-24 sj 33']);
  assertEquals(short(toRows(choose(sheet, { 'Jump height (m)': 'ignore', constructor: 'cmj' }))), []);
});

Deno.test('gait files have nothing we store, and nothing is guessed', async () => {
  const r = await read('Athlete ID,Date,Step length L (cm),Cadence (step/min),Ankle ROM left\nA360-0125,24/12/2026,61,112,24');
  assertEquals([r.rows, r.sheet.columns.map((c) => c.kind)], [[], ['code', 'date', 'known', 'known', 'known']]);
});

Deno.test('wrong cells are left out and listed; a day that can be read two ways is not sure', async () => {
  const r = await read('ID,Date,CMJ (cm)\nA360-0125,01/02/2026,-5\nA360-0125,01/02/2099,30\nSalma,01/02/2026,30\nA360-0125,01/02/2026,abc\nA360-0125,02/01/2026,31');
  assertEquals([short(r), r.skipped.map((s) => [s.line, s.reason]), r.sureOrder], [['125 01-02 cmj 31'], [[1, 'range'], [2, 'date'], [3, 'code'], [4, 'number']], false]);
  assertEquals(short(await read('ID,Date,CMJ (cm)\nA360-0125,02/01/2026,31', { order: 'MDY' })), ['125 02-01 cmj 31']);
  const undated = await read('ID,CMJ (cm)\nA360-0125,31');
  assertEquals([undated.rows, undated.needsDate], [[], true]);
  assertEquals(short(await read('ID,CMJ (cm)\nA360-0125,31', { date: '2026-12-24' })), ['125 12-24 cmj 31']);
});
