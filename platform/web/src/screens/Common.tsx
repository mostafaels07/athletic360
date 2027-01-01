import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from '../data/store';
import { ROLE_LABEL, visibleRecords, controlledAthletes, labTeam, sentTo } from '../data/access';
import { metric } from '../data/metrics';
import { byDate, compareRows, visits } from '../data/compare';
import type { Athlete, PassportRecord } from '../data/types';
import { navFor, tabsFor } from '../nav';
import { siteLink, type SitePage } from '../data/links';
import { OpenLinks } from './Join';
import { OnThisPhone, PhoneHint } from './Phone';
import { ReportActions } from './ReportActions';
import { ReportDetail } from './ReportDetail';
import { BlockedPeople } from './Safety';
import { Av, Back, Delta, Empty, Icon, Logo, Pill, aName, age, ageGroup, fmtDate, fmtTime, fmtVal, go, mLabel, sport, sideOf } from '../ui/ui';

const PAGES: [SitePage, string, string, string][] = [
  ['faq', 'inbox', 'Help and contact', 'المساعدة والتواصل'], ['privacy', 'lock', 'Privacy', 'الخصوصية'], ['terms', 'doc', 'Terms of use', 'شروط الاستخدام'],
];
/** Both stores want these inside the app. On the sign-in page they are one line, in Account a list. */
export function SiteLinks({ list }: { list?: boolean }) {
  const s = useStore();
  return <>{PAGES.map(([page, icon, en, ar]) => list
    ? <a key={page} className="li click" href={siteLink(page, s.lang)} target="_blank" rel="noopener"><Icon n={icon} /><div className="grow">{s.tr(en, ar)}</div><Icon n="arrow" s={16} /></a>
    : <a key={page} href={siteLink(page, s.lang)} target="_blank" rel="noopener">{s.tr(en, ar)}</a>)}</>;
}

