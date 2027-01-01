import { useEffect } from 'react';
import { useStore } from './data/store';
import { activeMembership, controlledAthletes, ROLE_LABEL } from './data/access';
import { badge, refreshPhone } from './data/push';
import type { Role, WorkspaceKind } from './data/types';
import { Icon, Logo, useRoute, aName } from './ui/ui';
import { navFor, tabsFor } from './nav';
import { People } from './screens/People';
import { SignIn, Onboard } from './screens/SignIn';
import { Welcome } from './screens/Welcome';
import * as Person from './screens/Person';
import * as Pro from './screens/Pro';
import * as Org from './screens/Org';
import * as Research from './screens/Research';
import * as Lab from './screens/Lab';
import { Import } from './screens/Import';
import * as Sched from './screens/Schedule';
import * as Common from './screens/Common';
import { DeleteAccount } from './screens/DeleteAccount';
import { ErrorBoundary } from './ui/ErrorBoundary';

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
      case 'report': return <Common.Report id={b} test={r[2]} />;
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
    if (role === 'reception' && (a === 'import' || a === 'results')) return <Common.NotFound />;
    if (a === 'team' && role !== 'lab_admin') return <Common.NotFound />;
    switch (a) {
      case undefined: return <Lab.CheckIn />;
      case 'import': return <Import />;
      case 'results': return <Lab.Results />;
      case 'schedule': return <Sched.Schedule />;
      case 'team': return <Sched.Team />;
      case 'days': return <Lab.Days />;
      case 'people': return <People tab={b} open={r[2]} />;
      case 'share': return <Person.Share athleteId={b} />;
      case 'episode': return <Pro.EpisodeView id={b} />;
      case 'report': return <Common.Report id={b} test={r[2]} />;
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
  if (r[0] === 'join') return <><Welcome key={r[1]} code={r[1]} />{s.toast && <div className="toast" role="status">{s.toast}</div>}</>;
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
  const kids = m.role === 'guardian' || m.role === 'athlete' ? controlledAthletes(s.db, me.id) : [];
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
          {kids.length > (m.role === 'guardian' ? 0 : 1) && (
            <select className="in" style={{ width: 'auto', minWidth: 0, minHeight: 36, padding: '6px 10px' }} value={child?.id ?? ''} onChange={(e) => s.setActiveAthlete(e.target.value)} aria-label={s.tr('Whose passport', 'جواز مين')}>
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
        {tabsFor(nav).bar.map((n) => (
          <a key={n.to} href={'#' + n.to} className={here === n.to ? 'on' : ''}><Icon n={n.icon} /><span>{s.tr(n.sEn ?? n.en, n.sAr ?? n.ar)}</span></a>
        ))}
      </nav>
      {s.toast && <div className="toast" role="status">{s.toast}</div>}
    </div>
  );
}
