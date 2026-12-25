// The standards and comparisons behind the report, without a browser. Usage: node checks/standards.cjs [--table]
// --table prints every standard by age, to compare with the studies named in src/data/norms.ts.
const path = require('path'); const src = path.resolve(__dirname, '../src/data');
const load = (file) => { const m = { exports: {} }; new Function('module', 'exports', require('esbuild').buildSync({ entryPoints: [path.join(src, file)], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text)(m, m.exports); return m.exports; };
const { standardFor, index, standing, change } = load('norms.ts'), { visits, series, compareRows } = load('compare.ts'), { METRICS, SPORTS, metric } = load('metrics.ts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const ON = '2026-12-25', born = (age) => new Date(Date.parse(ON) - age * 365.25 * 864e5).toISOString().slice(0, 10);
const std = (key, sex, age, sport) => standardFor(key, { sex, dob: born(age) }, sport, ON);
const show = (s) => (s ? `${s.low.toFixed(2)} to ${s.high.toFixed(2)}, ${s.en}` : 'none');
const is = (key, sex, age, sport, want) => { const got = show(std(key, sex, age, sport)); ok(got === want, `${key} ${sex} ${age} ${sport}: ${got}${got === want ? '' : ` (expected ${want})`}`); };

if (process.argv.includes('--table')) {
  for (const { key } of METRICS) for (const sport of ['tennis', 'football', 'basketball', 'swimming']) for (const sex of ['M', 'F']) for (let age = 6, was = ''; age <= 70; age++) {
    const now = show(std(key, sex, age + 0.5, sport)); if (now !== was && now !== 'none') console.log(`${key}\t${sport}\t${sex}\t${age}\t${now}`); was = now;
  }
  process.exit(0);
}

// As published, at the middle of a group: percentiles as they are, otherwise mean ± 0.674 standard deviations
is('sprint20', 'M', 8.5, 'swimming', '4.27 to 4.81, Pupils, Mexico'); is('sj', 'F', 10.5, 'tennis', '14.22 to 19.40, Pupils, Mexico');
is('sprint10', 'M', 17.5, 'squash', '1.71 to 1.83, Tennis players'); is('cmj', 'M', 14, 'basketball', '21.85 to 30.39, Basketball, Tunisia');
is('cmj', 'F', 16.4, 'padel', '24.20 to 29.60, Players, Finland'); is('kneeExt', 'F', 25, 'football', '1.88 to 2.54, Athletes, USA');
is('sprint10', 'M', 18.7, 'football', '1.71 to 1.82, Pro footballers'); is('sway', 'F', 21.7, 'tennis', '381.40 to 858.60, Healthy adults');
is('hipRom', 'M', 11.6, 'tennis', '32.91 to 49.09, Children, Denmark'); is('ankleRom', 'F', 25, 'swimming', '32.23 to 39.77, Futsal players');
// The right group: the same sport first, then everybody; nothing where no study fits
is('sprint10', 'F', 24, 'squash', '1.89 to 2.02, Tennis under 18'); is('sprint20', 'F', 13.5, 'football', '3.70 to 4.38, Pupils, Mexico');
for (const [k, sex, age, sport] of [['sprint10', 'M', 25, 'swimming'], ['sprint10', 'M', 9.5, 'tennis'], ['sprint20', 'M', 34, 'squash'], ['hipRom', 'F', 25, 'tennis'], ['sway', 'M', 14, 'squash'], ['kneeExt', 'M', 13, 'football'], ['cod505', 'M', 14, 'squash'], ['reaction', 'F', 25, 'tennis'], ['peakPower', 'M', 25, 'football'], ['mbThrow', 'M', 14, 'tennis'], ['height', 'F', 12, 'tennis']]) is(k, sex, age, sport, 'none');
// Nobody meets an easier speed or jump standard as they grow up
const easier = [];
for (const key of ['sprint10', 'sprint20', 'cmj', 'sj']) for (const sport of Object.keys(SPORTS)) for (const sex of ['M', 'F']) for (let age = 6; age < 17.7; age += 0.1) {
  const a = std(key, sex, age, sport), b = std(key, sex, age + 0.1, sport); if (!a || !b || a.en !== b.en) continue;
  if ((a.low + a.high - b.low - b.high) * (metric(key).better === 'higher' ? 1 : -1) > 1e-9) easier.push(`${key} ${sport} ${sex} ${age.toFixed(1)}`);
}
ok(!easier.length, 'the standard never gets easier with age under 18 ' + easier.slice(0, 5).join('; '));
// Below, at, above: the better side is on the right for every test
const at = (key, v) => standing(index(key, { low: 2, high: 4 }, v));
ok(['cmj', 'sprint10'].map((k) => [1.9, 2, 3, 4, 4.1].map((v) => at(k, v)).join()).join(' | ') === 'below,at,at,at,above | above,at,at,at,below', 'below, at and above, also where lower is better');
ok(change('sprint10', 1.93, 1.88) === 'improved' && change('sprint10', 1.93, 1.89) === 'unchanged' && change('sway', 400, 560) === 'declined' && change('sway', 400, 540) === 'unchanged', 'a change smaller than the typical error is no change');

// Sessions into visits, and results by side
const test = (label, date, ...values) => ({ label, date, type: 'test_result', values: values.map(([metric, value, side]) => ({ metric, value, ...(side && { side }) })) });
const day = visits([test('T10', '2026-12-04T11:00', ['sway', 590, 'R'], ['cmj', 34]), test('T9', '2026-12-04', ['cmj', 33], ['sway', 610, 'L']), test('T8', '2026-11-01', ['cmj', 30])]);
ok(day.length === 2 && day[1].label === 'T10' && series(day, 'cmj').pts.map((p) => p.value).join() === '30,34', 'two files on one day are one visit; the later result counts');
const row = (key, ...tests) => { const r = compareRows(tests).find((x) => x.k === key); return r && [r.of, r.prev?.value, r.cur.value, r.ch].join(); };
ok(row('sway', test('T1', '2026-01-01', ['sway', 700]), test('T2', '2026-02-01', ['sway', 610, 'L'], ['sway', 590, 'R'])) === 'both,700,600,unchanged', 'left and right: their average');
ok(row('sway', test('T1', '2026-01-01', ['sway', 800, 'L'], ['sway', 500, 'R']), test('T2', '2026-02-01', ['sway', 600, 'L'])) === 'L,800,600,improved', 'only the left leg today: compared with the left leg, not with the average');
ok(row('sway', test('T1', '2026-01-01', ['sway', 800, 'L']), test('T2', '2026-02-01', ['sway', 600, 'R'])) === 'R,,600,', 'left before and right today are not compared');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
