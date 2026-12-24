import { useEffect } from 'react';
import { useStore } from './data/store';
import { activeMembership, controlledAthletes, ROLE_LABEL } from './data/access';
import { badge, refreshPhone } from './data/push';
import type { Role, WorkspaceKind } from './data/types';
import { Icon, Logo, useRoute, aName } from './ui/ui';
import { SignIn, Onboard } from './screens/SignIn';
import * as Person from './screens/Person';
import * as Pro from './screens/Pro';
import * as Org from './screens/Org';
import * as Research from './screens/Research';
import * as Lab from './screens/Lab';
import * as Sched from './screens/Schedule';
import * as Common from './screens/Common';
import { DeleteAccount } from './screens/DeleteAccount';
import { ErrorBoundary } from './ui/ErrorBoundary';

type NavItem = { to: string; icon: string; en: string; ar: string; sEn?: string; sAr?: string };

function navFor(kind: WorkspaceKind, role: Role): NavItem[] {
  const acc: NavItem = { to: '/account', icon: 'user', en: 'Account', ar: 'الحساب' };
  if (role === 'athlete' || role === 'guardian')
    return [
      { to: '/', icon: 'home', en: 'Home', ar: 'الرئيسية' },
      { to: '/passport', icon: 'pass', en: 'Passport', ar: 'الجواز' },
      { to: '/access', icon: 'shield', en: 'Who has access', ar: 'مين يشوف', sEn: 'Access', sAr: 'الصلاحيات' },
      { to: '/book', icon: 'cal', en: 'Book', ar: 'احجز' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  if (kind === 'lab') {
    const checkin = { to: '/', icon: 'check', en: 'Check-in', ar: 'تسجيل الحضور', sAr: 'الحضور' };
    const schedule = { to: '/schedule', icon: 'cal', en: 'Schedule', ar: 'المواعيد' };
    const days = { to: '/days', icon: 'users', en: 'Testing days', ar: 'أيام القياس' };
    const results = [
      { to: '/import', icon: 'upload', en: 'Import results', ar: 'استيراد النتائج', sEn: 'Import', sAr: 'استيراد' },
      { to: '/results', icon: 'pass', en: 'Publish', ar: 'النشر' },
    ];
    // Reception and location managers run logistics only; they never open results.
    if (role === 'reception') return [checkin, schedule, days, acc];
    if (role === 'lab_admin') return [checkin, schedule, { to: '/team', icon: 'team', en: 'Team', ar: 'الفريق' }, ...results, days, acc];
    return [checkin, ...results, schedule, days, acc];
  }
  if (role === 'reception')
    return [
      { to: '/', icon: 'cal', en: 'Schedule', ar: 'المواعيد' },
      { to: '/staff', icon: 'users', en: 'Clinicians', ar: 'الأخصائيين' },
      acc,
    ];
  if (role === 'clinician')
    return [
      { to: '/', icon: 'pulse', en: 'Patients', ar: 'المرضى' },
      { to: '/invite', icon: 'plus', en: 'Invite athlete', ar: 'دعوة رياضي' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  if (kind === 'study')
    return [
      { to: '/', icon: 'flask', en: 'Study', ar: 'الدراسة' },
      { to: '/participants', icon: 'users', en: 'Participants', ar: 'المشاركين' },
      { to: '/data', icon: 'chart', en: 'Data', ar: 'البيانات' },
      { to: '/export', icon: 'upload', en: 'Export', ar: 'التصدير' },
      acc,
    ];
  if (kind === 'university')
    return [
      { to: '/', icon: 'school', en: 'Portfolio', ar: 'المشروعات' },
      { to: '/approvals', icon: 'check', en: 'Approvals', ar: 'الموافقات' },
      { to: '/equipment', icon: 'cal', en: 'Equipment', ar: 'الأجهزة' },
      { to: '/staff', icon: 'users', en: 'Staff', ar: 'الفريق' },
      acc,
    ];
  if (role === 'coach')
    return [
      { to: '/', icon: 'users', en: 'Roster', ar: 'اللاعبين' },
      { to: '/requests', icon: 'share', en: 'Requests', ar: 'الطلبات' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  // club, academy, school administration
  return [
    { to: '/', icon: 'chart', en: 'Overview', ar: 'نظرة عامة' },
    { to: '/teams', icon: 'team', en: kind === 'school' ? 'Classes' : 'Squads', ar: kind === 'school' ? 'الفصول' : 'الفرق' },
    { to: '/invites', icon: 'inbox', en: 'Invitations', ar: 'الدعوات', sEn: 'Invites' },
    { to: '/days', icon: 'cal', en: 'Testing days', ar: 'أيام القياس' },
    { to: '/staff', icon: 'users', en: 'Staff', ar: 'الفريق' },
    acc,
  ];
}

function Screen({ kind, role, r }: { kind: WorkspaceKind; role: Role; r: string[] }) {
  const [a, b] = r;
  // shared routes
  if (a === 'account') return <Common.Account />;
  if (a === 'notifications') return <Common.Notifications />;
  if (a === 'onboard') return <Onboard />;
  if (a === 'delete-account') return <DeleteAccount done={false} />;
  if (role === 'athlete' || role === 'guardian') {
    switch (a) {
      case undefined: return <Person.Home />;
      case 'passport': return <Person.Passport />;
      case 'record': return <Person.RecordView id={b} />;
      case 'report': return <Common.Report id={b} />;
      case 'access': return <Person.Access />;
      case 'share': return <Person.Share />;
      case 'history': return <Person.History />;
      case 'inbox': return <Person.Inbox />;
      case 'book': return <Person.Book />;
      case 'goals': return <Person.Goals />;
      case 'children': return <Person.Children />;
      case 'consents': return <Person.Consents />;
    }
  }
  if (kind === 'lab') {
    if (role === 'reception' && !(a === undefined || a === 'schedule' || a === 'days')) return <Common.NotFound />;
    if (a === 'team' && role !== 'lab_admin') return <Common.NotFound />;
    switch (a) {
      case undefined: return <Lab.CheckIn />;
      case 'import': return <Lab.Import />;
      case 'results': return <Lab.Results />;
      case 'schedule': return <Sched.Schedule />;
      case 'team': return <Sched.Team />;
      case 'days': return <Lab.Days />;
      case 'athlete': return <Pro.AthleteView id={b} />;
    }
  }
  if (role === 'reception') {
    if (!a) return <Pro.RehabSchedule />;
    if (a === 'staff') return <Org.Staff />;
  }
  if (role === 'clinician') {
    switch (a) {
      case undefined: return <Pro.Patients />;
      case 'invite': return <Pro.InviteAthlete />;
      case 'inbox': return <Pro.ProInbox />;
      case 'athlete': return <Pro.AthleteView id={b} />;
      case 'episode': return <Pro.EpisodeView id={b} />;
    }
  }
  if (kind === 'study') {
    switch (a) {
      case undefined: return <Research.StudyHome />;
      case 'participants': return <Research.Participants />;
      case 'data': return <Research.Data />;
      case 'export': return <Research.Export />;
    }
  }
  if (kind === 'university') {
    switch (a) {
      case undefined: return <Research.Portfolio />;
      case 'approvals': return <Research.Approvals />;
      case 'equipment': return <Research.Equipment />;
      case 'staff': return <Org.Staff />;
    }
  }
  if (role === 'coach') {
    switch (a) {
      case undefined: return <Pro.Roster />;
      case 'requests': return <Pro.Requests />;
      case 'inbox': return <Pro.ProInbox />;
      case 'athlete': return <Pro.AthleteView id={b} />;
    }
  }
  if (role === 'admin' || role === 'staff') {
    switch (a) {
      case undefined: return <Org.Overview />;
      case 'teams': return <Org.Teams />;
      case 'invites': return <Org.Invites />;
      case 'days': return <Org.Days />;
      case 'staff': return <Org.Staff />;
      case 'athlete': return <Pro.AthleteView id={b} />;
      case 'family-report': return <Org.FamilyReport id={b} />;
    }
  }
  return <Common.NotFound />;
}

export function App() {
  const s = useStore();
  const r = useRoute();
  const m = activeMembership(s.db, s.session);
  const me = s.db.accounts.find((a) => a.id === s.session?.accountId);
  const unread = me ? s.db.notifications.filter((n) => n.accountId === me.id && !n.read).length : 0;
  useEffect(() => badge(unread), [unread]);
  useEffect(() => { if (s.mode === 'live' && me) void refreshPhone(s.lang); }, [s.mode, me?.id, s.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  // PDF service: render one report and nothing else (see platform/services/report-pdf).
  const print = window.__A360_PRINT__;
  if (print) return s.busy || !s.session ? <div className="print-wait" /> : <main className="main print-only"><Common.Report id={print.athleteId} /></main>;
  if (s.offline && !s.session) return (
    <div className="auth"><div className="auth-box col" style={{ maxWidth: 460 }} data-offline>
      <Logo h={22} /><h1>{s.tr('No connection', 'مفيش اتصال')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Athlete 360° opens again as soon as you are online.', 'Athlete 360° هيفتح تاني أول ما النت يرجع.')}</p>
      <button className="btn pri" onClick={() => location.reload()}>{s.tr('Try again', 'جرب تاني')}</button>
    </div></div>
  );
  if (s.mode === 'live' && s.busy && !s.session) return <div className="auth"><div className="auth-box"><p className="mu">{s.tr('Loading…', 'جاري التحميل…')}</p></div></div>;
  if (!s.session || !m || !me) return <>{r[0] === 'delete-account' ? <DeleteAccount done={r[1] === 'done'} /> : <SignIn />}{s.toast && <div className="toast" role="status">{s.toast}</div>}</>;
  const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!;
  const nav = navFor(ws.kind, m.role);
  const here = '/' + (r[0] ?? '');
  const kids = m.role === 'guardian' ? controlledAthletes(s.db, me.id) : [];
  const child = kids.find((k) => k.id === s.session!.activeAthleteId);
  const wsName = s.lang === 'ar' && ws.nameAr ? ws.nameAr : ws.name;

  return (
    <div className="app">
      <aside className="side">
        <a className="logo" href="#/"><Logo h={18} /></a>
        <a href="#/account" className="card flat" style={{ padding: 10, textDecoration: 'none', marginBottom: 8 }}>
          <div className="xs mu">{s.tr(...ROLE_LABEL[m.role])}</div>
          <div style={{ fontWeight: 700 }}>{ws.kind === 'personal' ? me.name : wsName}</div>
          <div className="xs mu" style={{ marginTop: 4 }}><Icon n="swap" s={12} /> {s.tr('Switch role', 'تغيير الدور')}</div>
        </a>
        <nav className="nav">
          {nav.map((n) => (
            <a key={n.to} href={'#' + n.to} className={here === n.to ? 'on' : ''}><Icon n={n.icon} />{s.tr(n.en, n.ar)}</a>
          ))}
        </nav>
        <div style={{ flex: 1 }} />
        <button className="btn ghost sm" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}><Icon n="globe" s={14} />{s.lang === 'en' ? 'العربية' : 'English'}</button>
      </aside>
      <main className="main">
        <div className="top noprint">
          <a className="mobile-only" href="#/" style={{ lineHeight: 0 }}><Logo h={15} /></a>
          <div className="grow" />
          {m.role === 'guardian' && kids.length > 0 && (
            <select className="in" style={{ width: 'auto', minWidth: 0, minHeight: 36, padding: '6px 10px' }} value={child?.id ?? ''} onChange={(e) => s.setActiveAthlete(e.target.value)} aria-label={s.tr('Active child', 'الطفل الحالي')}>
              {kids.map((k) => <option key={k.id} value={k.id}>{aName(k, s.lang)}</option>)}
            </select>
          )}
          <a className="btn ghost sm" href="#/notifications" aria-label={s.tr('Notifications', 'الإشعارات')} style={{ position: 'relative' }}>
            <Icon n="bell" s={16} />{unread > 0 && <span className="pill ac" style={{ padding: '0 6px' }}>{unread}</span>}
          </a>
          <button className="btn ghost sm mobile-only" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}>{s.lang === 'en' ? 'ع' : 'EN'}</button>
        </div>
        {s.offline && <div className="banner ac noprint" role="status" style={{ marginBottom: 14 }}>{s.tr('No connection. This is what was loaded before. Changes are not saved.', 'مفيش اتصال. ده اللي كان متحمل قبل كده، والتغييرات مش بتتحفظ.')}</div>}
        <ErrorBoundary key={r.join('/')} tr={s.tr}><Screen kind={ws.kind} role={m.role} r={r} /></ErrorBoundary>
      </main>
      <nav className="tabs">
        {(nav.length > 6 ? [...nav.slice(0, 5), nav[nav.length - 1]] : nav).map((n) => (
          <a key={n.to} href={'#' + n.to} className={here === n.to ? 'on' : ''}><Icon n={n.icon} /><span>{s.tr(n.sEn ?? n.en, n.sAr ?? n.ar)}</span></a>
        ))}
      </nav>
      {s.toast && <div className="toast" role="status">{s.toast}</div>}
    </div>
  );
}
