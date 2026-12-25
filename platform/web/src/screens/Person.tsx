import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useStore } from '../data/store';
import { controlledAthletes, labTeam, ROLE_LABEL, sentTo, visibleRecords, grantIsLive } from '../data/access';
import type { AccessGrant, Athlete, GrantAction, PassportRecord } from '../data/types';
import { openLinksFor } from '../data/invites';
import { bookingProblem, cairoDay, free, MAX_AHEAD } from '../data/schedule';
import { DayPicker, LocationTabs } from './Schedule';
import { ReportList } from './Common';
import { ReportActions } from './ReportActions';
import { Activity } from './People';
import { ReportProblem } from './Safety';
import { OpenLinks, Organisations } from './Join';
import { MyStudies, StudyInvite } from './Study';
import { METRICS, metric } from '../data/metrics';
import {
  Av, Back, Delta, Empty, Icon, Modal, Pill, SourceTag, Spark, Stat, Steps, Visibility,
  aName, age, ageGroup, fmtDate, fmtDay, fmtShort, fmtTime, fmtVal, go, mLabel, sport, typeLabel,
} from '../ui/ui';

/** The person whose passport is on screen: the athlete themself, or the guardian's active child. */
export function useActiveAthlete(): Athlete | undefined {
  const s = useStore();
  if (!s.session) return undefined;
  const mine = controlledAthletes(s.db, s.session.accountId);
  return mine.find((a) => a.id === s.session!.activeAthleteId) ?? mine[0];
}

function NoPassport() {
  const s = useStore();
  return (
    <div className="col" style={{ maxWidth: 520 }}>
      <OpenLinks />
      <h1>{s.tr('No passport yet', 'مفيش جواز لسه')}</h1>
      <p className="mu">{s.tr('Open the invitation link you were sent, or create a new passport.', 'افتح لينك الدعوة اللي وصلك، أو اعمل جواز جديد.')}</p>
      <button className="btn pri" onClick={() => go('/onboard')}>{s.tr('Continue', 'متابعة')}</button>
    </div>
  );
}

/** Always show whose record is active before anything is shared, booked or saved. */
function ActingFor({ a }: { a: Athlete }) {
  const s = useStore();
  const guardian = s.db.memberships.find((m) => m.id === s.session?.membershipId)?.role === 'guardian';
  if (!guardian && controlledAthletes(s.db, s.session!.accountId).length < 2) return null;
  return <div className="banner sp" style={{ marginBottom: 12 }}><Icon n="user" s={16} />{s.tr('You are acting for', 'إنت بتتصرف نيابة عن')} <b>{aName(a, s.lang)}</b> · {a.code}</div>;
}

const tests = (rs: PassportRecord[]) => rs.filter((r) => r.type === 'test_result' && r.values?.length).sort((a, b) => (a.date < b.date ? -1 : 1));

function series(rs: PassportRecord[], key: string) {
  return tests(rs).flatMap((r) => r.values!.filter((v) => v.metric === key && !v.side).map((v) => ({ date: r.date, value: v.value, label: r.label })));
}

