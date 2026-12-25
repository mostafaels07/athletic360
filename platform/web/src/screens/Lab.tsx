import { useMemo, useState } from 'react';
import { useStore, type ImportRow, type MessageState } from '../data/store';
import type { PassportRecord } from '../data/types';
import { activeMembership, isMinor } from '../data/access';
import { METRICS, metric } from '../data/metrics';
import { Av, Empty, Icon, Modal, Pill, Stat, aName, fmtDate, fmtDay, fmtTime, fmtVal, mLabel } from '../ui/ui';

/* ---------------- Check-in ---------------- */
export function CheckIn() {
  const s = useStore();
  const slots = new Map(s.db.slots.map((x) => [x.id, x])), athletes = new Map(s.db.athletes.map((x) => [x.id, x]));
  const upcoming = s.db.bookings
    .filter((b) => b.status === 'confirmed' || b.status === 'checked_in')
    .map((b) => ({ b, sl: slots.get(b.slotId)!, a: athletes.get(b.athleteId)! }))
    .filter((x) => x.sl && x.a)
    .sort((x, y) => (x.sl.start < y.sl.start ? -1 : 1));
  const drafts = s.db.records.filter((r) => r.workspaceId === 'ws_lab' && r.visibility === 'private').length;
  return (
    <div className="col">
      <h1>{s.tr('Lab check-in', 'تسجيل الحضور في المعمل')}</h1>
      <div className="grid g3">
        <Stat v={upcoming.length} l={s.tr('Upcoming sessions', 'جلسات جاية')} />
        <Stat v={upcoming.filter((x) => !x.b.safetyCheckDone).length} l={s.tr('Safety check missing', 'فحص الأمان ناقص')} />
        <Stat v={drafts} l={s.tr('Results waiting to publish', 'نتايج مستنية النشر')} sub={activeMembership(s.db, s.session)?.role !== 'reception' && <a href="#/results">{s.tr('Review', 'راجع')}</a>} />
      </div>
      <div className="card" style={{ padding: '4px 14px' }}>
        {upcoming.map(({ b, sl, a }) => (
          <div key={b.id} className="li wrap">
            <div style={{ width: 84 }}><div className="num" style={{ fontSize: 20 }}>{fmtTime(sl.start, s.lang)}</div><div className="xs mu">{fmtDay(sl.start, s.lang)}</div></div>
            <Av name={`${a.firstName} ${a.lastName}`} />
            <div className="grow" style={{ minWidth: 130 }}><div><a href={`#/athlete/${a.id}`}>{aName(a, s.lang)}</a> <span className="xs mu" style={{ display: 'inline-block' }}>{a.code}</span></div><div className="xs mu">{s.lang === 'ar' ? s.db.packages.find((p) => p.id === b.packageId)?.nameAr : s.db.packages.find((p) => p.id === b.packageId)?.name} · {(() => { const l = s.db.locations.find((x) => x.id === sl.locationId); return s.lang === 'ar' ? l?.areaAr : l?.area; })()}</div></div>
            {!b.safetyCheckDone && <Pill k="warn">{s.tr('safety check at desk', 'فحص الأمان عند المكتب')}</Pill>}
            {b.status === 'checked_in' ? <Pill k="ok">✓ {s.tr('checked in', 'حضر')}</Pill> : <button className="btn sm pri" onClick={() => { s.checkIn(b.id); s.say(s.tr('Checked in. Paper health questionnaire at the desk.', 'حضر. استبيان الصحة الورقي عند المكتب.')); }}>{s.tr('Check in', 'تسجيل حضور')}</button>}
          </div>
        ))}
        {!upcoming.length && <Empty>{s.tr('No sessions booked.', 'مفيش جلسات محجوزة.')}</Empty>}
      </div>
    </div>
  );
}

