import { useState } from 'react';
import { useStore, type MessageState } from '../data/store';
import type { PassportRecord } from '../data/types';
import { activeMembership, isMinor } from '../data/access';
import { metric } from '../data/metrics';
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
