// The lab's import screen. Reading a file and recognising its columns happens in supabase/functions/_shared
// (table.ts, import.ts), with tests. This screen shows what was understood and asks what the file does not say.
import { useMemo, useState } from 'react';
import { useStore, type ImportResult } from '../data/store';
import { METRICS, metric } from '../data/metrics';
import { forSearch } from '../data/text';
import { Icon, aName, fmtDate, mLabel } from '../ui/ui';
import { readTables, type FileProblem } from '../../../supabase/functions/_shared/table.ts';
import { SPEC, choose, codeIn, fits, readFile, toRows, type Choices, type Found, type Note, type Order, type Sheet, type Skipped } from '../../../supabase/functions/_shared/import.ts';

const MAX_FILE = 5_000_000;
const today = () => new Date().toISOString().slice(0, 10);

/** Made-up results, written the way TecnoBody's own programs write them on an Italian computer. */
const sample = () => {
  const [y, m, d] = today().split('-');
  return `Cognome;Nome;Peso [kg];Data prova;CMJ altezza [cm];Area ellisse SX [mm²];Area ellisse DX [mm²];Perimetro SX [mm];Coppia max estensione ginocchio SX [Nm];Coppia max estensione ginocchio DX [Nm];Tempo di reazione [s]
Farid A360-0125;Salma;58,0;${d}/${m}/${y} 10:35;33,0;312,4;280,2;1204,5;142,7;149,6;0,389
Saleh A360-0140;Omar;78,0;${d}/${m}/${y} 11:10;46,4;;;;257,4;266,0;0,340
Hassan A360-0999;Karim;61,5;${d}/${m}/${y} 11:45;29,1;701,3;688,0;1310,2;129,2;135,3;0,410`;
};

const PROBLEM: Record<FileProblem, [string, string]> = {
  pdf: ['A PDF cannot be read into results. In the TecnoBody software choose Export (CSV or Excel) instead of Print.', 'ملف الـPDF مينفعش يتقري كنتايج. من برنامج TecnoBody اختار تصدير (CSV أو Excel) بدل الطباعة.'],
  old_excel: ['This is the old Excel format (.xls). Open it in Excel, save it as .xlsx or CSV, and choose it again.', 'دي صيغة إكسل القديمة (‎.xls). افتحه في إكسل، احفظه ‎.xlsx أو CSV، واختاره تاني.'],
  too_big: ['This file is too big (5 MB at most).', 'الملف ده كبير (5 ميجا بالكتير).'],
  unreadable: ['This file could not be read. Export it again as CSV or Excel.', 'الملف ده متقراش. صدّره تاني CSV أو Excel.'],
};
const NOTE: Record<Note, [string, string]> = {
  other: ['Recognised, not stored', 'معروف، بس مش بنحفظه'],
  which_jump: ['The file does not say which jump. Choose it.', 'الملف مش بيقول أنهي قفزة. اختارها.'],
  one_leg: ['We store it only on one leg. If it was, choose it.', 'بنحفظها على رجل واحدة بس. لو كانت كده، اختارها.'],
  eyes_closed: ['Eyes closed. We store the test with open eyes.', 'العين مقفولة. إحنا بنحفظ الاختبار والعين مفتوحة.'],
  speed: ['Not at 60°/s, so not our strength test', 'مش على سرعة 60°/ث، فمش اختبار القوة بتاعنا'],
  isometric: ['Pushing without moving, so another test', 'شد من غير حركة، يعني اختبار تاني'],
  force: ['A force. We store torque: Nm or Nm/kg.', 'دي قوة. إحنا بنحفظ العزم: Nm أو Nm/kg.'],
  wall: ['Distance to the wall. We store the angle.', 'المسافة من الحيطة. إحنا بنحفظ الزاوية.'],
};
const KIND: Partial<Record<Found['kind'], [string, string]>> = {
  code: ['Athlete ID', 'رقم الرياضي'], date: ['Test date', 'تاريخ الاختبار'], device: ['Device', 'الجهاز'], mass: ['Body weight', 'الوزن'], person: ['Name', 'الاسم'],
};
const WHY: Record<Skipped['reason'], [string, string]> = {
  code: ['no Athlete ID', 'مفيش رقم رياضي'], date: ['not a possible date', 'تاريخ مش ممكن'], number: ['not a number', 'مش رقم'],
  range: ['not a possible result', 'نتيجة مش ممكنة'], mass: ['needs the body weight', 'محتاجة الوزن'],
};
const SIDED = ['cod505', 'sway', 'kneeExt', 'hipRom', 'ankleRom'];