/* ---------------- TecnoBody import ---------------- */
const SAMPLE_DAY = new Date().toISOString().slice(0, 10);
const SAMPLE = `athlete_id,test_date,device,CMJ_height_cm,SJ_height_cm,Sway_area_mm2,Knee_ext_L_Nkg,Knee_ext_R_Nkg,Reaction_ms
A360-0125,${SAMPLE_DAY},TecnoBody,33.0,30.6,268,2.46,2.58,389
A360-0140,${SAMPLE_DAY},TecnoBody,46.4,42.0,,3.30,3.41,340
A360-0999,${SAMPLE_DAY},TecnoBody,29.1,27.0,300,2.10,2.20,410`;

type ColMap = { kind: 'ignore' | 'code' | 'date' | 'device' | 'metric'; metric?: string; side?: 'L' | 'R' };

function guess(h: string): ColMap {
  const x = h.toLowerCase();
  if (/athlete|code|^id$/.test(x)) return { kind: 'code' };
  if (/date/.test(x)) return { kind: 'date' };
  if (/device|system/.test(x)) return { kind: 'device' };
  const side = /(_l_|_l$|left)/.test(x) ? 'L' : /(_r_|_r$|right)/.test(x) ? 'R' : undefined;
  const map: [RegExp, string][] = [[/cmj|counter/, 'cmj'], [/^sj|squat/, 'sj'], [/sway|balance/, 'sway'], [/knee|ext/, 'kneeExt'], [/reac/, 'reaction'], [/10\s*m|sprint_?10/, 'sprint10'], [/20\s*m|sprint_?20/, 'sprint20'], [/505|cod/, 'cod505'], [/power/, 'peakPower'], [/throw|ball/, 'mbThrow'], [/hip/, 'hipRom'], [/ankle/, 'ankleRom'], [/height/, 'height']];
  const m = map.find(([r]) => r.test(x));
  return m ? { kind: 'metric', metric: m[1], side } : { kind: 'ignore' };
}

// The database refuses the same things (check_record): a wrong date, a minus number, or something that is not a number.
const MAX_FILE = 5_000_000;
const valueOk = (v: number) => v >= 0 && v < 100_000;
const dateOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) && d >= '1990-01-01' && Date.parse(d) <= Date.now() + 864e5;

function parseCsv(t: string): string[][] {
  return t.trim().split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim()));
}