export function Account() {
  const s = useStore();
  const me = s.db.accounts.find((a) => a.id === s.session!.accountId)!;
  const mems = s.db.memberships.filter((m) => m.accountId === me.id && m.status === 'active');
  const cur = mems.find((m) => m.id === s.session!.membershipId)!;
  const { more } = tabsFor(navFor(s.db.workspaces.find((w) => w.id === cur.workspaceId)!.kind, cur.role));
  const person = cur.role === 'athlete' || cur.role === 'guardian';
  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <div className="row"><Av name={me.name} lg /><div><h1>{me.name}</h1><div className="sm mu" dir="ltr" style={{ textAlign: 'start' }}>{me.phone.replace(/(\d{3})\s?(\d{4})$/, '••• $2')}</div></div></div>
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Roles and workspaces', 'الأدوار ومساحات العمل')}</h3>
        <p className="xs mu" style={{ marginTop: 0 }}>{s.tr('One login can hold several roles. Each session uses one at a time, and rights never carry over between them.', 'تسجيل دخول واحد ممكن يكون فيه أكتر من دور. كل مرة بتستخدم دور واحد، والصلاحيات مش بتنتقل بينهم.')}</p>
        {mems.map((m) => { const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!; const on = m.id === cur.id; return (
          <button key={m.id} className="li click" style={{ width: '100%', background: on ? 'var(--p2)' : 'transparent', border: 0, textAlign: 'start', borderRadius: 10, padding: '12px 8px' }} onClick={() => s.switchMembership(m.id)}>
            <Icon n={ws.kind === 'personal' ? 'user' : 'team'} /><div className="grow"><div>{ws.kind === 'personal' ? s.tr('My own space', 'مساحتي') : (s.lang === 'ar' && ws.nameAr ? ws.nameAr : ws.name)}</div><div className="xs mu">{s.tr(...ROLE_LABEL[m.role])}</div></div>{on ? <Pill k="ok">{s.tr('current', 'الحالي')}</Pill> : <Icon n="arrow" s={16} />}
          </button>
        ); })}
      </div>
      <OpenLinks />
      {s.db.invitations.filter((i) => i.purpose === 'staff' && i.role && i.status === 'pending' && i.fromAccountId !== me.id && sentTo(i, me) && s.db.workspaces.find((w) => w.id === i.fromWorkspaceId)?.kind === 'lab').map((i) => (
        <div key={i.id} className="card hi" data-staff-invite={i.id}>
          <h3>{s.tr('Join the lab team', 'انضم لفريق المعمل')}</h3>
          <p style={{ marginTop: 0 }}>{s.db.workspaces.find((w) => w.id === i.fromWorkspaceId)?.name} · {s.tr(...ROLE_LABEL[i.role!])}{i.locationIds?.length ? ` · ${s.tr('in charge of the schedule at', 'مسؤول عن مواعيد')} ${i.locationIds.map((q) => s.db.locations.find((l) => l.id === q)).map((l) => (s.lang === 'ar' ? l?.areaAr : l?.area)).join(', ')}` : ''}</p>
          <div className="row"><button className="btn pri sm" onClick={() => { s.respondStaff(i.id, true); s.say(s.tr('You joined. Switch to the lab below.', 'انضميت. حوّل للمعمل من تحت.')); }}>{s.tr('Join', 'انضم')}</button><button className="btn sm" onClick={() => s.respondStaff(i.id, false)}>{s.tr('Decline', 'ارفض')}</button></div>
        </div>
      ))}
      {person && (
        <div className="card" style={{ padding: '4px 14px' }}>
          {cur.role === 'guardian' && <a className="li click" href="#/children"><Icon n="users" /><div className="grow">{s.tr('My children', 'أولادي')}<div className="xs mu">{controlledAthletes(s.db, me.id).length} {s.tr('linked', 'مربوطين')}</div></div><Icon n="arrow" s={16} /></a>}
          <a className="li click" href="#/goals"><Icon n="target" /><div className="grow">{s.tr('Goals', 'الأهداف')}</div><Icon n="arrow" s={16} /></a>
          <a className="li click" href="#/consents"><Icon n="check" /><div className="grow">{s.tr('Consents', 'الموافقات')}</div><Icon n="arrow" s={16} /></a>
          <a className="li click" href="#/history"><Icon n="log" /><div className="grow">{s.tr('Access history', 'سجل الوصول')}</div><Icon n="arrow" s={16} /></a>
          {s.mode === 'demo' && <div className="li"><Icon n="lock" /><div className="grow">{s.tr('Private Lounge', 'الصالة الخاصة')}<div className="xs mu">{s.tr('Coming later', 'قريباً')}</div></div></div>}
        </div>
      )}
      {more.length > 0 && <div className="card mobile-only" style={{ padding: '4px 14px' }} data-more>{more.map((n) => <a key={n.to} className="li click" href={'#' + n.to}><Icon n={n.icon} /><div className="grow">{s.tr(n.en, n.ar)}</div><Icon n="arrow" s={16} /></a>)}</div>}
      <OnThisPhone />
      <BlockedPeople />
      <div className="card" style={{ padding: '4px 14px' }}>
        <SiteLinks list />
        <a className="li click" href="#/delete-account" style={{ color: 'var(--bad)' }}><Icon n="trash" /><div className="grow">{s.tr('Delete my account', 'امسح حسابي')}</div><Icon n="arrow" s={16} /></a>
      </div>
      <p className="xs mu" style={{ margin: 0 }}>{s.tr('Athlete 360° measures physical performance. It is not a medical device and does not diagnose, treat, cure or prevent any medical condition. Ask a doctor about your health, and before you act on a result.', 'Athlete 360° بيقيس الأداء البدني. مش جهاز طبي ومش بيشخص أو يعالج أو يشفي أو يمنع أي حالة طبية. اسأل دكتور عن صحتك، وقبل ما تتصرف بناءً على نتيجة.')}</p>
      <div className="row wrap">
        <button className="btn" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}><Icon n="globe" s={16} />{s.lang === 'en' ? 'العربية' : 'English'}</button>
        <button className="btn" onClick={() => s.signOut()}><Icon n="out" s={16} />{s.tr('Sign out', 'خروج')}</button>
      </div>
      {s.mode === 'demo' && <p className="xs mu">{s.tr('Preview build with fictional data. Sign out to preview another person.', 'نسخة تجريبية ببيانات وهمية. اخرج علشان تجرب شخص تاني.')}</p>}
    </div>
  );
}

