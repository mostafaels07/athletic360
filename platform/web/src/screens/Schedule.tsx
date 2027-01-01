// Lab schedule (opening hours, slots, blocked times, who is booked) and lab team (who runs which location).
import { useState } from 'react';
import { useStore } from '../data/store';
import { ROLE_LABEL, activeMembership } from '../data/access';
import { addDays, cairoDay, cairoTime, cairoToUtc, free, managesSchedule, overlaps, timesFor, weekday } from '../data/schedule';
import type { Booking, Location, Role, ScheduleRule, Slot } from '../data/types';
import { nameOk, normalisePhone } from '../data/text';
import { Av, Empty, Icon, Modal, NameHint, Pill, aName, fmtDate, fmtDay, fmtTime } from '../ui/ui';
import { OpenReports } from './Safety';

const DAYS: [string, string][] = [['Sunday', 'الأحد'], ['Monday', 'الاثنين'], ['Tuesday', 'الثلاثاء'], ['Wednesday', 'الأربعاء'], ['Thursday', 'الخميس'], ['Friday', 'الجمعة'], ['Saturday', 'السبت']];
const WEEK = [6, 0, 1, 2, 3, 4, 5]; // the week starts on Saturday in Egypt

/** Days as a small calendar, one week per row. Days with nothing open are faded, and can only be picked with closedToo. */
export function DayPicker({ from, to, value, open, closedToo, onChange }: { from: string; to: string; value: string; open(day: string): boolean; closedToo?: boolean; onChange(day: string): void }) {
  const s = useStore();
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return (
    <div className="days" role="group" aria-label={s.tr('Day', 'اليوم')}>
      {WEEK.map((d) => <span key={d} aria-hidden="true">{s.lang === 'ar' ? DAYS[d][1].replace(/^ال/, '') : DAYS[d][0].slice(0, 3)}</span>)}
      {days.map((d, i) => { const at = d + 'T12:00:00Z', on = open(d); const [n, month] = fmtDate(d, s.lang, false).split(' '); return (
        <button key={d} data-day={d} className={`day ${d === value ? 'on' : ''} ${on ? '' : 'off'}`} style={i ? undefined : { gridColumnStart: WEEK.indexOf(weekday(d)) + 1 }} disabled={!on && !closedToo} aria-pressed={d === value} aria-label={fmtDay(at, s.lang)} onClick={() => onChange(d)}><b>{n}</b>{month}</button>
      ); })}
    </div>
  );
}

export function LocationTabs({ value, onChange, list }: { value: string; onChange(id: string): void; list: Location[] }) {
  const s = useStore();
  if (list.length < 2) return null;
  return <div className="seg" role="group" aria-label={s.tr('Location', 'المكان')}>{list.map((l) => <button key={l.id} className={l.id === value ? 'on' : ''} onClick={() => onChange(l.id)}>{s.lang === 'ar' ? l.areaAr : l.area}</button>)}</div>;
}