export function Import() {
  const s = useStore();
  const [text, setText] = useState('');
  const [file, setFile] = useState('');
  const [maps, setMaps] = useState<ColMap[]>([]);
  const [done, setDone] = useState<{ created: number; unmatched: string[] } | null>(null);
  const table = useMemo(() => (text ? parseCsv(text) : []), [text]);
  const head = table[0] ?? [];
  const body = table.slice(1);
  const load = (t: string, name: string) => { setText(t); setFile(name); setDone(null); setMaps(parseCsv(t)[0]?.map(guess) ?? []); };
  const rows: ImportRow[] = useMemo(() => {
    const ci = maps.findIndex((m) => m.kind === 'code'), di = maps.findIndex((m) => m.kind === 'date'), vi = maps.findIndex((m) => m.kind === 'device');
    if (ci < 0 || di < 0) return [];
    return body.flatMap((r) => maps.map((m, i) => (m.kind === 'metric' && r[i] !== '' && !isNaN(+r[i]) && valueOk(+r[i]) && dateOk(r[di]) ? { code: r[ci], date: r[di], metric: m.metric!, value: +r[i], side: m.side, device: vi >= 0 ? r[vi] : undefined } : null)).filter(Boolean) as ImportRow[]);
  }, [maps, body]);
  const col = (k: ColMap['kind']) => maps.findIndex((m) => m.kind === k);
  const wrong = col('date') < 0 ? [] : body.flatMap((r) => (dateOk(r[col('date')] ?? '') ? maps.flatMap((m, i) => (m.kind === 'metric' && r[i] && !valueOk(+r[i]) ? [`${r[col('code')] ?? ''} ${head[i]}: ${r[i]}`] : [])) : [`${r[col('code')] ?? ''} ${r[col('date')] ?? ''}`]));
  const codes = [...new Set(body.map((r) => r[maps.findIndex((m) => m.kind === 'code')]))];
  const unknown = codes.filter((c) => c && !s.db.athletes.some((a) => a.code === c));
  const ok = maps.some((m) => m.kind === 'code') && maps.some((m) => m.kind === 'date') && maps.some((m) => m.kind === 'metric');

  return (
    <div className="col">
      <h1>{s.tr('Import TecnoBody results', 'استيراد نتايج TecnoBody')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Upload the export file from the TecnoBody software (CSV). Match each column once; the mapping will be fixed to the real file format when we receive the sample.', 'ارفع ملف التصدير من برنامج TecnoBody (CSV). طابق كل عمود مرة واحدة؛ التطابق هيتثبت على شكل الملف الحقيقي لما يوصلنا النموذج.')}</p>
      <div className="row wrap">
        <label className="btn pri"><Icon n="upload" s={16} />{s.tr('Choose file', 'اختار ملف')}<input type="file" accept=".csv,.txt,.tsv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > MAX_FILE) { s.say(s.tr('This file is too big (5 MB at most).', 'الملف ده كبير (5 ميجا بالكتير).')); return; } load(await f.text(), f.name); }} /></label>
        <button className="btn" onClick={() => load(SAMPLE, 'sample-export.csv')}>{s.tr('Use a sample file', 'استخدم ملف تجريبي')}</button>
      </div>
      {head.length > 0 && (
        <>
          <div className="card" style={{ padding: 6 }}>
            <div className="xs mu" style={{ padding: 6 }}>{file} · {body.length} {s.tr('rows', 'صف')}</div>
            <table className="tbl map">
              <thead><tr><th>{s.tr('Column in the file', 'العمود في الملف')}</th><th>{s.tr('Goes to', 'هيتحط في')}</th></tr></thead>
              <tbody>{head.map((h, i) => (
                <tr key={i}>
                  <td><b className="sm" dir="ltr">{h}</b><div className="xs mu" dir="ltr">{body.slice(0, 8).map((r, j) => <span key={j} style={{ color: maps[i]?.kind === 'code' && unknown.includes(r[i]) ? 'var(--ac2)' : undefined }}>{j > 0 && ', '}{r[i] || '—'}</span>)}</div></td>
                  <td><select className="in" style={{ minHeight: 34, padding: '4px 8px', fontSize: 12 }} value={maps[i]?.kind === 'metric' ? `m:${maps[i].metric}:${maps[i].side ?? ''}` : maps[i]?.kind ?? 'ignore'} onChange={(e) => {
                    const v = e.target.value; const n = [...maps];
                    if (v.startsWith('m:')) { const [, mk, sd] = v.split(':'); n[i] = { kind: 'metric', metric: mk, side: (sd || undefined) as 'L' | 'R' | undefined }; } else n[i] = { kind: v as ColMap['kind'] };
                    setMaps(n);
                  }}>
                    <option value="ignore">{s.tr('Ignore', 'تجاهل')}</option>
                    <option value="code">{s.tr('Athlete ID', 'رقم الرياضي')}</option>
                    <option value="date">{s.tr('Test date', 'تاريخ الاختبار')}</option>
                    <option value="device">{s.tr('Device', 'الجهاز')}</option>
                    {METRICS.flatMap((m) => [<option key={m.key} value={`m:${m.key}:`}>{s.lang === 'ar' ? m.ar : m.en} ({m.unit})</option>, ...(m.group === 'strength' ? ['L', 'R'].map((sd) => <option key={m.key + sd} value={`m:${m.key}:${sd}`}>{s.lang === 'ar' ? m.ar : m.en} {sd}</option>) : [])])}
                  </select></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {unknown.length > 0 && <div className="banner ac"><Icon n="lock" s={16} />{s.tr('Unknown Athlete IDs will be skipped, never guessed:', 'أرقام الرياضيين غير المعروفة هتتساب، عمرنا ما بنخمن:')} <b dir="ltr">{unknown.join(', ')}</b></div>}
          {wrong.length > 0 && <div className="banner ac">{s.tr('Not possible, so these will be skipped:', 'قيم مش ممكنة، فهتتساب:')} <span dir="ltr">{wrong.slice(0, 8).join(', ')}{wrong.length > 8 && ` +${wrong.length - 8}`}</span></div>}
          <button className="btn pri" disabled={!ok || !rows.length} onClick={async () => { setDone(await s.importResults(rows, file)); }}>{s.tr('Import', 'استيراد')} {rows.length} {s.tr('values as drafts', 'قيمة كمسودات')}</button>
          {done && <div className="banner sp">{done.created} {s.tr('test sessions created as private drafts.', 'جلسة اختبار اتعملت كمسودات خاصة.')} {done.unmatched.length > 0 && s.tr(`Skipped, because the ID is unknown or the athlete no longer allows new results: ${done.unmatched.join(', ')}.`, `اتسابت، لأن الرقم مش معروف أو الرياضي وقف حفظ نتايج جديدة: ${done.unmatched.join('، ')}.`)} <a href="#/results">{s.tr('Review and publish', 'راجع وانشر')}</a></div>}
        </>
      )}
    </div>
  );
}

/* ---------------- Review and publish ---------------- */
export function Results() {
  const s = useStore();
  const byId = new Map(s.db.athletes.map((a) => [a.id, a]));
  // A result whose athlete is not loaded yet appears as soon as the athlete does.
  const mine = s.db.records.filter((r) => r.workspaceId === 'ws_lab' && byId.has(r.athleteId));
  const drafts = mine.filter((r) => r.visibility === 'private');
  const published = mine.filter((r) => r.visibility === 'published').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10);
  const [open, setOpen] = useState<string | null>(null);
  const r = drafts.find((x) => x.id === open);
  const [told, setTold] = useState<{ athleteId: string; state: 'sending' | MessageState } | null>(null);
  const who = (id: string) => { const a = byId.get(id)!; const n = s.lang === 'ar' && a.firstNameAr ? a.firstNameAr : a.firstName; return { n, to: isMinor(a) ? s.tr(`${n}’s parent`, `ولي أمر ${n}`) : n }; };
  const publish = async (rec: PassportRecord) => {
    setOpen(null);
    if (rec.type !== 'test_result') { await s.publishRecord(rec.id); return; }
    setTold({ athleteId: rec.athleteId, state: 'sending' });
    setTold({ athleteId: rec.athleteId, state: await s.publishRecord(rec.id) });
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="col">
      <h1>{s.tr('Review and publish', 'مراجعة ونشر')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Imported results stay private until a tester checks them. Publishing puts them on the athlete’s passport and tells them on WhatsApp by itself.', 'النتايج المستوردة بتفضل خاصة لحد ما الأخصائي يراجعها. النشر بيحطها في جواز الرياضي ويبلغه على واتساب لوحده.')}</p>
      {told && <Told to={who(told.athleteId).to} name={who(told.athleteId).n} state={told.state} />}
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Drafts', 'مسودات')} <span className="num mu">{drafts.length}</span></h3>
        {drafts.map((d) => { const a = byId.get(d.athleteId)!; return (
          <div key={d.id} className="li"><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow"><div>{aName(a, s.lang)} · {d.label}</div><div className="xs mu">{fmtDate(d.date, s.lang)} · {d.values?.length} {s.tr('values', 'قيم')} · {d.device}</div></div><button className="btn sm" onClick={() => setOpen(d.id)}>{s.tr('Review', 'راجع')}</button></div>
        ); })}
        {!drafts.length && <Empty>{s.tr('Nothing waiting. Import a file to add results.', 'مفيش حاجة مستنية. استورد ملف علشان تضيف نتايج.')}</Empty>}
      </div>
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Recently published', 'اتنشر مؤخراً')}</h3>
        {published.map((d) => { const a = byId.get(d.athleteId)!; return <a key={d.id} className="li click" href={`#/athlete/${a.id}`}><span className="num" style={{ width: 30 }}>{d.label}</span><div className="grow"><div>{aName(a, s.lang)} · {d.title}</div><div className="xs mu">{fmtDate(d.publishedAt, s.lang)}</div></div><Pill k="ok">✓</Pill></a>; })}
      </div>
      <Modal open={!!r} onClose={() => setOpen(null)} title={r ? `${aName(s.db.athletes.find((x) => x.id === r.athleteId), s.lang)} · ${r.label}` : ''}>
        {r && <>
          <table className="tbl"><tbody>{r.values!.map((v, i) => <tr key={i}><td>{mLabel(v.metric, s.lang)}{v.side ? ` (${v.side})` : ''}</td><td className="num" style={{ fontSize: 18 }}>{fmtVal(v.metric, v.value)} <span className="xs mu">{metric(v.metric).unit}</span></td></tr>)}</tbody></table>
          <p className="xs mu">{s.tr('Check values against the device screen before publishing. A correction after publishing creates a new version.', 'راجع القيم مع شاشة الجهاز قبل النشر. أي تصحيح بعد النشر بيعمل نسخة جديدة.')}</p>
          <button className="btn pri block" onClick={() => publish(r)}>{r.type === 'test_result' ? s.tr(`Publish and tell ${who(r.athleteId).to}`, `انشر وبلّغ ${who(r.athleteId).to}`) : s.tr('Publish to passport', 'انشر في الجواز')}</button>
        </>}
      </Modal>
    </div>
  );
}

/** What happened to the WhatsApp message after publishing. */
function Told({ to, name, state }: { to: string; name: string; state: 'sending' | MessageState }) {
  const s = useStore();
  const line = {
    sending: s.tr('Publishing…', 'بيتنشر…'),
    simulated: s.tr(`Published. ${to} would now get this on WhatsApp:`, `اتنشر. ${to} كان هيوصله ده على واتساب:`),
    sent: s.tr(`Published. ${to} was told on WhatsApp.`, `اتنشر. ${to} اتبلغ على واتساب.`),
    waiting: s.tr(`Published. The WhatsApp message to ${to} has not gone out yet; it will be tried again.`, `اتنشر. رسالة الواتساب لـ ${to} لسه ماخرجتش وهنحاول تاني.`),
    none: s.tr('Published to the passport.', 'اتنشر في الجواز.'),
    failed: s.tr('Not published. Please try again.', 'ماتنشرش. جرب تاني.'),
  }[state];
  return (
    <div className="card" role="status" data-told={state}>
      <div className="row"><Icon n={state === 'failed' ? 'x' : 'check'} /><b className="grow">{line}</b>{state === 'simulated' && <Pill k="warn">{s.tr('Simulated', 'تجربة')}</Pill>}</div>
      {state === 'simulated' && <>
        <div className="wa">{s.tr(`${name}’s new test results are ready on Athlete 360°. Open them here:`, `نتايج اختبار ${name} الجديدة جاهزة على Athlete 360°. افتحها من هنا:`)} <u>{s.tr('Open my results', 'افتح النتايج')}</u></div>
        <p className="xs mu" style={{ margin: '8px 0 0' }}>{s.tr('Preview only: no message was sent.', 'تجربة بس: مفيش رسالة اتبعتت.')}</p>
      </>}
    </div>
  );
}

/* ---------------- Testing days (all organisations) ---------------- */
export function Days() {
  const s = useStore();
  return (
    <div className="col">
      <h1>{s.tr('Testing days', 'أيام القياس')}</h1>
      {s.db.testingDays.map((d) => { const ws = s.db.workspaces.find((w) => w.id === d.workspaceId)!; return (
        <div key={d.id} className="card">
          <div className="row sb wrap"><div><h3 style={{ margin: 0 }}>{d.title}</h3><div className="xs mu">{ws.name} · {fmtDate(d.date, s.lang)} · {s.lang === 'ar' ? s.db.locations.find((l) => l.id === d.locationId)?.nameAr : s.db.locations.find((l) => l.id === d.locationId)?.name}</div></div><Pill k="sp">{d.participants.length} {s.tr('approved', 'موافق عليهم')}</Pill></div>
          {d.participants.map((id) => { const a = s.db.athletes.find((x) => x.id === id); return a ? <a key={id} className="li click" href={`#/athlete/${a.id}`}><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow">{aName(a, s.lang)}<div className="xs mu">{a.code}</div></div></a> : null; })}
        </div>
      ); })}
    </div>
  );
}