export function Notifications() {
  const s = useStore();
  const list = s.db.notifications.filter((n) => n.accountId === s.session!.accountId);
  const unread = list.some((n) => !n.read);
  useEffect(() => { if (unread) { const t = setTimeout(() => s.markRead(), 1500); return () => clearTimeout(t); } }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="col" style={{ maxWidth: 680 }}>
      <h1>{s.tr('Notifications', 'الإشعارات')}</h1>
      <PhoneHint />
      <div className="card" style={{ padding: '4px 14px' }}>
        {list.map((n) => (
          <a key={n.id} className="li click" href={n.link ? '#' + n.link : undefined} style={{ fontWeight: n.read ? 400 : 700 }}>
            <Icon n="bell" /><div className="grow"><div className="sm">{s.lang === 'ar' ? n.textAr : n.text}</div><div className="xs mu">{fmtDate(n.at, s.lang)} · {fmtTime(n.at, s.lang)}</div></div>{!n.read && <Pill k="ac" dot>{s.tr('new', 'جديد')}</Pill>}
          </a>
        ))}
        {!list.length && <Empty>{s.tr('Nothing yet.', 'مفيش حاجة لسه.')}</Empty>}
      </div>
    </div>
  );
}

/** The records a report is built from. Unpublished lab drafts never reach a report.
 *  Every published test has its own report: `test` picks one, and the report shows what was known then. Without it, the newest. */
export function useReport(a: Athlete | undefined, test?: string) {
  const s = useStore();
  const every = a ? visibleRecords(s.db, s.session, a.id).filter((r) => r.visibility === 'published' || (r.type !== 'test_result' && r.type !== 'report')) : [];
  const all = every.filter((r) => r.type === 'test_result' && r.values?.length).sort(byDate);
  const at = test ? all.findIndex((t) => t.id === test) : all.length - 1;
  const tests = all.slice(0, at + 1), last = tests[at] as PassportRecord | undefined, next = all[at + 1] as PassportRecord | undefined;
  const day = (r?: PassportRecord) => r?.date.slice(0, 10) ?? '';
  const recs = next ? every.filter((r) => (r.type === 'test_result' ? tests.includes(r) : day(r) < day(next) || day(r) === day(last))) : every;
  /** Written for this test: from its day until the next one. */
  const words = recs.filter((r) => r.type === 'report' && last && day(r) >= day(last));
  const before = visits(tests).slice(0, -1).pop();
  /** Released since the visit before this one. */
  const summaries = recs.filter((r) => r.type === 'summary' && day(r) > day(before));
  return { recs, tests, last, before, all, next, rep: words[0] as PassportRecord | undefined, summaries };
}

