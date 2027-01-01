// Unicode tricks, without a browser: the rules for names and phone numbers (src/data/text.ts), and that nothing else in the
// app changes upper and lower case. Usage: node web/checks/text.cjs
// With a database made by the migrations (PGHOST... and PGDATABASE) it also checks that the database answers the same
// for every character, and for 20,000 made-up names and numbers.
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '../src'), root = path.resolve(__dirname, '../../supabase/functions');
const out = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'text-')), 'text.cjs');
require('../node_modules/esbuild').buildSync({ entryPoints: [path.join(src, 'data/text.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' });
const t = require(out); let bad = 0;
const ok = (c, m, more = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' ' + more)); if (!c) bad++; };

// Where letters change case, and why that is harmless. Anything new has to be added here on purpose.
const MAY = { 'src/data/text.ts': 'searching a list', 'src/data/load.ts': 'column names of our own tables', 'src/ui/ui.tsx': 'the initials in a picture', 'src/screens/Join.tsx': 'our own word for a role',
  'functions/_shared/import.ts': 'column names in a file, shown to the tester', 'functions/_shared/table.ts': 'our own names', 'functions/send-messages/index.ts': 'our own names' };
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
const found = [...files(src).map((f) => [f, 'src/' + path.relative(src, f)]), ...files(root).map((f) => [f, 'functions/' + path.relative(root, f)])]
  .filter(([f]) => /to(Locale)?(Lower|Upper)Case/.test(fs.readFileSync(f, 'utf8'))).map(([, n]) => n);
ok(found.every((f) => MAY[f]), 'no new place changes upper or lower case', found.filter((f) => !MAY[f]).join(', '));

const phones = { '01005550125': 1, '٠١٠٠٥٥٥٠١٢٥': 1, '۰۱۰۰۵۵۵۰۱۲۵': 1, '+20 (100) 555-0125': 1, '\u202A+20\u00A0100 555 0125\u202C': 1, '0020 100 555 0125': 1, '０１００５５５０１２５': 0, 'O1005550125': 0, '0100555०125': 0, '+20+1005550125': 0, '': 0, deleted: 0 };
ok(Object.entries(phones).every(([x, y]) => t.normalisePhone(x) === (y ? '+201005550125' : '')), 'a phone number is the right one or none');
ok(!t.samePhone('', '') && !t.samePhone('+441005550125', '01005550125') && t.samePhone('01005550125', '+20 100 555 0125'), 'two numbers are the same only when all of it is');
ok(['محمد عبد الرحمن', 'مُحَمَّد', 'Zoë Müller', 'Işıl Yılmaz', 'Nguyễn Thị Ánh', 'Mona O’Neil-أحمد', '\u0639\u0644\u06CC\u200C\u0631\u0636\u0627'].every((x) => t.nameOk(x) && t.cleanName(x) === x), 'real names stay as they are');
ok(['S\u0430lma', '\u041C\u0430\u0443\u0430', '\u039Caya', '\u200B\u200B', '\u3164', 'May\u0251', '<b>x</b>'].every((x) => !t.nameOk(x)), 'look-alikes and invisible names are refused');
ok(t.cleanName('\u202EMo\u200Bna\u202C  \uFF21del\u2060') === 'Mona Adel' && t.cleanName('أحمـــد') === 'أحمد', 'hidden characters leave a name');

if (process.env.PGHOST && process.env.PGDATABASE) {
  const pool = [...'abZıſKßé٣۴0159 +-()\'،محیىء', '\u0430', '\u200B', '\u200C', '\u202E', '\u0301', '\u0300', '\u0640', '\uFF21', '\uFB01', '\u00A0', '\t', '\u{1F600}', '\uFEFF', '\u064E'];
  const one = []; for (let c = 1; c < 0x30000; c++) if (!(c >= 0xD800 && c < 0xE000)) one.push(String.fromCodePoint(c));
  let n = 7; const rnd = (k) => (n = (n * 1103515245 + 12345) % 2147483648) % k;
  const many = Array.from({ length: 20000 }, () => Array.from({ length: 1 + rnd(12) }, () => pool[rnd(pool.length)]).join(''));
  const all = [...one.map((c) => `a${c}b`), ...many, ...many.map((x) => '+2010055' + x.replace(/[^0-9٣۴ ()\u202E\u200B-]/g, '') + '0125')];
  const sql = `create temp table x (n int, t text); copy x from stdin;\n${all.map((x, i) => `${i}\t${x.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}`).join('\n')}\n\\.\n`
    + `select json_agg(json_build_array(app.name_ok(t, 1, 80), case when app.name_ok(t, 1, 80) then app.clean_name(t) end, app.phone(t)) order by n) from x;`;
  const db = JSON.parse(execFileSync('psql', ['-q', '-At', '-v', 'ON_ERROR_STOP=1'], { input: sql, maxBuffer: 1e9 }).toString());
  // A browser may know newer fancy letters than the database, which then refuses them. Never the other way round.
  const off = all.filter((x, i) => (db[i][0] || db[i][2] !== t.normalisePhone(x) || i >= one.length) && JSON.stringify(db[i]) !== JSON.stringify([t.nameOk(x), t.nameOk(x) ? t.cleanName(x) : null, t.normalisePhone(x)]));
  ok(!off.length, `the database answers the same for ${all.length} texts`, `${off.length}: ${off.slice(0, 5).map((x) => JSON.stringify(x) + JSON.stringify(db[all.indexOf(x)]) + JSON.stringify([t.nameOk(x), t.cleanName(x), t.normalisePhone(x)])).join('  ')}`);
}
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