export function Schedule() {
  const s = useStore();
  const labs = s.db.locations.filter((l) => l.kind === 'lab');
  const [picked, setPicked] = useState('');
  const loc = labs.find((l) => l.id === picked) ?? labs.find((l) => managesSchedule(s.db, s.session, l.id)) ?? labs[0];
  const [day, setDay] = useState(cairoDay(new Date()));
  const [open, setOpen] = useState<'' | 'hours' | 'slot' | 'block'>('');
  const [move, setMove] = useState<Booking | null>(null);
  const [drop, setDrop] = useState<Booking | null>(null);
  if (!loc) return <Empty>{s.tr('No locations yet.', 'مفيش أماكن لسه.')}</Empty>;
  const can = managesSchedule(s.db, s.session, loc.id);
  const now = Date.now(), first = cairoDay(new Date());
  const rule = s.db.scheduleRules.find((r) => r.locationId === loc.id);
  const slots = s.db.slots.filter((x) => x.locationId === loc.id && Date.parse(x.start) > now && x.capacity > 0);
  const onDay = slots.filter((x) => cairoDay(x.start) === day);
  const blocks = s.db.scheduleBlocks.filter((b) => b.locationId === loc.id && !b.removedAt && Date.parse(b.end) > now).sort((a, b) => (a.start < b.start ? -1 : 1));
  const live = (x: Slot) => s.db.bookings.filter((b) => b.slotId === x.id && b.status === 'confirmed');
  const stuck = slots.filter((x) => x.blocked).flatMap((x) => live(x).map((b) => ({ b, x })));
  const bosses = s.db.scheduleManagers.filter((x) => x.locationId === loc.id && !x.end).map((x) => s.db.accounts.find((a) => a.id === x.accountId)?.name).filter(Boolean);
  const allDay = blocks.find((b) => Date.parse(b.start) <= Date.parse(cairoToUtc(day, '00:00')) && Date.parse(b.end) >= Date.parse(cairoToUtc(addDays(day, 1), '00:00')));
  const person = (b: Booking, x: Slot, when?: boolean) => { const a = s.db.athletes.find((y) => y.id === b.athleteId); if (!a) return null; return (
    <div key={b.id} className="li wrap" data-booking={b.id}><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow" style={{ minWidth: 130 }}><div>{aName(a, s.lang)}</div><div className="xs mu">{when ? `${fmtDay(x.start, s.lang)} · ${fmtTime(x.start, s.lang)}` : a.code}</div></div>
      {can && <><button className="btn sm" onClick={() => setMove(b)}>{s.tr('Move', 'انقل')}</button><button className="btn sm ghost" onClick={() => setDrop(b)}>{s.tr('Cancel', 'إلغاء')}</button></>}</div>
  ); };
  return (
    <div className="col">
      <h1>{s.tr('Schedule', 'المواعيد')}</h1>
      <LocationTabs list={labs} value={loc.id} onChange={setPicked} />
      <div className="sm mu">{s.lang === 'ar' ? loc.nameAr : loc.name} · {can ? s.tr('You run this schedule.', 'إنت المسؤول عن المواعيد هنا.') : s.tr('View only.', 'للمشاهدة بس.')} {bosses.length > 0 ? `${s.tr('In charge:', 'المسؤول:')} ${bosses.join(', ')}` : ''}</div>
      {can && <div className="row wrap">
        <button className="btn sm pri" onClick={() => setOpen('block')}><Icon n="lock" s={14} />{s.tr('Block time', 'اقفل وقت')}</button>
        <button className="btn sm" onClick={() => setOpen('slot')}><Icon n="plus" s={14} />{s.tr('Add a slot', 'ضيف ميعاد')}</button>
        <button className="btn sm" onClick={() => setOpen('hours')}><Icon n="cal" s={14} />{s.tr('Opening hours', 'ساعات العمل')}</button>
      </div>}
      {stuck.length > 0 && <div className="card" style={{ borderColor: 'var(--warn)' }} data-stuck={stuck.length}>
        <h3>{s.tr('Booked in a blocked time', 'محجوزين في وقت مقفول')} <span className="num mu">{stuck.length}</span></h3>
        <p className="sm mu" style={{ marginTop: 0 }}>{can ? s.tr('Their bookings stand until you move or cancel them. They are told either way.', 'حجوزاتهم زي ما هي لحد ما تنقلها أو تلغيها، وهيتبلغوا في الحالتين.') : s.tr('Waiting for the person in charge to move or cancel them.', 'مستنيين المسؤول ينقلهم أو يلغيهم.')}</p>
        {stuck.map(({ b, x }) => person(b, x, true))}
      </div>}
      <DayPicker from={first} to={addDays(first, (rule?.weeksAhead ?? 4) * 7)} value={day} open={(d) => slots.some((x) => !x.blocked && cairoDay(x.start) === d)} closedToo onChange={setDay} />
      {onDay.map((x) => { const bk = live(x); const own = blocks.find((b) => overlaps(x, Date.parse(b.start), Date.parse(b.end))); return (
        <div key={x.id} className="card" data-slot={cairoTime(x.start)} style={{ padding: '12px 14px' }}>
          <div className="row wrap">
            <div className="grow" style={{ minWidth: 120 }}><span className="num" style={{ fontSize: 26 }}>{fmtTime(x.start, s.lang)}</span><div className="xs mu">{x.minutes} {s.tr('min', 'دقيقة')} · {x.booked} {s.tr('of', 'من')} {x.capacity} {s.tr('booked', 'محجوز')}</div></div>
            {x.blocked ? <Pill k="ac">{s.tr('Blocked', 'مقفول')}{own?.reason ? ` · ${own.reason}` : ''}</Pill> : x.booked >= x.capacity ? <Pill k="warn">{s.tr('Full', 'كامل')}</Pill> : <Pill k="ok">{s.tr('Open', 'مفتوح')}</Pill>}
          </div>
          {can && <div className="row wrap" style={{ marginTop: 10 }}>
            {!x.blocked && <div className="row" style={{ gap: 6 }}><button className="btn sm" aria-label={s.tr('One place less', 'مكان أقل')} disabled={x.capacity <= Math.max(1, x.booked)} onClick={() => s.setSlotCapacity(x.id, x.capacity - 1)}>−</button><span className="sm">{x.capacity} {s.tr('places', 'أماكن')}</span><button className="btn sm" aria-label={s.tr('One place more', 'مكان زيادة')} onClick={() => s.setSlotCapacity(x.id, x.capacity + 1)}>+</button></div>}
            <div className="grow" />
            {x.blocked ? own && Date.parse(own.start) === Date.parse(x.start) && Date.parse(own.end) === Date.parse(x.start) + x.minutes * 6e4 && <button className="btn sm" onClick={() => s.unblockTime(own.id)}>{s.tr('Unblock', 'افتح')}</button>
              : <button className="btn sm" onClick={async () => { if (await s.blockTime({ locationId: loc.id, start: x.start, end: new Date(Date.parse(x.start) + x.minutes * 6e4).toISOString() })) s.say(s.tr('Blocked. Nobody can book it.', 'اتقفل. محدش يقدر يحجزه.')); }}>{s.tr('Block', 'اقفل')}</button>}
          </div>}
          {bk.map((b) => person(b, x))}
          {x.booked > bk.length && s.mode === 'demo' && <div className="xs mu" style={{ marginTop: 8 }}>{x.booked - bk.length} {s.tr('sample bookings', 'حجوزات تجريبية')}</div>}
        </div>
      ); })}
      {!onDay.length && <Empty>{allDay ? s.tr('Blocked all day.', 'مقفول طول اليوم.') : s.tr('Closed: no slots on this day.', 'مقفول: مفيش مواعيد في اليوم ده.')}</Empty>}
      {blocks.length > 0 && <div className="card" style={{ padding: '4px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('Blocked times', 'أوقات مقفولة')}</h3>
        {blocks.map((b) => <div key={b.id} className="li wrap"><Icon n="lock" /><div className="grow" style={{ minWidth: 170 }}><div>{b.reason || s.tr('No reason given', 'من غير سبب')}</div><div className="xs mu">{fmtDay(b.start, s.lang)} {fmtTime(b.start, s.lang)} → {fmtDay(b.end, s.lang)} {fmtTime(b.end, s.lang)}</div></div>{can && <button className="btn sm" onClick={() => { s.unblockTime(b.id); s.say(s.tr('Open for booking again.', 'رجع مفتوح للحجز.')); }}>{s.tr('Unblock', 'افتح')}</button>}</div>)}
      </div>}
      <a className="sm" href="#/days">{s.tr('Testing days for clubs and schools', 'أيام القياس للنوادي والمدارس')}</a>

      {open === 'hours' && <Hours loc={loc.id} rule={rule} onClose={() => setOpen('')} />}
      {open === 'slot' && <AddSlot loc={loc.id} day={day} rule={rule} onClose={() => setOpen('')} />}
      {open === 'block' && <Block loc={loc.id} day={day} onClose={() => setOpen('')} />}
      {move && <Move b={move} onClose={() => setMove(null)} />}
      <Modal open={!!drop} onClose={() => setDrop(null)} title={s.tr('Cancel this booking?', 'تلغي الحجز ده؟')}>
        <p>{s.tr('The athlete, or the parent of a child, is told and asked to pick a new time.', 'الرياضي، أو ولي الأمر، هيتبلغ ويتطلب منه يختار ميعاد جديد.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setDrop(null)}>{s.tr('Keep it', 'سيبه')}</button><button className="btn pri" onClick={() => { s.cancelBooking(drop!.id); setDrop(null); s.say(told(s)); }}>{s.tr('Cancel and tell them', 'إلغي وبلّغه')}</button></div>
      </Modal>
    </div>
  );
}
const told = (s: ReturnType<typeof useStore>) => (s.mode === 'demo' ? s.tr('Done. Told in the app; WhatsApp is simulated here.', 'تم. اتبلغ في التطبيق؛ واتساب هنا تجربة.') : s.tr('Done. They are being told.', 'تم. بيتبلغ دلوقتي.'));

function Hours({ loc, rule, onClose }: { loc: string; rule?: ScheduleRule; onClose(): void }) {
  const s = useStore();
  const [r, setR] = useState<ScheduleRule>(rule ?? { locationId: loc, hours: {}, slotMinutes: 90, capacity: 4, weeksAhead: 4 });
  const set = (d: number, h?: { from: string; to: string }) => { const hours = { ...r.hours }; if (h) hours[String(d)] = h; else delete hours[String(d)]; setR({ ...r, hours }); };
  const perWeek = WEEK.reduce((n, d) => n + timesFor(r, d).length, 0);
  const wrong = Object.values(r.hours).some((h) => !h.from || !h.to || h.to <= h.from);
  const num = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(+v) || lo));
  return (
    <Modal open onClose={onClose} title={s.tr('Opening hours', 'ساعات العمل')}>
      <div className="col" style={{ gap: 6 }}>{WEEK.map((d) => { const h = r.hours[String(d)]; return (
        <div key={d} className="row wrap" style={{ minHeight: 48 }}>
          <label className="row grow" style={{ minWidth: 120, cursor: 'pointer' }}><input type="checkbox" checked={!!h} style={{ width: 18, height: 18, accentColor: 'var(--ac)' }} onChange={(e) => set(d, e.target.checked ? { from: '16:00', to: '20:30' } : undefined)} />{s.tr(...DAYS[d])}</label>
          {h ? <div className="row" dir="ltr" style={{ gap: 6 }}><input className="in" style={{ flex: '0 1 142px', minWidth: 0, padding: '11px 6px' }} type="time" aria-label={`${DAYS[d][0]} from`} value={h.from} onChange={(e) => set(d, { ...h, from: e.target.value })} /><span>–</span><input className="in" style={{ flex: '0 1 142px', minWidth: 0, padding: '11px 6px' }} type="time" aria-label={`${DAYS[d][0]} to`} value={h.to} onChange={(e) => set(d, { ...h, to: e.target.value })} /></div> : <span className="sm mu">{s.tr('Closed', 'مقفول')}</span>}
        </div>
      ); })}</div>
      <div className="hr" />
      <div className="grid g3">
        <label className="f">{s.tr('Slot length', 'مدة الميعاد')}<select className="in" value={r.slotMinutes} onChange={(e) => setR({ ...r, slotMinutes: +e.target.value })}>{[30, 45, 60, 75, 90, 120].map((n) => <option key={n} value={n}>{n} {s.tr('min', 'دقيقة')}</option>)}</select></label>
        <label className="f">{s.tr('Places per slot', 'أماكن في الميعاد')}<input className="in" type="number" min={1} max={50} value={r.capacity} onChange={(e) => setR({ ...r, capacity: num(e.target.value, 1, 50) })} /></label>
        <label className="f">{s.tr('Open for booking', 'مفتوح للحجز')}<select className="in" value={r.weeksAhead} onChange={(e) => setR({ ...r, weeksAhead: +e.target.value })}>{[1, 2, 3, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n} {s.tr('weeks ahead', 'أسابيع قدام')}</option>)}</select></label>
      </div>
      <p className="sm mu">{wrong ? s.tr('Closing time must be after opening time.', 'وقت القفل لازم يكون بعد وقت الفتح.') : `${s.tr('This gives', 'ده بيدي')} ${perWeek} ${s.tr('slots and', 'ميعاد و')} ${perWeek * r.capacity} ${s.tr('places a week. Existing bookings stay.', 'مكان في الأسبوع. الحجوزات الموجودة زي ما هي.')}`}</p>
      <button className="btn pri block" disabled={wrong} onClick={async () => { if (await s.saveScheduleRule(r)) { onClose(); s.say(s.tr('Hours saved. The coming weeks are updated.', 'الساعات اتحفظت والأسابيع الجاية اتحدثت.')); } }}>{s.tr('Save hours', 'احفظ الساعات')}</button>
    </Modal>
  );
}

function AddSlot({ loc, day, rule, onClose }: { loc: string; day: string; rule?: ScheduleRule; onClose(): void }) {
  const s = useStore();
  const [f, setF] = useState({ day, time: '12:00', minutes: rule?.slotMinutes ?? 90, capacity: rule?.capacity ?? 4 });
  return (
    <Modal open onClose={onClose} title={s.tr('Add a slot', 'ضيف ميعاد')}>
      <div className="grid g2">
        <label className="f">{s.tr('Date', 'التاريخ')}<input className="in" type="date" min={cairoDay(new Date())} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
        <label className="f">{s.tr('Time', 'الوقت')}<input className="in" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
        <label className="f">{s.tr('Length', 'المدة')}<select className="in" value={f.minutes} onChange={(e) => setF({ ...f, minutes: +e.target.value })}>{[30, 45, 60, 75, 90, 120].map((n) => <option key={n} value={n}>{n} {s.tr('min', 'دقيقة')}</option>)}</select></label>
        <label className="f">{s.tr('Places', 'الأماكن')}<input className="in" type="number" min={1} max={50} value={f.capacity} onChange={(e) => setF({ ...f, capacity: Math.min(50, Math.max(1, +e.target.value || 1)) })} /></label>
      </div>
      <button className="btn pri block" style={{ marginTop: 14 }} disabled={!f.day || !f.time} onClick={async () => { if (await s.addSlot({ locationId: loc, ...f })) { onClose(); s.say(s.tr('Slot added.', 'الميعاد اتضاف.')); } }}>{s.tr('Add slot', 'ضيف الميعاد')}</button>
    </Modal>
  );
}

function Block({ loc, day, onClose }: { loc: string; day: string; onClose(): void }) {
  const s = useStore();
  const [f, setF] = useState({ from: day, to: day, all: true, t1: '16:00', t2: '20:30', reason: '' });
  const ok = !!f.from && !!f.to && f.to >= f.from && (f.all || (!!f.t1 && !!f.t2));
  const start = ok ? cairoToUtc(f.from, f.all ? '00:00' : f.t1) : '', end = ok ? cairoToUtc(f.all ? addDays(f.to, 1) : f.to, f.all ? '00:00' : f.t2) : '';
  const hit = ok ? s.db.slots.filter((x) => x.locationId === loc && x.capacity > 0 && Date.parse(x.start) > Date.now() && overlaps(x, Date.parse(start), Date.parse(end))) : [];
  const people = s.db.bookings.filter((b) => b.status === 'confirmed' && hit.some((x) => x.id === b.slotId)).length;
  return (
    <Modal open onClose={onClose} title={s.tr('Block time', 'اقفل وقت')}>
      <div className="grid g2">
        <label className="f">{s.tr('From', 'من')}<input className="in" type="date" min={cairoDay(new Date())} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} /></label>
        <label className="f">{s.tr('To', 'إلى')}<input className="in" type="date" min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
      </div>
      <label className="row" style={{ margin: '12px 0', cursor: 'pointer' }}><input type="checkbox" checked={f.all} style={{ width: 18, height: 18, accentColor: 'var(--ac)' }} onChange={(e) => setF({ ...f, all: e.target.checked })} />{s.tr('All day', 'طول اليوم')}</label>
      {!f.all && <div className="grid g2" style={{ marginBottom: 12 }}><label className="f">{s.tr('Start time', 'من الساعة')}<input className="in" type="time" value={f.t1} onChange={(e) => setF({ ...f, t1: e.target.value })} /></label><label className="f">{s.tr('End time', 'لحد الساعة')}<input className="in" type="time" value={f.t2} onChange={(e) => setF({ ...f, t2: e.target.value })} /></label></div>}
      <label className="f">{s.tr('Reason (only the lab team sees it)', 'السبب (فريق المعمل بس بيشوفه)')}<input className="in" value={f.reason} maxLength={80} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
      <p className="sm mu">{hit.length} {s.tr('slots will close.', 'ميعاد هيتقفل.')} {people > 0 && <b style={{ color: 'var(--warn)' }}>{people} {s.tr('booked people to move or cancel afterwards.', 'محجوزين هتنقلهم أو تلغيهم بعدها.')}</b>}</p>
      <button className="btn pri block" disabled={!ok || end <= start} onClick={async () => { if (await s.blockTime({ locationId: loc, start, end, reason: f.reason.trim() || undefined })) { onClose(); s.say(s.tr('Blocked. Nobody can book it.', 'اتقفل. محدش يقدر يحجزه.')); } }}>{s.tr('Block', 'اقفل')}</button>
    </Modal>
  );
}