/** The two pages of the assessment report. The screen, print and the shared PDF all draw this. */
export function ReportPages({ a, test }: { a: Athlete; test?: string }) {
  const s = useStore();
  const { recs, tests, last, before, next, rep, summaries: summ } = useReport(a, test);
  if (!last) return null;
  const goals = recs.filter((r) => r.type === 'goal').slice(0, 5); // the newest first
  const rows = compareRows(tests);
  return (
    <>
      <div className="card rp1" style={{ padding: 24 }} data-ready="1">
        <div className="row sb wrap" style={{ marginBottom: 16 }}><Logo h={18} /><div className="xs mu">{s.tr('Assessment report', 'تقرير التقييم')} · {fmtDate(last.date, s.lang)}</div></div>
        <div className="row wrap top" style={{ gap: 24 }}>
          <div className="grow"><h1>{aName(a, s.lang)}</h1><div className="sm mu">{a.code} · {a.sports.map((x) => sport(x, s.lang)).join(', ')} · {ageGroup(a.dob, last.date)} ({age(a.dob, last.date)})</div></div>
          <div className="col" style={{ gap: 4, alignItems: 'flex-end' }}><Pill k="ok">✓ {s.tr('Lab-verified results', 'نتايج موثقة من المعمل')}</Pill><span className="xs mu">{before ? <>{s.tr('Compared with', 'مقارنة بـ')} {before.label} {fmtDate(before.date, s.lang)} → {last.label}</> : s.tr('First test', 'أول قياس')}</span></div>
        </div>
        <div className="hr" />
        <table className="tbl rp1-tbl stack" style={{ '--n': 3 } as CSSProperties}>
          <thead><tr><th>{s.tr('Test', 'الاختبار')}</th><th>{s.tr('Previous', 'السابق')}</th><th>{next ? s.tr('This test', 'القياس ده') : s.tr('Latest', 'الأحدث')}</th><th>{s.tr('Change since last test', 'التغيير منذ آخر قياس')}</th></tr></thead>
          <tbody>{rows.map((r) => { const m = metric(r.k); return (
            <tr key={r.k} data-k={r.k} data-ch={r.ch ?? ''} data-prev={r.prev ? r.prev.value : ''} data-cur={r.cur.value}><td>{mLabel(r.k, s.lang)} <span className="xs mu">{m.unit}{sideOf(r.of, s.tr)}</span></td><td className="num mu" style={{ fontSize: 17 }}>{r.prev ? fmtVal(r.k, r.prev.value) : '—'}{r.prev && r.prev.label !== before?.label ? <span className="xs mu"> ({r.prev.label})</span> : null}</td><td className="num" style={{ fontSize: 17 }}>{fmtVal(r.k, r.cur.value)}</td><td>{r.prev ? <Delta from={r.prev.value} to={r.cur.value} better={m.better} unit={m.unit} k={r.k} /> : <span className="xs mu">{s.tr('First test', 'أول قياس')}</span>}</td></tr>
          ); })}</tbody>
        </table>
        {rep?.text && <><div className="hr" /><h3>{s.tr('Tester’s summary', 'ملخص الأخصائي')}</h3><p style={{ marginTop: 0 }}>{rep.text}</p></>}
        {summ.length > 0 && <><h3>{s.tr('Released clinical summary', 'الملخص العلاجي المنشور')}</h3>{summ.map((x) => <p key={x.id} className="sm" style={{ marginTop: 0 }}>{x.text}</p>)}</>}
        {goals.length > 0 && <><h3>{s.tr('Goals', 'الأهداف')}</h3><ul className="sm" style={{ marginTop: 0 }}>{goals.map((g) => <li key={g.id}>{g.title}</li>)}</ul></>}
        <div className="hr" />
        <p className="xs mu" style={{ margin: 0 }}>{s.tr('Measured by Athlete 360° testers on TecnoBody equipment. This report describes physical performance. It does not diagnose injury or predict an athlete’s future. Ask a doctor about any health question.', 'متقاسة بواسطة أخصائيي Athlete 360° على أجهزة TecnoBody. التقرير ده بيوصف الأداء البدني. مش بيشخص إصابات ولا بيتنبأ بمستقبل الرياضي. لأي سؤال عن صحتك اسأل دكتور.')}</p>
      </div>
      <ReportDetail a={a} tests={tests} old={!!next} sides={recs.filter((r) => r.values?.some((v) => v.side))} />
    </>
  );
}