// What the tester chose for a column is remembered on this device, so it is asked once.
const CHOICES_KEY = 'a360-import-columns';
const remembered = (): Choices => { try { return JSON.parse(localStorage.getItem(CHOICES_KEY) ?? '{}') as Choices; } catch { return {}; } };
const remember = (c: Choices) => { try { localStorage.setItem(CHOICES_KEY, JSON.stringify(c)); } catch { /* private window: asked again next time */ } };
const goesTo = (f: Found) => (f.metric ? [f.metric, f.side].filter(Boolean).join(' ') : f.kind === 'date' || f.kind === 'person' ? f.kind : 'ignore');

export function Import() {
  const s = useStore();
  const [file, setFile] = useState<{ name: string; sheet: Sheet } | null>(null);
  const [problem, setProblem] = useState<FileProblem | null>(null);
  const [choices, setChoices] = useState(remembered);
  const [order, setOrder] = useState<Order>();
  const [date, setDate] = useState('');
  const [people, setPeople] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ImportResult | null>(null);

  const load = async (name: string, bytes: Uint8Array) => {
    setDone(null); setProblem(null); setFile(null); setOrder(undefined); setDate(''); setPeople({});
    try { setFile({ name, sheet: readFile(await readTables(bytes)) }); }
    catch (e) { const p = (e as Error).message; setProblem(p in PROBLEM ? (p as FileProblem) : 'unreadable'); }
  };
  const pick = async (f?: File) => { if (f) { if (f.size > MAX_FILE) { setFile(null); setProblem('too_big'); } else await load(f.name, new Uint8Array(await f.arrayBuffer())); } };

  const sheet = useMemo(() => file && choose(file.sheet, choices), [file, choices]);
  const read = useMemo(() => sheet && toRows(sheet, { order, date: date || undefined, code: codeIn(file!.name), people }), [sheet, order, date, people, file]);
  const known = useMemo(() => new Set(s.db.athletes.map((a) => a.code)), [s.db.athletes]);
  const unknown = [...new Set(read?.rows.filter((r) => !known.has(r.code)).map((r) => r.code))];
  const ready = read?.rows.filter((r) => known.has(r.code)) ?? [];
  const setChoice = (j: number, to: string) => {
    const next = { ...choices, [file!.sheet.head[j]]: to };
    if (to === goesTo(file!.sheet.columns[j])) delete next[file!.sheet.head[j]];
    setChoices(next); remember(next); setDone(null);
  };

  return (
    <div className="col">
      <h1>{s.tr('Import TecnoBody results', 'استيراد نتايج TecnoBody')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Choose the file exported from the TecnoBody software: CSV, text or Excel. Tests, units, dates and left or right are recognised, in English or Italian.', 'اختار الملف المتصدر من برنامج TecnoBody: CSV أو نص أو Excel. الاختبارات والوحدات والتواريخ والشمال واليمين بتتعرف لوحدها، بالإنجليزي أو الإيطالي.')}</p>
      <div className="row wrap">
        <label className="btn pri"><Icon n="upload" s={16} />{s.tr('Choose file', 'اختار ملف')}<input type="file" accept=".csv,.txt,.tsv,.xlsx,.xls,.pdf" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <button className="btn" onClick={() => void load('sample-export.csv', new TextEncoder().encode(sample()))}>{s.tr('Use a sample file', 'استخدم ملف تجريبي')}</button>
      </div>
      {problem && <div className="banner ac" role="alert">{s.tr(...PROBLEM[problem])}</div>}
      {!file && <p className="sm mu" style={{ margin: 0 }}>{s.tr('Tip: type the Athlete ID (like A360-0125) after the surname in the TecnoBody software. Every file then says whose results it holds.', 'نصيحة: اكتب رقم الرياضي (زي A360-0125) بعد اسم العيلة في برنامج TecnoBody. كده كل ملف بيقول النتايج دي بتاعة مين.')}</p>}

      {file && sheet && read && <>
        {read.people.map((name) => <Who key={file.name + name} name={name} lines={sheet.body.length} code={people[name]} pick={(code) => setPeople({ ...people, [name]: code })} />)}
        {read.needsDate && <label className="f">{s.tr('The file has no date. When was the test?', 'الملف مفيهوش تاريخ. الاختبار كان إمتى؟')}<input className="in" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        {!read.sureOrder && <DayFirst sheet={sheet} order={read.order} set={setOrder} />}
        <Columns file={file} sheet={sheet} units={read.units} set={setChoice} />
        {unknown.length > 0 && <div className="banner ac"><Icon n="lock" s={16} /><div>{s.tr('Unknown Athlete IDs will be skipped, never guessed:', 'أرقام الرياضيين غير المعروفة هتتساب، عمرنا ما بنخمن:')} <b dir="ltr">{unknown.join(', ')}</b></div></div>}
        {read.skipped.length > 0 && <div className="banner ac"><div>{s.tr('These cells will be skipped:', 'الخانات دي هتتساب:')} {read.skipped.slice(0, 6).map((x, i) => <div key={i} className="xs"><bdi>{x.column}: {x.text || '—'}</bdi> · {s.tr(...WHY[x.reason])} ({s.tr('line', 'سطر')} {x.line})</div>)}{read.skipped.length > 6 && <div className="xs mu">+{read.skipped.length - 6}</div>}</div></div>}
        {!sheet.columns.some((f) => f.metric) && <div className="banner">{sheet.columns.some((f) => f.note && f.note !== 'other')
          ? s.tr('Nothing is saved until you choose a test for a column above.', 'مفيش حاجة هتتحفظ لحد ما تختار اختبار لعمود من اللي فوق.')
          : s.tr('No test in this file is one we store. Walking files (Walker View) are recognised but not saved yet.', 'مفيش في الملف ده اختبار بنحفظه. ملفات المشي (Walker View) معروفة بس لسه مش بتتحفظ.')}</div>}
        {read.trials > 0 && <p className="xs mu" style={{ margin: 0 }}>{s.tr('Several tries of one test on one day become one result: the best one, or the average for sway and reaction.', 'لو في كذا محاولة لنفس الاختبار في نفس اليوم بيبقوا نتيجة واحدة: الأحسن، أو المتوسط في التمايل وزمن رد الفعل.')}</p>}
        <button className="btn pri" disabled={!ready.length || s.busy || !!done} onClick={async () => { const r = await s.importResults(read.rows, file.name); if (r) setDone(r); }}>{s.tr('Import', 'استيراد')} {ready.length} {s.tr('values as drafts', 'قيمة كمسودات')}</button>
        {done && <div className="banner sp"><div>{[
          (done.created > 0 || (!done.added && !done.same)) && `${done.created} ${s.tr('test sessions created as private drafts.', 'جلسة اختبار اتعملت كمسودات خاصة.')}`,
          done.added > 0 && s.tr(`Drafts of the same day completed: ${done.added}.`, `مسودات من نفس اليوم اتكملت: ${done.added}.`),
          done.same > 0 && s.tr(`Values that were already there: ${done.same}. Nothing is stored twice.`, `قيم كانت موجودة قبل كده: ${done.same}. مفيش حاجة بتتحفظ مرتين.`),
          done.unmatched.length > 0 && s.tr(`Skipped, because the ID is unknown or the athlete no longer allows new results: ${done.unmatched.join(', ')}.`, `اتسابت، لأن الرقم مش معروف أو الرياضي وقف حفظ نتايج جديدة: ${done.unmatched.join('، ')}.`),
        ].filter(Boolean).join(' ')} <a href="#/results">{s.tr('Review and publish', 'راجع وانشر')}</a></div></div>}
      </>}
    </div>
  );
}

/** Every column with its first values and the test it goes to. Columns nobody needs to look at are folded away. */
function Columns({ file, sheet, units, set }: { file: { name: string; sheet: Sheet }; sheet: Sheet; units: (string | undefined)[]; set(j: number, to: string): void }) {
  const s = useStore();
  const quiet = (f: Found) => f.kind === 'ignore' || f.kind === 'birth' || (f.kind === 'known' && f.note === 'other');
  const all = sheet.head.map((h, j) => ({ h, j, f: sheet.columns[j], was: file.sheet.columns[j] }));
  const main = all.filter((c) => !(quiet(c.f) && quiet(c.was))), rest = all.filter((c) => !main.includes(c));
  const says = ({ f, was, j }: typeof all[number]) => {
    if (was.note && !f.metric) return s.tr(...NOTE[was.note]);
    if (!f.metric) return '';
    const unit = f.unit ?? units[j], to = SPEC[f.metric];
    if (unit === to.perKg) return s.tr(`${unit}, divided by the body weight`, `${unit}، مقسومة على الوزن`);
    if (!f.unit && units[j]) return s.tr(`No unit in the file, read as ${unit}`, `الملف مش كاتب الوحدة، اتقرت ${unit}`);
    return unit && unit !== to.unit ? s.tr(`${unit}, saved as ${to.unit}`, `${unit}، بتتحفظ ${to.unit}`) : '';
  };
  const table = (list: typeof all) => (
    <table className="tbl map">
      <thead><tr><th>{s.tr('Column in the file', 'العمود في الملف')}</th><th>{s.tr('Goes to', 'هيتحط في')}</th></tr></thead>
      <tbody>{list.map((c) => { const { h, j, f } = c, fixed = KIND[f.kind], note = says(c); return (
        <tr key={j}>
          <td><b className="sm"><bdi>{h || '—'}</bdi></b><div className="xs mu"><bdi>{[...new Set(sheet.body.slice(0, 20).map((r) => r[j]).filter(Boolean))].slice(0, 3).join(' | ') || '—'}</bdi></div></td>
          <td>{fixed && f.kind !== 'date' && f.kind !== 'person' ? <span className="sm">{s.tr(...fixed)}</span> : (
            <select className="in" style={{ minHeight: 38, padding: '4px 8px', fontSize: 13 }} aria-label={h} value={goesTo(f)} onChange={(e) => set(j, e.target.value)}>
              <option value="ignore">{s.tr('Not saved', 'مش هيتحفظ')}</option>
              <option value="date">{s.tr(...KIND.date!)}</option>
              <option value="person">{s.tr(...KIND.person!)}</option>
              {METRICS.filter((m) => fits(m.key, f.unit)).flatMap((m) => ['', ...(SIDED.includes(m.key) ? ['L', 'R'] : [])].map((side) => (
                <option key={m.key + side} value={[m.key, side].filter(Boolean).join(' ')}>{side && `${side === 'L' ? s.tr('Left', 'شمال') : s.tr('Right', 'يمين')} · `}{mLabel(m.key, s.lang)} ({metric(m.key).unit})</option>)))}
            </select>)}
            {note && <div className="xs mu" style={{ marginTop: 4 }}>{note}</div>}</td>
        </tr>); })}</tbody>
    </table>);
  return (
    <div className="card" style={{ padding: 6 }}>
      <div className="xs mu" style={{ padding: 6 }}><bdi>{file.name}</bdi> · {sheet.body.length} {s.tr('lines', 'سطر')}</div>
      {table(main)}
      {rest.length > 0 && <details style={{ padding: 6 }}><summary className="sm mu" style={{ cursor: 'pointer' }}>{s.tr('Columns that are not saved', 'أعمدة مش بتتحفظ')}: {rest.length}</summary>{table(rest)}</details>}
    </div>
  );
}

/** Results without an Athlete ID: the tester says whose they are. The name in the file only starts the search. */
function Who({ name, lines, code, pick }: { name: string; lines: number; code?: string; pick(code: string): void }) {
  const s = useStore();
  const [q, setQ] = useState(name);
  const words = forSearch(q).split(' ').filter(Boolean);
  const hits = words.length ? s.db.athletes.filter((a) => { const text = forSearch([a.firstName, a.lastName, a.firstNameAr, a.lastNameAr, a.code].join(' ')); return words.every((w) => text.includes(w)); }) : [];
  const chosen = s.db.athletes.find((a) => a.code === code);
  return (
    <div className="card" data-who={name}>
      <b>{name ? <>{s.tr('Whose results are these?', 'النتايج دي بتاعة مين؟')} <bdi>{name}</bdi></> : s.tr(`The file does not say whose results these are. All ${lines} lines go to one athlete:`, `الملف مش بيقول النتايج دي بتاعة مين. الـ${lines} سطر كلهم هيروحوا لرياضي واحد:`)}</b>
      {chosen ? <div className="row sb" style={{ marginTop: 8 }}><span>✓ {aName(chosen, s.lang)} <span className="xs mu">{chosen.code}</span></span><button className="btn sm" onClick={() => pick('')}>{s.tr('Change', 'غيّر')}</button></div> : <>
        <input className="in" type="search" style={{ marginTop: 8 }} placeholder={s.tr('Name or Athlete ID', 'الاسم أو رقم الرياضي')} aria-label={s.tr('Name or Athlete ID', 'الاسم أو رقم الرياضي')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="col" style={{ gap: 6, marginTop: 8 }}>
          {hits.slice(0, 5).map((a) => <button key={a.id} className="btn sm" onClick={() => pick(a.code)}>{aName(a, s.lang)} · {a.code} · {fmtDate(a.dob, s.lang)}</button>)}
          {!hits.length && q && <span className="sm mu">{s.tr('No athlete matches. Nothing is saved for this name until you choose.', 'مفيش رياضي مطابق. مفيش حاجة هتتحفظ للاسم ده لحد ما تختار.')}</span>}
        </div></>}
    </div>
  );
}

/** 01/02/2026 can be 1 February or 2 January, and nothing else in the file tells. */
function DayFirst({ sheet, order, set }: { sheet: Sheet; order: Order; set(o: Order): void }) {
  const s = useStore();
  const j = sheet.columns.findIndex((f) => f.kind === 'date');
  const [text, a, b] = sheet.body.map((r) => (r[j] ?? '').match(/^(\d{1,2})\D(\d{1,2})\D(\d{4})/)).find((x) => x && x[1] !== x[2]) ?? [];
  if (!text) return null;
  const say = (d: string, m: string) => fmtDate(`${text.slice(-4)}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, s.lang);
  return (
    <div className="card">
      <b className="sm">{s.tr('Which day is', 'أنهي يوم ده:')} <bdi>{text}</bdi>{s.tr('?', '')}</b>
      <div className="seg" style={{ marginTop: 8 }}>{([['DMY', say(a, b)], ['MDY', say(b, a)]] as [Order, string][]).map(([o, l]) => <button key={o} className={order === o ? 'on' : ''} aria-pressed={order === o} onClick={() => set(o)}>{l}</button>)}</div>
    </div>
  );
}