function Move({ b, onClose }: { b: Booking; onClose(): void }) {
  const s = useStore();
  const labs = s.db.locations.filter((l) => l.kind === 'lab' && managesSchedule(s.db, s.session, l.id));
  const from = s.db.slots.find((x) => x.id === b.slotId);
  const [loc, setLoc] = useState(from?.locationId ?? labs[0]?.id ?? '');
  const opts = s.db.slots.filter((x) => x.locationId === loc && x.id !== b.slotId && free(x) > 0).slice(0, 40);
  const a = s.db.athletes.find((x) => x.id === b.athleteId);
  const [to, setTo] = useState('');
  return (
    <Modal open onClose={onClose} title={`${s.tr('Move', 'انقل')} ${aName(a, s.lang)}`}>
      <LocationTabs list={labs} value={loc} onChange={(l) => { setLoc(l); setTo(''); }} />
      <label className="f" style={{ margin: '12px 0' }}>{s.tr('New time', 'الميعاد الجديد')}<select className="in" value={to} onChange={(e) => setTo(e.target.value)}><option value="">{s.tr('Choose', 'اختار')}</option>{opts.map((x) => <option key={x.id} value={x.id}>{fmtDay(x.start, s.lang)} · {fmtTime(x.start, s.lang)} ({free(x)} {s.tr('free', 'فاضي')})</option>)}</select></label>
      <button className="btn pri block" disabled={!to} onClick={async () => { if (await s.moveBooking(b.id, to)) { onClose(); s.say(told(s)); } }}>{s.tr('Move and tell them', 'انقله وبلّغه')}</button>
    </Modal>
  );
}