/** Assessment report on screen, with Share, Send and Save, and the way to every other test's report. */
export function Report({ id, test }: { id?: string; test?: string }) {
  const s = useStore();
  const a = s.db.athletes.find((x) => x.id === id);
  const { last, all, next } = useReport(a, test);
  const { openAthlete } = s;
  useEffect(() => { if (a) openAthlete(a.id); }, [a?.id, openAthlete]);
  if (!a) return <Empty>{s.tr('Not found.', 'مش موجود.')}</Empty>;
  const back = labTeam(s.db, s.session) ? `/athlete/${a.id}` : '/passport';
  if (!last) return <div className="col"><Back to={back} /><Empty>{s.busy ? s.tr('Loading…', 'جاري التحميل…') : test ? s.tr('This report is not available.', 'التقرير ده مش متاح.') : s.tr('No lab results yet.', 'مفيش نتايج معمل لسه.')}</Empty></div>;
  const at = all.indexOf(last), open = (t: PassportRecord) => go(`/report/${a.id}/${t.id}`);
  return (
    <div className="col" style={{ maxWidth: 820 }}>
      <div className="row sb wrap noprint"><Back to={back} /><ReportActions key={last.id} a={a} test={last.id} save /></div>
      {all.length > 1 && <div className="card col noprint" style={{ gap: 10 }} data-report-picker>
        <label className="f">{s.tr(`Reports (${all.length})`, `التقارير (${all.length})`)}<select className="in" value={last.id} onChange={(e) => open(all.find((t) => t.id === e.target.value)!)}>{[...all].reverse().map((t, i) => <option key={t.id} value={t.id}>{t.label} · {fmtDate(t.date, s.lang)}{i ? '' : ` · ${s.tr('newest', 'الأحدث')}`}</option>)}</select></label>
        <div className="row sb wrap"><button className="btn sm" disabled={at < 1} onClick={() => open(all[at - 1])}>{s.tr('Older', 'أقدم')}</button><button className="btn sm" disabled={!next} onClick={() => open(all[at + 1])}>{s.tr('Newer', 'أحدث')}</button></div>
        {next && <div className="xs mu">{s.tr('An older report, as it was on that day. Newer results are not in it.', 'تقرير قديم زي ما كان في يومه. النتايج الأحدث مش فيه.')}</div>}
      </div>}
      <ReportPages a={a} test={last.id} />
    </div>
  );
}

/** Every report of an athlete, year by year. */
export function ReportList({ a }: { a: Athlete }) {
  const s = useStore();
  const { all } = useReport(a);
  const [full, setFull] = useState(false);
  if (!all.length) return null;
  const list = [...all].reverse(), show = full ? list : list.slice(0, 6);
  return (
    <div className="card" style={{ padding: '4px 14px' }} data-reports>
      <h3 style={{ marginTop: 10 }}>{s.tr('Reports', 'التقارير')} <span className="num mu">{all.length}</span></h3>
      {show.map((t, i) => { const y = t.date.slice(0, 4); return <div key={t.id}>
        {(!i || show[i - 1].date.slice(0, 4) !== y) && <div className="xs mu" style={{ marginTop: 10 }}><b className="num">{y}</b></div>}
        <a className="li click" href={`#/report/${a.id}/${t.id}`}><span className="num" style={{ width: 40, fontSize: 18 }}>{t.label}</span><div className="grow"><div>{fmtDate(t.date, s.lang)}{!i && <> <Pill k="ok">{s.tr('newest', 'الأحدث')}</Pill></>}</div><div className="xs mu">{t.title}</div></div><Icon n="arrow" s={16} /></a>
      </div>; })}
      {list.length > show.length && <button className="btn sm" style={{ margin: '10px 0' }} onClick={() => setFull(true)}>{s.tr(`Show all ${list.length}`, `اعرض الكل (${list.length})`)}</button>}
    </div>
  );
}

export function NotFound() {
  const s = useStore();
  const roles = s.db.memberships.filter((m) => m.accountId === s.session!.accountId && m.status === 'active').length;
  return <div className="col"><Empty>{s.tr('This page is not available for your current role.', 'الصفحة دي مش متاحة للدور الحالي.')}</Empty><div className="row wrap">{roles > 1 && <a className="btn pri" href="#/account">{s.tr('Switch role', 'تغيير الدور')}</a>}<a className="btn" href="#/">{s.tr('Go home', 'الرئيسية')}</a></div></div>;
}