/* ---------------- Home ---------------- */
export function Home() {
  const s = useStore();
  const a = useActiveAthlete();
  if (!a) return <NoPassport />;
  const recs = visibleRecords(s.db, s.session, a.id);
  const ts = tests(recs);
  const last = ts[ts.length - 1];
  const prev = ts[ts.length - 2];
  const me = s.db.accounts.find((x) => x.id === s.session!.accountId)!;
  const pending = s.db.invitations.filter((i) => i.status === 'pending' && (i.purpose === 'study' ? sentTo(i, me) : i.athleteId === a.id && i.recipientAccountId === me.id));
  const bookings = s.db.bookings.filter((b) => b.athleteId === a.id && (b.status === 'confirmed' || b.status === 'requested')).map((b) => ({ b, slot: s.db.slots.find((x) => x.id === b.slotId)! })).filter((x) => x.slot).sort((x, y) => (x.slot.start < y.slot.start ? -1 : 1));
  const next = bookings[0];
  const goals = recs.filter((r) => r.type === 'goal');
  const live = s.db.grants.filter((g) => g.athleteId === a.id && grantIsLive(g));
  const report = recs.find((r) => r.type === 'report');
  const keys = last ? last.values!.map((v) => v.metric).filter((k, i, arr) => arr.indexOf(k) === i).slice(0, 6) : [];

  return (
    <div className="col">
      <ActingFor a={a} />
      <OpenLinks />
      <div className="row top sb wrap">
        <div>
          <div className="xs mu">{a.code} · {a.sports.map((x) => sport(x, s.lang)).join(', ')} · {ageGroup(a.dob)}</div>
          <h1>{s.tr('Hi', 'أهلاً')}, {s.lang === 'ar' && a.firstNameAr ? a.firstNameAr : a.firstName}</h1>
        </div>
        <a className="btn" href="#/passport"><Icon n="pass" s={16} />{s.tr('Open passport', 'افتح الجواز')}</a>
      </div>
      {pending.length > 0 && (
        <a className="banner ac" href="#/inbox" style={{ textDecoration: 'none' }}>
          <Icon n="inbox" s={18} /><div className="grow"><b>{pending.length} {s.tr('request(s) waiting for your decision', 'طلب مستني قرارك')}</b><div className="xs mu">{s.tr('No coach, club or clinic sees anything until you or our lab team approves.', 'مفيش مدرب أو نادي أو عيادة بيشوف حاجة لحد ما إنت أو فريق المعمل يوافق.')}</div></div><Icon n="arrow" s={16} />
        </a>
      )}
      <div className="grid g4">
        <Stat v={ts.length} l={s.tr('Lab assessments', 'تقييمات معملية')} />
        <Stat v={last ? fmtShort(last.date, s.lang) : '—'} l={s.tr('Latest test', 'آخر اختبار')} />
        <Stat v={live.length} l={s.tr('People with access', 'ناس عندهم صلاحية')} sub={<a href="#/access">{s.tr('Review', 'راجع')}</a>} />
        <Stat v={next ? fmtShort(next.slot.start, s.lang) : '—'} l={s.tr('Next assessment', 'التقييم الجاي')} sub={next ? fmtTime(next.slot.start, s.lang) : <a href="#/book">{s.tr('Book', 'احجز')}</a>} />
      </div>
      {last && (
        <div className="sec">
          <div className="row sb"><h2>{s.tr('Latest results', 'آخر النتائج')}</h2><span className="xs mu">{last.label} · {fmtDate(last.date, s.lang)} {prev && <>· {s.tr('vs', 'مقارنة بـ')} {prev.label}</>}</span></div>
          <div className="grid g3">
            {keys.map((k) => {
              const m = metric(k);
              const ser = series(recs, k);
              const cur = ser[ser.length - 1], pv = ser[ser.length - 2];
              return (
                <a key={k} className="card" href={`#/record/${last.id}`} style={{ textDecoration: 'none' }}>
                  <div className="xs mu">{mLabel(k, s.lang)}</div>
                  <div className="row sb" style={{ alignItems: 'baseline' }}>
                    <div><span className="num" style={{ fontSize: 30 }}>{fmtVal(k, cur.value)}</span> <span className="xs mu">{m.unit}</span></div>
                    {pv && <Delta from={pv.value} to={cur.value} better={m.better} unit={m.unit} k={k} word={false} />}
                  </div>
                  <Spark values={ser.map((x) => x.value)} better={m.better} k={k} />
                </a>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 8 }}><Pill k="ok">✓ {s.tr('Lab-verified', 'موثق من المعمل')}</Pill><span className="xs mu">{s.tr('Measured by our testers on calibrated TecnoBody equipment, never self-reported.', 'متقاسة بواسطة أخصائيينا على أجهزة TecnoBody معايرة، مش إدخال شخصي.')}</span></div>
        </div>
      )}
      <div className="grid g2 st sec">
        <div className="card">
          <div className="row sb"><h3>{s.tr('Goals', 'الأهداف')}</h3><a className="xs" href="#/goals">{s.tr('All goals', 'كل الأهداف')}</a></div>
          {goals.length ? goals.slice(0, 3).map((g) => (
            <div key={g.id} className="li"><Icon n="target" /><div className="grow"><div>{g.title}</div><div className="xs mu">{g.source === 'self' ? s.tr('Your goal', 'هدفك') : s.db.accounts.find((x) => x.id === g.authorAccountId)?.name} · {fmtDate(g.date, s.lang)}</div></div></div>
          )) : <p className="mu sm">{s.tr('No goals yet.', 'مفيش أهداف لسه.')}</p>}
        </div>
        <div className="card">
          <h3>{s.tr('Latest report', 'آخر تقرير')}</h3>
          {report ? (<><p style={{ marginTop: 0 }}>{report.title}</p><p className="sm mu">{report.text}</p><div className="row wrap"><ReportActions a={a} small /><a className="btn sm" href={`#/report/${a.id}`}><Icon n="doc" s={14} />{s.tr('Open report', 'افتح التقرير')}</a></div></>) : <p className="mu sm">{s.tr('Your report appears after your first lab assessment.', 'التقرير بيظهر بعد أول تقييم في المعمل.')}</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Passport ---------------- */
export function Passport() {
  const s = useStore();
  const a = useActiveAthlete();
  const [f, setF] = useState<'all' | 'tests' | 'shared' | 'goals'>('all');
  if (!a) return <NoPassport />;
  const recs = visibleRecords(s.db, s.session, a.id);
  const shown = recs.filter((r) => f === 'all' || (f === 'tests' && (r.type === 'test_result' || r.type === 'report')) || (f === 'goals' && r.type === 'goal') || (f === 'shared' && (r.type === 'summary' || r.type === 'progress_update')));
  const ts = tests(recs);
  const keys = METRICS.filter((m) => series(recs, m.key).length >= 1).map((m) => m.key);
  const affs = s.db.affiliations.filter((x) => x.athleteId === a.id && x.status !== 'declined');

  return (
    <div className="col">
      <ActingFor a={a} />
      <div className="card hi">
        <div className="row top wrap" style={{ gap: 18 }}>
          <Av name={`${a.firstName} ${a.lastName}`} lg ac />
          <div className="grow" style={{ minWidth: 200 }}>
            <div className="xs mu">{s.tr('Athlete passport', 'جواز الرياضي')}</div>
            <h1 style={{ margin: '2px 0' }}>{aName(a, s.lang)}</h1>
            <div className="num" style={{ fontSize: 20 }}>{a.code}</div>
            <div className="sm mu">{a.sports.map((x) => sport(x, s.lang)).join(', ')} · {ageGroup(a.dob)} ({age(a.dob)}){a.dominance && <> · {s.tr(a.dominance === 'Right' ? 'Right-handed' : 'Left-handed', a.dominance === 'Right' ? 'أيمن' : 'أعسر')}</>}</div>
            <div className="row wrap" style={{ marginTop: 10 }}><ReportActions a={a} small /><a className="btn sm" href={`#/report/${a.id}`}><Icon n="doc" s={14} />{s.tr('Open report', 'افتح التقرير')}</a></div>
          </div>
        </div>
        {affs.length > 0 && <div className="row wrap" style={{ marginTop: 12 }}>{affs.map((af) => { const w = s.db.workspaces.find((x) => x.id === af.workspaceId)!; return <Pill key={af.id} k={af.status === 'accepted' ? undefined : 'warn'}>{s.lang === 'ar' && w.nameAr ? w.nameAr : w.name} · {af.season}{af.status === 'pending' ? ` · ${s.tr('pending', 'في الانتظار')}` : ''}</Pill>; })}</div>}
      </div>

      {ts.length > 0 && (
        <div className="sec">
          <h2>{s.tr('Progress by test', 'التقدم في كل اختبار')}</h2>
          <div className="card" style={{ padding: 6 }}>
            <table className="tbl stack" style={{ '--n': Math.min(ts.length, 4) + 1 } as CSSProperties}>
              <thead><tr><th>{s.tr('Test', 'الاختبار')}</th>{ts.slice(-4).map((t) => <th key={t.id}><a href={`#/record/${t.id}`}>{t.label}</a><div className="xs">{fmtDate(t.date, s.lang, false)}</div></th>)}<th>{s.tr('Trend', 'الاتجاه')}</th></tr></thead>
              <tbody>
                {keys.map((k) => {
                  const ser = series(recs, k);
                  return (
                    <tr key={k}>
                      <td><div>{mLabel(k, s.lang)}</div><div className="xs mu">{metric(k).unit}</div></td>
                      {ts.slice(-4).map((t) => { const v = t.values!.find((x) => x.metric === k && !x.side); return <td key={t.id} className="num" style={{ fontSize: 18 }}>{v ? fmtVal(k, v.value) : <span className="mu2">—</span>}</td>; })}
                      <td style={{ width: 110 }}><Spark values={ser.map((x) => x.value)} better={metric(k).better} k={k} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ReportList a={a} />

      <div className="sec">
        <div className="row sb wrap"><h2>{s.tr('Records', 'السجلات')}</h2>
          <div className="seg">
            {(['all', 'tests', 'shared', 'goals'] as const).map((k) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{(({ all: s.tr('All', 'الكل'), tests: s.tr('Tests and reports', 'اختبارات وتقارير'), shared: s.tr('Summaries', 'ملخصات'), goals: s.tr('Goals', 'أهداف') }) as Record<string, string>)[k]}</button>)}
          </div>
        </div>
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            {shown.map((r) => (
              <a key={r.id} className="li click" href={`#/record/${r.id}`}>
                <span className="num" style={{ width: 34, fontSize: 18 }}>{r.label}</span>
                <div className="grow"><div>{r.title}</div><div className="xs mu">{typeLabel(r.type, s.tr)} · {fmtDate(r.date, s.lang)} · {s.db.workspaces.find((w) => w.id === r.workspaceId)?.name}</div></div>
                <SourceTag r={r} />
              </a>
            ))}
            {!shown.length && <Empty>{s.tr('Nothing here yet.', 'مفيش حاجة هنا لسه.')}</Empty>}
          </div>
        </div>
        <p className="xs mu">{s.tr('Private working notes written by physios or coaches are not shown here; they and the Athlete 360° lab team see them. You see what they publish to you.', 'الملاحظات الخاصة اللي بيكتبها الأخصائي أو المدرب مش بتظهر هنا؛ هما وفريق معمل Athlete 360° بس اللي بيشوفوها. إنت بتشوف اللي بينشروه ليك.')}</p>
      </div>
    </div>
  );
}

/* ---------------- Record ---------------- */
export function RecordView({ id }: { id?: string }) {
  const s = useStore();
  const r = s.db.records.find((x) => x.id === id);
  if (!r) return <Empty>{s.tr('Record not found.', 'السجل مش موجود.')}</Empty>;
  const d = s.read(r);
  if (!d.ok) return <div className="col"><Back to="/passport" /><div className="banner ac"><Icon n="lock" />{s.tr('You cannot open this item.', 'مش مسموح تفتح العنصر ده.')} ({d.reason})</div></div>;
  const all = visibleRecords(s.db, s.session, r.athleteId);
  const prevTest = r.type === 'test_result' ? tests(all).filter((t) => t.date < r.date).pop() : undefined;
  const who = s.db.grants.filter((g) => g.athleteId === r.athleteId && grantIsLive(g) && (g.itemIds.includes(r.id) || (g.actions.includes('read_new_tests') && r.type === 'test_result' && (r.publishedAt ?? r.date) >= g.start)));
  const author = s.db.accounts.find((x) => x.id === r.authorAccountId);
  const ws = s.db.workspaces.find((w) => w.id === r.workspaceId);
  return (
    <div className="col">
      <Back to="/passport" />
      <div className="row wrap sb"><div><div className="xs mu">{typeLabel(r.type, s.tr)} · {r.label} · v{r.version}</div><h1>{r.title}</h1></div><div className="row"><SourceTag r={r} /><Visibility r={r} /></div></div>
      <dl className="kv card">
        <dt>{s.tr('Date', 'التاريخ')}</dt><dd>{fmtDate(r.date, s.lang)}</dd>
        <dt>{s.tr('By', 'بواسطة')}</dt><dd>{[...new Set([author?.name, ws?.name])].join(' · ')}</dd>
        {r.device && <><dt>{s.tr('Equipment', 'الجهاز')}</dt><dd>{r.device}</dd></>}
        {r.episodeId && <><dt>{s.tr('Episode', 'الحلقة العلاجية')}</dt><dd>{s.db.episodes.find((e) => e.id === r.episodeId)?.label} · {s.db.episodes.find((e) => e.id === r.episodeId)?.title}</dd></>}
      </dl>
      {r.text && <div className="card"><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{r.text}</p></div>}
      {r.values && r.values.length > 0 && (
        <div className="card" style={{ padding: 6 }}>
          <table className="tbl">
            <thead><tr><th>{s.tr('Measure', 'القياس')}</th><th>{s.tr('Result', 'النتيجة')}</th>{prevTest && <th>{s.tr('Change since', 'التغيير من')} {prevTest.label}</th>}</tr></thead>
            <tbody>{r.values.map((v, i) => { const m = metric(v.metric); const pv = prevTest?.values?.find((x) => x.metric === v.metric && x.side === v.side); return (
              <tr key={i}><td>{mLabel(v.metric, s.lang)}{v.side && <span className="xs mu"> ({v.side === 'L' ? s.tr('left', 'شمال') : s.tr('right', 'يمين')})</span>}</td><td><span className="num" style={{ fontSize: 20 }}>{fmtVal(v.metric, v.value)}</span> <span className="xs mu">{m.unit}</span></td>{prevTest && <td>{pv ? <Delta from={pv.value} to={v.value} better={m.better} unit={m.unit} k={v.metric} /> : <span className="mu2">—</span>}</td>}</tr>
            ); })}</tbody>
          </table>
        </div>
      )}
      <div className="card">
        <h3>{s.tr('Who can see this item', 'مين يقدر يشوف العنصر ده')}</h3>
        {who.length ? who.map((g) => <div key={g.id} className="li"><Av name={s.db.accounts.find((x) => x.id === g.recipientAccountId)?.name ?? ''} /><div className="grow"><div>{s.db.accounts.find((x) => x.id === g.recipientAccountId)?.name}</div><div className="xs mu">{s.tr('until', 'لحد')} {fmtDate(g.expiry, s.lang)}</div></div></div>) : <p className="sm mu" style={{ margin: 0 }}>{s.tr('Nobody you shared with.', 'محدش من اللي شاركت معاهم.')}</p>}
        <p className="xs mu" style={{ margin: '8px 0 0' }}>{s.tr('You and the Athlete 360° lab team always see it.', 'إنت وفريق معمل Athlete 360° بتشوفوه دايماً.')}</p>
      </div>
      <ReportProblem type="record" id={r.id} from={r.authorAccountId} block={r.source !== 'lab'} />
    </div>
  );
}

/* ---------------- Who has access ---------------- */
export function GrantCard({ g, onRevoke }: { g: AccessGrant; onRevoke?(): void }) {
  const s = useStore();
  const acc = s.db.accounts.find((x) => x.id === g.recipientAccountId);
  const ws = s.db.workspaces.find((x) => x.id === g.recipientWorkspaceId);
  const items = g.itemIds.map((id) => s.db.records.find((r) => r.id === id)).filter(Boolean) as PassportRecord[];
  const ep = g.episodeId ? s.db.episodes.find((e) => e.id === g.episodeId) : undefined;
  const st: Record<AccessGrant['status'], [string, string, 'ok' | 'warn' | 'ac' | undefined]> = {
    active: ['Active', 'سارية', 'ok'], pending: ['Waiting for them to accept', 'مستني قبولهم', 'warn'], revoked: ['Ended', 'انتهت', undefined], expired: ['Expired', 'انتهت مدتها', undefined], declined: ['Declined', 'مرفوضة', undefined],
  };
  const pendingRequest = g.status === 'pending' && !g.approvedBy;
  return (
    <div className="card">
      <div className="row top">
        <Av name={acc?.name ?? ''} />
        <div className="grow">
          <div className="row sb wrap"><b>{acc?.name}</b><Pill k={pendingRequest ? 'ac' : st[g.status][2]} dot>{pendingRequest ? s.tr('Asking for access', 'بيطلب صلاحية') : s.tr(st[g.status][0], st[g.status][1])}</Pill></div>
          <div className="xs mu">{s.tr(...ROLE_LABEL[g.role])} · {s.lang === 'ar' && ws?.nameAr ? ws.nameAr : ws?.name}</div>
          <div className="sm" style={{ marginTop: 8 }}>{g.purpose}</div>
          <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
            {ep && <Pill k="sp">{s.tr('Episode', 'حلقة')} {ep.label}</Pill>}
            {items.map((r) => <Pill key={r.id}>{r.label} · {typeLabel(r.type, s.tr)}</Pill>)}
            {g.actions.includes('read_new_tests') && <Pill k="warn">{s.tr('+ future tests', '+ الاختبارات الجاية')}</Pill>}
          </div>
          <div className="xs mu" style={{ marginTop: 8 }}>
            {s.tr('Can', 'يقدر')}: {g.actions.map((a) => s.tr(...ACTION_LABEL[a])).join(', ')} · {fmtDate(g.start, s.lang)} → {fmtDate(g.expiry, s.lang)}
          </div>
          {pendingRequest && <a className="btn sm pri" style={{ marginTop: 10 }} href="#/inbox">{s.tr('Review request', 'راجع الطلب')}</a>}
          {onRevoke && (g.status === 'active' || (g.status === 'pending' && g.approvedBy)) && <button className="btn sm danger" style={{ marginTop: 10 }} onClick={onRevoke}>{g.status === 'active' ? s.tr('End access now', 'أنهي الصلاحية دلوقتي') : s.tr('Cancel offer', 'إلغي العرض')}</button>}
        </div>
      </div>
    </div>
  );
}

export const ACTION_LABEL: Record<GrantAction, [string, string]> = {
  read: ['read the listed items', 'يقرا العناصر المحددة'],
  read_new_tests: ['read new tests', 'يقرا الاختبارات الجديدة'],
  write_goal: ['add goals', 'يضيف أهداف'],
  write_training_note: ['add training notes', 'يضيف ملاحظات تدريب'],
  write_episode: ['record in the episode', 'يسجل في الحلقة العلاجية'],
  request_records: ['ask for more records', 'يطلب سجلات أكتر'],
};

export function Access() {
  const s = useStore();
  const a = useActiveAthlete();
  const [confirm, setConfirm] = useState<AccessGrant | null>(null);
  if (!a) return <NoPassport />;
  const gs = s.db.grants.filter((g) => g.athleteId === a.id);
  const live = gs.filter((g) => grantIsLive(g));
  const pend = gs.filter((g) => g.status === 'pending');
  const ended = gs.filter((g) => !live.includes(g) && !pend.includes(g));
  return (
    <div className="col">
      <ActingFor a={a} />
      <div className="row sb wrap"><h1>{s.tr('Who has access?', 'مين عنده صلاحية؟')}</h1><a className="btn pri" href="#/share"><Icon n="plus" s={16} />{s.tr('Share with someone', 'شارك مع حد')}</a></div>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Each person here sees only the chosen items, until the date shown. The Athlete 360° lab team sees the whole passport and can also give or end access; you are told every time. You can end any access at any time. Ending access stops future views; it cannot recall copies already downloaded.', 'كل شخص هنا بيشوف العناصر المختارة بس، لحد التاريخ المكتوب. فريق معمل Athlete 360° بيشوف الجواز كله ويقدر كمان يدي أو ينهي صلاحية، وبنبلغك كل مرة. تقدر تنهي أي صلاحية في أي وقت. إنهاء الصلاحية بيوقف المشاهدة بعد كده، ومش بيرجع نسخ اتحملت قبل كده.')}</p>
      <div className="sec"><h2>{s.tr('Active', 'سارية')} <span className="num mu">{live.length}</span></h2><div className="col">{live.map((g) => <GrantCard key={g.id} g={g} onRevoke={() => setConfirm(g)} />)}{!live.length && <Empty>{s.tr('Only you and the lab team can see this passport right now.', 'إنت وفريق المعمل بس اللي تقدروا تشوفوا الجواز ده دلوقتي.')}</Empty>}</div></div>
      {pend.length > 0 && <div className="sec"><h2>{s.tr('Pending', 'في الانتظار')}</h2><div className="col">{pend.map((g) => <GrantCard key={g.id} g={g} onRevoke={() => setConfirm(g)} />)}</div></div>}
      {ended.length > 0 && <div className="sec"><h2>{s.tr('Ended', 'منتهية')}</h2><div className="col">{ended.map((g) => <GrantCard key={g.id} g={g} />)}</div></div>}
      <Organisations a={a} />
      <a className="btn ghost" href="#/history"><Icon n="log" s={16} />{s.tr('Access history', 'سجل الوصول')}</a>
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={s.tr('End access?', 'تنهي الصلاحية؟')}>
        {confirm && <>
          <p>{s.tr('This stops', 'ده هيوقف')} <b>{s.db.accounts.find((x) => x.id === confirm.recipientAccountId)?.name}</b> {s.tr('from opening', 'من إنه يفتح')} {aName(a, s.lang)}{s.tr('’s items immediately. Other people’s access stays as it is.', ' فوراً. صلاحيات الناس التانية زي ما هي.')}</p>
          <div className="row"><button className="btn ghost" onClick={() => setConfirm(null)}>{s.tr('Keep', 'سيبها')}</button><button className="btn pri" onClick={() => { s.revokeGrant(confirm.id); setConfirm(null); s.say(s.tr('Access ended.', 'الصلاحية انتهت.')); }}>{s.tr('End access now', 'أنهي الصلاحية دلوقتي')}</button></div>
        </>}
      </Modal>
    </div>
  );
}

/* ---------------- Share wizard ---------------- */
export function Share({ athleteId }: { athleteId?: string }) {
  const s = useStore();
  const own = useActiveAthlete();
  const lab = labTeam(s.db, s.session); // gives access to any passport, at once
  const a = lab ? s.db.athletes.find((x) => x.id === athleteId) : own;
  const { openAthlete } = s;
  useEffect(() => { if (lab && athleteId) openAthlete(athleteId); }, [lab, athleteId, openAthlete]);
  const [step, setStep] = useState(0);
  const [to, setTo] = useState<{ accountId: string; workspaceId: string; role: AccessGrant['role'] } | null>(null);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const [newTests, setNewTests] = useState(false);
  const [acts, setActs] = useState<GrantAction[]>(['read']);
  const [weeks, setWeeks] = useState(8);
  const [purpose, setPurpose] = useState('');
  const dir = useMemo(() => s.db.memberships.filter((m) => m.status === 'active' && ['coach', 'clinician', 'admin'].includes(m.role) && s.db.workspaces.find((w) => w.id === m.workspaceId)?.verifiedAt), [s.db]);
  if (!a) return lab ? <Empty>{s.tr('Athlete not found.', 'اللاعب مش موجود.')}</Empty> : <NoPassport />;
  const home = lab ? `/athlete/${a.id}` : '/access';
  const recs = visibleRecords(s.db, s.session, a.id).filter((r) => r.type !== 'goal' && r.visibility === 'published');
  const found = dir.filter((m) => { const acc = s.db.accounts.find((x) => x.id === m.accountId)!; const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!; return (acc.name + ws.name).toLowerCase().includes(q.toLowerCase()); });
  const toAcc = to && s.db.accounts.find((x) => x.id === to.accountId);
  const toWs = to && s.db.workspaces.find((x) => x.id === to.workspaceId);
  const expiry = new Date(Date.now() + weeks * 7 * 864e5).toISOString().slice(0, 10);
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <Back to={home} />
      <ActingFor a={a} />
      <h1>{lab ? s.tr(`Give access to ${aName(a, s.lang)}`, `ادي صلاحية على جواز ${aName(a, s.lang)}`) : s.tr('Share from the passport', 'شارك من الجواز')}</h1>
      <Steps n={4} at={step} />
      {step === 0 && (
        <>
          <h3>{s.tr('1. Who should see it?', '١. مين يشوف؟')}</h3>
          <input className="in" placeholder={s.tr('Search verified coaches, clinics, clubs', 'دوّر على مدربين وعيادات ونوادي موثقة')} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="card" style={{ padding: '4px 14px' }}>
            {found.map((m) => { const acc = s.db.accounts.find((x) => x.id === m.accountId)!; const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!; const on = to?.accountId === acc.id && to.workspaceId === ws.id; return (
              <button key={m.id} className="li click" style={{ width: '100%', background: on ? 'var(--p2)' : 'transparent', border: 0, textAlign: 'start' }} onClick={() => setTo({ accountId: acc.id, workspaceId: ws.id, role: m.role })}>
                <Av name={acc.name} /><div className="grow"><div>{acc.name}</div><div className="xs mu">{s.tr(...ROLE_LABEL[m.role])} · {ws.name}</div></div>{on && <Icon n="check" />}
              </button>
            ); })}
          </div>
          <p className="xs mu">{s.tr('Only verified professionals appear. Access is tied to the person and the workspace you pick: if they change club, this access does not move with them.', 'بيظهر بس الأخصائيين الموثقين. الصلاحية مربوطة بالشخص ومساحة العمل اللي اخترتها: لو غيروا النادي، الصلاحية مش بتنتقل معاهم.')}</p>
          <button className="btn pri" disabled={!to} onClick={() => setStep(1)}>{s.tr('Next', 'التالي')}</button>
        </>
      )}
      {step === 1 && (
        <>
          <h3>{s.tr('2. Which items?', '٢. أنهي عناصر؟')}</h3>
          <div className="col" style={{ gap: 8 }}>
            {recs.map((r) => (
              <label key={r.id} className={`chk ${items.includes(r.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={items.includes(r.id)} onChange={() => setItems(toggle(items, r.id))} />
                <div className="grow"><b>{r.label}</b> · {r.title}<div className="xs mu">{typeLabel(r.type, s.tr)} · {fmtDate(r.date, s.lang)}</div></div>
              </label>
            ))}
          </div>
          <label className={`chk ${newTests ? 'on' : ''}`}><input type="checkbox" checked={newTests} onChange={() => setNewTests(!newTests)} /><div><b>{s.tr('Also share future lab tests', 'شارك كمان الاختبارات الجاية')}</b><div className="xs mu">{s.tr('Off by default. Leave off to share only what you ticked.', 'مقفولة افتراضياً. سيبها مقفولة لو عايز تشارك اللي اخترته بس.')}</div></div></label>
          <div className="row"><button className="btn ghost" onClick={() => setStep(0)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" disabled={!items.length && !newTests} onClick={() => setStep(2)}>{s.tr('Next', 'التالي')}</button></div>
        </>
      )}
      {step === 2 && (
        <>
          <h3>{s.tr('3. What can they do, and until when?', '٣. يقدروا يعملوا إيه، ولحد إمتى؟')}</h3>
          <label className="chk on"><input type="checkbox" checked readOnly /><div>{s.tr('Read the chosen items', 'يقرا العناصر المختارة')}</div></label>
          {to?.role === 'coach' && <>
            <label className={`chk ${acts.includes('write_goal') ? 'on' : ''}`}><input type="checkbox" checked={acts.includes('write_goal')} onChange={() => setActs(toggle(acts, 'write_goal'))} /><div>{s.tr('Add training goals to the passport', 'يضيف أهداف تدريب للجواز')}</div></label>
            <label className={`chk ${acts.includes('write_training_note') ? 'on' : ''}`}><input type="checkbox" checked={acts.includes('write_training_note')} onChange={() => setActs(toggle(acts, 'write_training_note'))} /><div>{s.tr('Publish progress updates to the athlete', 'ينشر للرياضي تحديثات عن تقدمه')}</div></label>
          </>}
          {to?.role === 'clinician' && <label className={`chk ${acts.includes('write_episode') ? 'on' : ''}`}><input type="checkbox" checked={acts.includes('write_episode')} onChange={() => setActs(toggle(acts, 'write_episode'))} /><div>{s.tr('Open a care episode and record assessments', 'يفتح حلقة علاجية ويسجل تقييمات')}</div></label>}
          <div className="seg">{[4, 8, 12, 26].map((w) => <button key={w} className={weeks === w ? 'on' : ''} onClick={() => setWeeks(w)}>{w} {s.tr('weeks', 'أسبوع')}</button>)}</div>
          <label className="f">{s.tr('Reason (they will see this)', 'السبب (هيشوفوه)')}<input className="in" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={s.tr('e.g. Plan my next training block', 'مثلاً: خطة التدريب الجاية')} /></label>
          <div className="row"><button className="btn ghost" onClick={() => setStep(1)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" onClick={() => setStep(3)}>{s.tr('Preview', 'معاينة')}</button></div>
        </>
      )}
      {step === 3 && to && (
        <>
          <h3>{s.tr('4. Check exactly what they will see', '٤. راجع بالظبط هيشوفوا إيه')}</h3>
          <div className="card col">
            <div className="row"><Av name={toAcc!.name} /><div><b>{toAcc!.name}</b><div className="xs mu">{toWs!.name}</div></div></div>
            <div className="hr" />
            <div className="sm"><b>{s.tr('Passport of', 'جواز')}:</b> {aName(a, s.lang)} ({a.code})</div>
            <div className="sm"><b>{s.tr('Items', 'العناصر')}:</b> {items.map((id) => s.db.records.find((r) => r.id === id)?.label).join(', ') || '—'}{newTests && ` + ${s.tr('future lab tests', 'اختبارات المعمل الجاية')}`}</div>
            <div className="sm"><b>{s.tr('They can', 'يقدروا')}:</b> {acts.map((x) => s.tr(...ACTION_LABEL[x])).join(', ')}</div>
            <div className="sm"><b>{s.tr('Until', 'لحد')}:</b> {fmtDate(expiry, s.lang)}</div>
            <div className="sm"><b>{s.tr('Not included', 'مش مشمول')}:</b> {s.tr('everything else, other people’s notes, and passing it on to anyone else.', 'أي حاجة تانية، ملاحظات الناس التانية، ومشاركتها مع أي حد تاني.')}</div>
          </div>
          <p className="xs mu">{lab ? s.tr('Access starts at once. The athlete or parent is told, sees it under Who has access, and can end it.', 'الصلاحية بتبدأ فوراً. الرياضي أو ولي الأمر بيتبلغ، وبيشوفها في "مين يشوف"، ويقدر ينهيها.') : s.tr('They get an invitation. Access starts only after they accept from their verified account.', 'هيوصلهم دعوة. الصلاحية بتبدأ بس بعد ما يقبلوا من حسابهم الموثق.')}</p>
          <div className="row"><button className="btn ghost" onClick={() => setStep(2)}>{s.tr('Back', 'رجوع')}</button>
            <button className="btn pri" onClick={async () => { const id = await s.offerGrant({ athleteId: a.id, recipientAccountId: to.accountId, recipientWorkspaceId: to.workspaceId, role: to.role, itemIds: items, actions: newTests ? [...acts, 'read_new_tests'] : acts, expiry, purpose: purpose || (lab ? s.tr('Given by the lab team', 'من فريق المعمل') : s.tr('Shared by the athlete', 'مشاركة من الرياضي')) }); if (!id) return; s.say(lab ? s.tr('Access given. The family has been told.', 'الصلاحية اتفتحت، والأسرة اتبلغت.') : s.tr('Invitation sent.', 'الدعوة اتبعتت.')); go(home); }}>{lab ? s.tr('Give access now', 'ادي الصلاحية دلوقتي') : s.tr('Send invitation', 'ابعت الدعوة')}</button></div>
        </>
      )}
    </div>
  );
}

/* ---------------- Inbox ---------------- */
export function Inbox() {
  const s = useStore();
  const me = s.db.accounts.find((x) => x.id === s.session!.accountId)!;
  const mine = controlledAthletes(s.db, me.id).map((a) => a.id);
  const invs = s.db.invitations.filter((i) => (i.purpose === 'study' ? sentTo(i, me) : i.recipientAccountId === me.id && i.athleteId && mine.includes(i.athleteId))).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const open = invs.filter((i) => i.status === 'pending');
  const done = invs.filter((i) => i.status !== 'pending');
  return (
    <div className="col">
      <h1>{s.tr('Inbox', 'الوارد')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Requests and invitations for you and your children. Nothing is shared with them until you or our lab team approves.', 'الطلبات والدعوات ليك ولأولادك. مفيش حاجة بتتشارك معاهم لحد ما إنت أو فريق المعمل يوافق.')}</p>
      <OpenLinks />
      {open.map((i) => (i.purpose === 'study' ? <StudyInvite key={i.id} i={i} /> : <InviteCard key={i.id} id={i.id} />))}
      {!open.length && !openLinksFor(s.db, me).length && <Empty>{s.tr('No open requests.', 'مفيش طلبات مفتوحة.')}</Empty>}
      {done.length > 0 && <div className="sec"><h2>{s.tr('Earlier', 'قبل كده')}</h2><div className="card" style={{ padding: '4px 14px' }}>{done.map((i) => { const from = s.db.accounts.find((x) => x.id === i.fromAccountId); return <div key={i.id} className="li"><Av name={from?.name ?? ''} /><div className="grow"><div>{from?.name}</div><div className="xs mu">{fmtDate(i.createdAt, s.lang)}</div></div><Pill k={i.status === 'accepted' ? 'ok' : undefined}>{i.status}</Pill></div>; })}</div></div>}
    </div>
  );
}

export function InviteCard({ id }: { id: string }) {
  const s = useStore();
  const i = s.db.invitations.find((x) => x.id === id)!;
  const g = i.grantId ? s.db.grants.find((x) => x.id === i.grantId) : undefined;
  const a = s.db.athletes.find((x) => x.id === i.athleteId)!;
  const from = s.db.accounts.find((x) => x.id === i.fromAccountId)!;
  const ws = s.db.workspaces.find((x) => x.id === i.fromWorkspaceId)!;
  const recsAll = visibleRecords(s.db, s.session, a.id).filter((r) => r.type !== 'goal' && r.visibility === 'published');
  const asked = recsAll.filter((r) => g && (g.itemIds.includes(r.id) || g.requestedTypes?.includes(r.type)));
  const [items, setItems] = useState<string[]>(g ? (g.itemIds.length ? g.itemIds : asked.map((r) => r.id)) : []);
  const [acts, setActs] = useState<GrantAction[]>(g?.actions ?? ['read']);
  const [expiry, setExpiry] = useState(g?.expiry ?? '');
  const [share, setShare] = useState(true);
  const [confirmName, setConfirmName] = useState(false);
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const expired = i.expiresAt < new Date().toISOString();

  return (
    <div className="card hi col">
      <div className="row top"><Av name={from.name} /><div className="grow"><b>{from.name}</b><div className="xs mu">{ws.name} · {fmtDate(i.createdAt, s.lang)} · {s.tr('expires', 'تنتهي')} {fmtDate(i.expiresAt, s.lang)}</div></div><Pill k="sp">{aName(a, s.lang)}</Pill></div>
      {i.note && <div className="banner">“{i.note}”</div>}
      {expired && <div className="banner ac">{s.tr('This invitation has expired and cannot open any records.', 'الدعوة دي انتهت ومش ممكن تفتح أي سجلات.')}</div>}
      {!expired && i.purpose === 'access_request' && g && (
        <>
          <div className="sm"><b>{s.tr('They ask for', 'طالبين')}:</b> {g.purpose}</div>
          <div className="xs mu">{s.tr('Untick anything you do not want to share. You can also shorten the end date.', 'شيل علامة أي حاجة مش عايز تشاركها. وتقدر تقصّر تاريخ الانتهاء.')}</div>
          <div className="col" style={{ gap: 6 }}>
            {asked.map((r) => (
              <label key={r.id} className={`chk ${items.includes(r.id) ? 'on' : ''}`}><input type="checkbox" checked={items.includes(r.id)} onChange={() => setItems(toggle(items, r.id))} /><div><b>{r.label}</b> · {r.title}<div className="xs mu">{typeLabel(r.type, s.tr)} · {fmtDate(r.date, s.lang)}</div></div></label>
            ))}
            {g.actions.filter((x) => x !== 'read').map((x) => <label key={x} className={`chk ${acts.includes(x) ? 'on' : ''}`}><input type="checkbox" checked={acts.includes(x)} onChange={() => setActs(toggle(acts, x))} /><div>{s.tr('Allow them to', 'اسمحلهم')} {s.tr(...ACTION_LABEL[x])}</div></label>)}
          </div>
          <label className="f">{s.tr('Access ends on', 'الصلاحية تنتهي يوم')}<input className="in" type="date" value={expiry} max={g.expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
          {!confirmName ? (
            <div className="row wrap"><button className="btn pri" disabled={!items.length} onClick={() => setConfirmName(true)}>{s.tr('Approve', 'موافقة')}</button><button className="btn" onClick={() => { s.declineRequest(g.id); s.say(s.tr('Declined. Nothing was shared.', 'اترفض. مفيش حاجة اتشاركت.')); }}>{s.tr('Decline', 'رفض')}</button></div>
          ) : (
            <div className="banner sp col" style={{ alignItems: 'stretch' }}>
              <div>{s.tr('Share', 'هتشارك')} <b>{items.length}</b> {s.tr('items from', 'عناصر من جواز')} <b>{aName(a, s.lang)}</b> {s.tr('with', 'مع')} <b>{from.name}</b> {s.tr('until', 'لحد')} <b>{fmtDate(expiry, s.lang)}</b>?</div>
              <div className="row"><button className="btn ghost sm" onClick={() => setConfirmName(false)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri sm" onClick={() => { s.approveRequest(g.id, { itemIds: items, expiry, actions: ['read', ...acts.filter((x) => x !== 'read')] }); s.say(s.tr('Approved. It can be ended any time.', 'تمت الموافقة. ممكن تتنهي في أي وقت.')); }}>{s.tr('Confirm', 'تأكيد')}</button></div>
            </div>
          )}
        </>
      )}
      {!expired && i.purpose === 'affiliation' && (
        <>
          <div className="sm">{s.tr(`${ws.name} invites ${a.firstName} to join.`, `${ws.nameAr ?? ws.name} بتدعو ${a.firstNameAr ?? a.firstName} للانضمام.`)}</div>
          <label className={`chk ${share ? 'on' : ''}`}><input type="checkbox" checked={share} onChange={() => setShare(!share)} /><div>{s.tr('Let them see the summary of tests taken at their event', 'اسمحلهم يشوفوا ملخص الاختبارات اللي اتعملت في الفعالية بتاعتهم')}<div className="xs mu">{s.tr('Joining alone never shares results from other teams or clubs.', 'الانضمام لوحده مش بيشارك نتايج من فرق أو نوادي تانية.')}</div></div></label>
          <div className="row wrap"><button className="btn pri" onClick={() => { s.respondAffiliation(i.id, true, share); s.say(s.tr('Accepted.', 'اتقبلت.')); }}>{s.tr('Accept for', 'قبول لـ')} {s.lang === 'ar' && a.firstNameAr ? a.firstNameAr : a.firstName}</button><button className="btn" onClick={() => { s.respondAffiliation(i.id, false, false); s.say(s.tr('Declined. They will not test or see this child.', 'اترفضت. مش هيقيسوا أو يشوفوا الطفل ده.')); }}>{s.tr('Decline', 'رفض')}</button></div>
        </>
      )}
      <ReportProblem type="invitation" id={i.id} from={i.fromAccountId} />
    </div>
  );
}

/* ---------------- Booking ---------------- */
export function Book() {
  const s = useStore();
  const a = useActiveAthlete();
  const [step, setStep] = useState(0);
  const [pk, setPk] = useState('pk_base');
  const [slot, setSlot] = useState('');
  const [day, setDay] = useState('');
  const [lab, setLab] = useState('');
  const [safe, setSafe] = useState<Record<string, boolean | undefined>>({});
  const [cancel, setCancel] = useState<string | null>(null);
  if (!a) return <NoPassport />;
  const mine = s.db.bookings.filter((b) => b.athleteId === a.id && b.status !== 'cancelled').map((b) => ({ b, sl: s.db.slots.find((x) => x.id === b.slotId) })).filter((x) => x.sl);
  const labs = s.db.locations.filter((l) => l.kind === 'lab' && s.db.slots.some((x) => x.locationId === l.id && free(x) > 0));
  const loc = labs.find((l) => l.id === lab) ?? labs[0];
  const open = s.db.slots.filter((x) => x.locationId === loc?.id && !x.blocked && x.capacity > 0 && Date.parse(x.start) > Date.now());
  const days = [...new Set(open.map((x) => cairoDay(x.start)))];
  const curDay = days.includes(day) ? day : days[0];
  const qs: [string, string, string][] = [
    ['q1', 'Has a doctor ever told you not to do strenuous exercise?', 'هل قال لك دكتور قبل كده متعملش مجهود بدني عنيف؟'],
    ['q2', 'Do you have pain or an injury right now?', 'عندك ألم أو إصابة دلوقتي؟'],
    ['q3', 'Have you felt chest pain, fainted or lost balance during exercise?', 'حسيت بألم في الصدر أو أغمى عليك أو فقدت توازنك وإنت بتتمرن؟'],
  ];
  const answered = qs.every(([k]) => safe[k] !== undefined);
  const anyYes = qs.some(([k]) => safe[k]);
  const p = s.db.packages.find((x) => x.id === pk)!;
  const sl = s.db.slots.find((x) => x.id === slot);
  return (
    <div className="col" style={{ maxWidth: 760 }}>
      <ActingFor a={a} />
      <h1>{s.tr('Book an assessment', 'احجز تقييم')}</h1>
      {mine.length > 0 && step === 0 && (
        <div className="card">
          <h3>{s.tr('Your bookings', 'حجوزاتك')}</h3>
          {mine.map(({ b, sl: x }) => (
            <div key={b.id} className="li"><Icon n="cal" /><div className="grow"><div>{fmtDay(x!.start, s.lang)} · {fmtTime(x!.start, s.lang)} · {(() => { const l = s.db.locations.find((q) => q.id === x!.locationId); return s.lang === 'ar' ? l?.areaAr : l?.area; })()}</div><div className="xs mu">{s.lang === 'ar' ? s.db.packages.find((q) => q.id === b.packageId)?.nameAr : s.db.packages.find((q) => q.id === b.packageId)?.name} · {s.tr('pay at the lab', 'الدفع في المعمل')}</div></div><Pill k={b.status === 'confirmed' ? 'ok' : undefined}>{b.status}</Pill>{b.status === 'confirmed' && <button className="btn sm ghost" onClick={() => setCancel(b.id)}>{s.tr('Cancel', 'إلغاء')}</button>}</div>
          ))}
        </div>
      )}
      <Steps n={4} at={step} />
      {step === 0 && (
        <>
          <h3>{s.tr('1. Choose a package', '١. اختار الباقة')}</h3>
          <div className="grid g3">
            {s.db.packages.map((x) => (
              <button key={x.id} className={`card ${pk === x.id ? 'hi' : ''}`} style={{ textAlign: 'start', cursor: 'pointer' }} onClick={() => setPk(x.id)}>
                <h3>{s.lang === 'ar' ? x.nameAr : x.name}</h3>
                <div className="row" style={{ gap: 14 }}><div><span className="num" style={{ fontSize: 26 }}>{x.minutes}</span> <span className="xs mu">{s.tr('min', 'دقيقة')}</span></div><div><span className="num" style={{ fontSize: 26 }}>{x.tests}</span> <span className="xs mu">{s.tr('tests', 'اختبار')}</span></div></div>
                <p className="sm mu" style={{ marginBottom: 0 }}>{s.lang === 'ar' ? x.descriptionAr : x.description}</p>
                <div className="xs mu" style={{ marginTop: 6 }}>{x.priceEGP ? `EGP ${x.priceEGP}` : s.tr('Price announced at launch', 'السعر هيتعلن مع الإطلاق')}</div>
              </button>
            ))}
          </div>
          <button className="btn pri" onClick={() => setStep(1)}>{s.tr('Next', 'التالي')}</button>
        </>
      )}
      {step === 1 && (
        <>
          <h3>{s.tr('2. Pick a place and a time', '٢. اختار المكان والميعاد')}</h3>
          <LocationTabs list={labs} value={loc?.id ?? ''} onChange={(l) => { setLab(l); setDay(''); setSlot(''); }} />
          {!loc && <Empty>{s.tr('No times are open right now. Please check again soon.', 'مفيش مواعيد مفتوحة دلوقتي. جرب تاني قريب.')}</Empty>}
          {days.length > 0 && <DayPicker from={days[0]} to={days[days.length - 1]} value={curDay} open={(d) => days.includes(d)} onChange={(d) => { setDay(d); setSlot(''); }} />}
          <div className="grid g3">
            {open.filter((x) => cairoDay(x.start) === curDay).map((x) => { const full = x.booked >= x.capacity; return (
              <button key={x.id} disabled={full} className={`card ${slot === x.id ? 'hi' : ''}`} style={{ cursor: full ? 'not-allowed' : 'pointer', opacity: full ? 0.45 : 1, textAlign: 'start' }} onClick={() => setSlot(x.id)}>
                <div className="num" style={{ fontSize: 26 }}>{fmtTime(x.start, s.lang)}</div>
                <div className="xs mu">{full ? s.tr('Full', 'كامل') : x.capacity - x.booked === 1 ? s.tr('1 place left', 'مكان واحد فاضي') : `${x.capacity - x.booked} ${s.tr('places left', 'أماكن فاضية')}`}</div>
              </button>
            ); })}
          </div>
          <p className="xs mu">{s.tr('Mobile lab visits to clubs and schools are booked by the organisation as a testing day.', 'زيارات المعمل المتنقل للنوادي والمدارس بتتحجز من المؤسسة كيوم قياس.')}</p>
          <div className="row"><button className="btn ghost" onClick={() => setStep(0)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" disabled={!slot} onClick={() => setStep(2)}>{s.tr('Next', 'التالي')}</button></div>
        </>
      )}
      {step === 2 && (
        <>
          <h3>{s.tr('3. Quick safety check', '٣. فحص أمان سريع')}</h3>
          {qs.map(([k, en, ar]) => (
            <div key={k} className="card row sb wrap"><div className="grow" style={{ minWidth: 200 }}>{s.tr(en, ar)}</div><div className="seg"><button className={safe[k] === false ? 'on' : ''} onClick={() => setSafe({ ...safe, [k]: false })}>{s.tr('No', 'لأ')}</button><button className={safe[k] === true ? 'on' : ''} onClick={() => setSafe({ ...safe, [k]: true })}>{s.tr('Yes', 'أيوه')}</button></div></div>
          ))}
          {anyYes && <div className="banner ac">{s.tr('Thanks for telling us. You can still book. Our tester will talk to you first and only run maximal tests if it is safe; we may ask for a doctor’s note.', 'شكراً إنك قلتلنا. تقدر تحجز عادي. الأخصائي هيتكلم معاك الأول ومش هيعمل اختبارات بأقصى مجهود غير لو آمن، وممكن نطلب ورقة من الدكتور.')}</div>}
          <p className="xs mu">{s.tr('A full paper health questionnaire is completed with the tester at check-in.', 'استبيان صحي ورقي كامل بيتملي مع الأخصائي وقت الحضور.')}</p>
          <div className="row"><button className="btn ghost" onClick={() => setStep(1)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" disabled={!answered} onClick={() => setStep(3)}>{s.tr('Next', 'التالي')}</button></div>
        </>
      )}
      {step === 3 && sl && (
        <>
          <h3>{s.tr('4. Confirm', '٤. تأكيد')}</h3>
          <div className="card">
            <dl className="kv">
              <dt>{s.tr('Athlete', 'الرياضي')}</dt><dd><b>{aName(a, s.lang)}</b> · {a.code}</dd>
              <dt>{s.tr('Package', 'الباقة')}</dt><dd>{s.lang === 'ar' ? p.nameAr : p.name} · {p.minutes} {s.tr('min', 'دقيقة')}</dd>
              <dt>{s.tr('When', 'إمتى')}</dt><dd>{fmtDay(sl.start, s.lang)} · {fmtTime(sl.start, s.lang)} ({s.tr('Cairo time', 'بتوقيت القاهرة')})</dd>
              <dt>{s.tr('Where', 'فين')}</dt><dd>{(() => { const l = s.db.locations.find((x) => x.id === sl.locationId); return s.lang === 'ar' ? l?.nameAr : l?.name; })()}</dd>
              <dt>{s.tr('Payment', 'الدفع')}</dt><dd>{s.tr('Pay at the lab', 'الدفع في المعمل')}</dd>
            </dl>
          </div>
          <p className="xs mu">{s.tr('We confirm on WhatsApp. Wear sports clothes and trainers; arrive 10 minutes early.', 'هنأكدلك على واتساب. البس لبس رياضي وكوتشي، وتعالى قبل الميعاد بـ 10 دقايق.')}</p>
          <div className="row"><button className="btn ghost" onClick={() => setStep(2)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" onClick={async () => { if (free(sl) < 1) { s.say(s.tr('That time has just been taken. Pick another.', 'الميعاد ده لسه محجوز. اختار غيره.')); setSlot(''); setStep(1); return; } const no = bookingProblem(s.db, a.id, slot); if (no) { s.say(no === 'same_time' ? s.tr('Already booked at this time. Pick another.', 'فيه حجز بالفعل في الميعاد ده. اختار غيره.') : s.tr(`You can have ${MAX_AHEAD} sessions booked at a time. Cancel one first, or ask the lab.`, `أقصى حاجة ${MAX_AHEAD} جلسات محجوزة في نفس الوقت. إلغي واحدة الأول، أو كلم المعمل.`)); return; } if (!(await s.book({ athleteId: a.id, slotId: slot, packageId: pk, safetyCheckDone: true }))) return; s.say(s.tr('Booked. See you at the lab.', 'تم الحجز. نشوفك في المعمل.')); setStep(0); setSlot(''); setSafe({}); }}>{s.tr('Confirm booking', 'أكد الحجز')}</button></div>
        </>
      )}
      <Modal open={!!cancel} onClose={() => setCancel(null)} title={s.tr('Cancel this booking?', 'تلغي الحجز ده؟')}>
        <p>{s.tr('Your place goes back to the schedule.', 'مكانك هيرجع للجدول.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setCancel(null)}>{s.tr('Keep it', 'سيبه')}</button><button className="btn pri" onClick={() => { s.cancelBooking(cancel!); setCancel(null); s.say(s.tr('Booking cancelled.', 'الحجز اتلغى.')); }}>{s.tr('Cancel booking', 'إلغي الحجز')}</button></div>
      </Modal>
    </div>
  );
}

/* ---------------- Goals ---------------- */
export function Goals() {
  const s = useStore();
  const a = useActiveAthlete();
  const [mk, setMk] = useState('cmj');
  const [val, setVal] = useState('');
  const [by, setBy] = useState('');
  if (!a) return <NoPassport />;
  const recs = visibleRecords(s.db, s.session, a.id);
  const goals = recs.filter((r) => r.type === 'goal');
  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <Back to="/" />
      <ActingFor a={a} />
      <h1>{s.tr('Goals', 'الأهداف')}</h1>
      {goals.map((g) => {
        const tv = g.values?.[0];
        const ser = tv ? series(recs, tv.metric) : [];
        const cur = ser[ser.length - 1]?.value;
        const m = tv ? metric(tv.metric) : undefined;
        const pct = tv && cur !== undefined && ser.length ? Math.max(0, Math.min(100, m!.better === 'higher' ? ((cur - ser[0].value) / (tv.value - ser[0].value || 1)) * 100 : ((ser[0].value - cur) / (ser[0].value - tv.value || 1)) * 100)) : 0;
        return (
          <div key={g.id} className="card">
            <div className="row sb wrap"><b>{g.title}</b><SourceTag r={g} /></div>
            {tv && m && <><div className="row sb sm" style={{ margin: '8px 0 6px' }}><span className="mu">{s.tr('Now', 'دلوقتي')} <span className="num" style={{ color: 'var(--ink)', fontSize: 18 }}>{cur !== undefined ? fmtVal(tv.metric, cur) : '—'}</span> {m.unit}</span><span className="mu">{s.tr('Target', 'الهدف')} <span className="num" style={{ color: 'var(--ink)', fontSize: 18 }}>{fmtVal(tv.metric, tv.value)}</span> {m.unit}</span></div><div className="bar"><i style={{ width: `${pct}%` }} /></div></>}
            <div className="xs mu" style={{ marginTop: 6 }}>{s.db.accounts.find((x) => x.id === g.authorAccountId)?.name} · {fmtDate(g.date, s.lang)}</div>
          </div>
        );
      })}
      <div className="card col">
        <h3>{s.tr('Set a goal', 'حط هدف')}</h3>
        <div className="grid g3">
          <label className="f">{s.tr('Test', 'الاختبار')}<select className="in" value={mk} onChange={(e) => setMk(e.target.value)}>{METRICS.filter((m) => m.group !== 'growth').map((m) => <option key={m.key} value={m.key}>{s.lang === 'ar' ? m.ar : m.en}</option>)}</select></label>
          <label className="f">{s.tr('Target', 'الهدف')} ({metric(mk).unit})<input className="in" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></label>
          <label className="f">{s.tr('By', 'قبل')}<input className="in" type="date" value={by} onChange={(e) => setBy(e.target.value)} /></label>
        </div>
        <button className="btn pri" disabled={!(+val > 0)} onClick={() => { s.addRecord({ athleteId: a.id, type: 'goal', title: `${s.lang === 'ar' ? metric(mk).ar : metric(mk).en}: ${val} ${metric(mk).unit}${by ? ` ${s.tr('by', 'قبل')} ${fmtDate(by, s.lang)}` : ''}`, values: [{ metric: mk, value: +val }] }); setVal(''); s.say(s.tr('Goal saved.', 'الهدف اتحفظ.')); }}>{s.tr('Save goal', 'احفظ الهدف')}</button>
      </div>
    </div>
  );
}

/* ---------------- Guardian: children ---------------- */
export function Children() {
  const s = useStore();
  const kids = controlledAthletes(s.db, s.session!.accountId);
  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <Back to="/account" />
      <h1>{s.tr('My children', 'أولادي')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Each child’s sharing is managed separately. Approving something for one child never shows a sibling’s data.', 'المشاركة لكل طفل بتتدار لوحدها. الموافقة لطفل عمرها ما بتظهر بيانات أخوه.')}</p>
      {kids.map((k) => {
        const live = s.db.grants.filter((g) => g.athleteId === k.id && grantIsLive(g)).length;
        const au = s.db.authorities.find((x) => x.athleteId === k.id && x.controllerAccountId === s.session!.accountId);
        return (
          <div key={k.id} className="card row wrap">
            <Av name={`${k.firstName} ${k.lastName}`} />
            <div className="grow" style={{ minWidth: 200 }}><b>{aName(k, s.lang)}</b><div className="xs mu">{k.code} · {ageGroup(k.dob)} · {live} {s.tr('active permissions', 'صلاحيات سارية')}</div>{au?.validUntil && <div className="xs mu">{s.tr('Control passes to', 'التحكم بينتقل لـ')} {k.firstName} {s.tr('on', 'يوم')} {fmtDate(au.validUntil, s.lang)}</div>}</div>
            <ReportActions a={k} small />
            <button className="btn sm" onClick={() => s.setActiveAthlete(k.id)}>{s.tr('Open', 'افتح')}</button>
          </div>
        );
      })}
      <button className="btn pri" onClick={() => go('/onboard')}><Icon n="plus" s={16} />{s.tr('Add a child', 'ضيف طفل')}</button>
    </div>
  );
}

/* ---------------- Consents ---------------- */
export function Consents() {
  const s = useStore();
  const a = useActiveAthlete();
  const [stop, setStop] = useState(false);
  if (!a) return <NoPassport />;
  const items: { k: 'testing' | 'data_processing' | 'research_contact' | 'marketing' | 'photos'; en: string; ar: string; req?: boolean }[] = [
    { k: 'testing', en: 'Physical testing at the lab', ar: 'الاختبارات البدنية في المعمل', req: true },
    { k: 'data_processing', en: 'Storing and processing results for the passport', ar: 'حفظ ومعالجة النتايج للجواز', req: true },
    { k: 'research_contact', en: 'May be invited to approved research studies (you still decide each time)', ar: 'ممكن يتبعتلك دعوة لدراسات بحثية معتمدة (وبتقرر كل مرة)' },
    { k: 'photos', en: 'Photos or video during testing', ar: 'صور أو فيديو أثناء الاختبار' },
    { k: 'marketing', en: 'News and offers from Athlete 360°', ar: 'أخبار وعروض من Athlete 360°' },
  ];
  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <Back to="/account" />
      <ActingFor a={a} />
      <h1>{s.tr('Consents', 'الموافقات')}</h1>
      {items.map((it) => {
        const c = s.db.consents.find((x) => x.subjectAthleteId === a.id && x.purpose === it.k);
        const on = !!c?.grantedAt && !c.withdrawnAt;
        return (
          <div key={it.k} className="card row sb wrap">
            <div className="grow" style={{ minWidth: 220 }}><div>{s.tr(it.en, it.ar)}</div><div className="xs mu">{c ? `v${c.version} · ${on ? s.tr('given', 'متاحة') + ' ' + fmtDate(c.grantedAt, s.lang) : s.tr('withdrawn', 'مسحوبة') + ' ' + fmtDate(c.withdrawnAt, s.lang)}` : s.tr('not given', 'مش متاحة')}{it.req ? ` · ${s.tr('needed for testing', 'مطلوبة للاختبار')}` : ''}</div></div>
            <div className="seg"><button className={on ? 'on' : ''} onClick={() => s.setConsent(a.id, it.k, true)}>{s.tr('On', 'تشغيل')}</button><button className={!on ? 'on' : ''} onClick={() => (it.k === 'data_processing' && on ? setStop(true) : s.setConsent(a.id, it.k, false))}>{s.tr('Off', 'إيقاف')}</button></div>
          </div>
        );
      })}
      <MyStudies a={a} />
      <Modal open={stop} onClose={() => setStop(false)} title={s.tr('Stop storing results?', 'توقف حفظ النتايج؟')}>
        <p>{s.tr('From now on nobody can add results or notes to this passport, the lab included. What is already in it stays, and you can switch this on again. To remove everything, use Delete my account.', 'من دلوقتي محدش هيقدر يضيف نتايج أو ملاحظات للجواز ده، ولا حتى المعمل. اللي فيه بيفضل، وتقدر تشغلها تاني. لو عايز تشيل كل حاجة، استخدم امسح حسابي.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setStop(false)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" onClick={() => { s.setConsent(a.id, 'data_processing', false); setStop(false); }}>{s.tr('Stop storing', 'وقف الحفظ')}</button></div>
      </Modal>
    </div>
  );
}

/* ---------------- Access history ---------------- */
export function History() {
  const s = useStore();
  const a = useActiveAthlete();
  if (!a) return <NoPassport />;
  const ev = s.db.audit.filter((e) => e.athleteId === a.id);
  return (
    <div className="col">
      <Back to="/access" />
      <ActingFor a={a} />
      <h1>{s.tr('Access history', 'سجل الوصول')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Every view, approval, change and refusal on this passport.', 'كل مشاهدة وموافقة وتعديل ورفض على الجواز ده.')}</p>
      <div className="card" style={{ padding: '4px 14px' }}>
        <Activity events={ev} />
      </div>
    </div>
  );
}