/* ---------------- Lab team ---------------- */
const LAB_ROLES: Role[] = ['reception', 'tester', 'lab_admin'];

export function Team() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const labs = s.db.locations.filter((l) => l.kind === 'lab');
  const mems = s.db.memberships.filter((x) => x.workspaceId === m.workspaceId && x.status === 'active');
  const people = [...new Set(mems.map((x) => x.accountId))];
  const pending = s.db.invitations.filter((i) => i.purpose === 'staff' && i.fromWorkspaceId === m.workspaceId && i.status === 'pending');
  const [f, setF] = useState<{ phone: string; role: Role; locs: string[] }>({ phone: '', role: 'reception', locs: [] });
  const [l, setL] = useState({ name: '', nameAr: '', area: '', areaAr: '' });
  const [adding, setAdding] = useState(false);
  const [end, setEnd] = useState<string | null>(null);
  const area = (x: Location) => (s.lang === 'ar' ? x.areaAr : x.area);
  const inCharge = (acc: string, loc: string) => s.db.scheduleManagers.some((x) => x.accountId === acc && x.locationId === loc && !x.end);
  const name = (id: string) => s.db.accounts.find((x) => x.id === id)?.name ?? '';
  return (
    <div className="col">
      <h1>{s.tr('Lab team', 'فريق المعمل')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Tick a location to put someone in charge of its schedule. They can open, block and move times there, and nowhere else.', 'علّم على مكان علشان تخلي حد مسؤول عن مواعيده. يقدر يفتح ويقفل وينقل مواعيد هناك بس.')}</p>
      <OpenReports />
      {people.map((id) => { const mine = mems.filter((x) => x.accountId === id); const head = mine.some((x) => x.role === 'lab_admin'); return (
        <div key={id} className="card" data-person={id}>
          <div className="row wrap"><Av name={name(id)} /><div className="grow" style={{ minWidth: 150 }}><b>{name(id)}</b><div className="xs mu">{mine.map((x) => s.tr(...ROLE_LABEL[x.role])).join(', ')}</div></div>{id !== m.accountId && <button className="btn sm danger" onClick={() => setEnd(id)}>{s.tr('Remove', 'شيل')}</button>}</div>
          <div className="row wrap" style={{ marginTop: 10 }}>{head ? <Pill k="ok">{s.tr('All locations', 'كل الأماكن')}</Pill> : labs.map((x) => { const on = inCharge(id, x.id); return (
            <label key={x.id} className={`chk ${on ? 'on' : ''}`}><input type="checkbox" checked={on} onChange={() => { s.setScheduleManager(id, x.id, !on); s.say(on ? s.tr('Removed. They have been told.', 'اتشال، واتبلغ.') : s.tr('Now in charge. They have been told.', 'بقى مسؤول، واتبلغ.')); }} />{area(x)}</label>
          ); })}</div>
        </div>
      ); })}
      {pending.length > 0 && <div className="card" style={{ padding: '4px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('Invited, not joined yet', 'اتدعوا ولسه مانضموش')}</h3>{pending.map((i) => <div key={i.id} className="li"><Icon n="user" /><div className="grow"><div dir="ltr" style={{ textAlign: 'start' }}>{i.recipientContact}</div><div className="xs mu">{i.role && s.tr(...ROLE_LABEL[i.role])}{i.locationIds?.length ? ` · ${i.locationIds.map((q) => labs.find((x) => x.id === q)).filter((x): x is Location => !!x).map(area).join(', ')}` : ''} · {s.tr('until', 'لحد')} {fmtDate(i.expiresAt, s.lang)}</div></div></div>)}</div>}
      <div className="card col">
        <h3>{s.tr('Add someone', 'ضيف حد')}</h3>
        <div className="grid g2"><label className="f">{s.tr('Mobile', 'الموبايل')}<input className="in" dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label><label className="f">{s.tr('Role', 'الدور')}<select className="in" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{LAB_ROLES.map((r) => <option key={r} value={r}>{s.tr(...ROLE_LABEL[r])}</option>)}</select></label></div>
        {f.role === 'lab_admin' ? <p className="sm mu" style={{ margin: 0 }}>{s.tr('Head office controls every location and this team page.', 'الإدارة بتتحكم في كل الأماكن وفي صفحة الفريق دي.')}</p> : <div><div className="sm mu" style={{ marginBottom: 6 }}>{s.tr('In charge of the schedule at', 'مسؤول عن مواعيد')}</div><div className="row wrap">{labs.map((x) => <label key={x.id} className={`chk ${f.locs.includes(x.id) ? 'on' : ''}`}><input type="checkbox" checked={f.locs.includes(x.id)} onChange={() => setF({ ...f, locs: f.locs.includes(x.id) ? f.locs.filter((q) => q !== x.id) : [...f.locs, x.id] })} />{area(x)}</label>)}</div></div>}
        <button className="btn pri" disabled={!normalisePhone(f.phone)} onClick={async () => { if (await s.inviteStaff({ contact: f.phone, role: f.role, locationIds: f.role === 'lab_admin' ? [] : f.locs })) { setF({ phone: '', role: 'reception', locs: [] }); s.say(s.tr('Invited. They join from their Account page after signing in with this number.', 'اتدعى. هينضم من صفحة حسابه بعد ما يدخل بالرقم ده.')); } }}>{s.tr('Invite', 'ادعو')}</button>
      </div>
      <div className="card" style={{ padding: '4px 14px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('Locations', 'الأماكن')}</h3>
        {labs.map((x) => { const w = s.db.scheduleManagers.filter((q) => q.locationId === x.id && !q.end).map((q) => name(q.accountId)); return <div key={x.id} className="li"><Icon n="target" /><div className="grow"><div>{s.lang === 'ar' ? x.nameAr : x.name}</div><div className="xs mu">{w.length ? `${s.tr('In charge:', 'المسؤول:')} ${w.join(', ')}` : s.tr('Nobody in charge yet; head office runs it.', 'مفيش مسؤول لسه؛ الإدارة هي اللي بتديره.')}</div></div></div>; })}
        <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setAdding(true)}><Icon n="plus" s={14} />{s.tr('Add a location', 'ضيف مكان')}</button>
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title={s.tr('Add a location', 'ضيف مكان')}>
        <div className="col">
          {([['name', 'Name in English', 'الاسم بالإنجليزي'], ['nameAr', 'Name in Arabic', 'الاسم بالعربي'], ['area', 'Area in English', 'المنطقة بالإنجليزي'], ['areaAr', 'Area in Arabic', 'المنطقة بالعربي']] as const).map(([k, en, ar]) => <label key={k} className="f">{s.tr(en, ar)}<input className="in" value={l[k]} onChange={(e) => setL({ ...l, [k]: e.target.value })} /></label>)}
          <NameHint names={Object.values(l)} lang={s.lang} />
          <button className="btn pri" disabled={Object.values(l).some((v) => !nameOk(v))} onClick={async () => { if (await s.addLocation(l)) { setAdding(false); setL({ name: '', nameAr: '', area: '', areaAr: '' }); s.say(s.tr('Added. Set its opening hours on the Schedule page.', 'اتضاف. حدد ساعات العمل من صفحة المواعيد.')); } }}>{s.tr('Add', 'ضيف')}</button>
        </div>
      </Modal>
      <Modal open={!!end} onClose={() => setEnd(null)} title={s.tr('Remove from the team?', 'تشيله من الفريق؟')}>
        <p>{s.tr('They lose access to the lab and to every schedule straight away. What they published keeps their name.', 'هيفقد الدخول للمعمل ولكل المواعيد فوراً. واللي نشره بيفضل باسمه.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setEnd(null)}>{s.tr('Cancel', 'إلغاء')}</button><button className="btn pri" onClick={() => { mems.filter((x) => x.accountId === end).forEach((x) => s.endStaff(x.id)); setEnd(null); }}>{s.tr('Remove', 'شيل')}</button></div>
      </Modal>
    </div>
  );
}
