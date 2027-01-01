import { useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { ORG_KINDS, STAFF_ROLES } from '../data/invites';
import { controls, isMinor, KIND_LABEL, ROLE_LABEL } from '../data/access';
import { forSearch, plainDigits } from '../data/text';
import type { Athlete, AuditEvent, Membership, Workspace } from '../data/types';
import { GrantCard, InviteCard } from './Person';
import { AddOrganisation, BrandCard } from './Brand';
import { GroupLink, PersonLink, PersonLinks, Waiting } from './Invite';
import { EndStaff } from './Org';
import { StudyInfo } from './Study';
import { Av, Empty, Icon, Pill, aName, ageGroup, fmtDate, fmtTime, fmtVal, mLabel, sport } from '../ui/ui';

// The lab team's directory: everyone and everything on the platform (access.ts, labTeam).
// Head office, testers and reception see it; the database gives these lists to nobody else.

const AFFILIATION: Record<string, [string, string]> = { accepted: ['member', 'عضو'], pending: ['invited', 'مدعو'], declined: ['declined', 'رفض'], ended: ['ended', 'انتهت'] };
const TABS = [['athletes', 'Athletes', 'الرياضيين'], ['accounts', 'Accounts', 'الحسابات'], ['organisations', 'Organisations', 'المؤسسات'], ['studies', 'Studies', 'الدراسات'], ['activity', 'Activity', 'النشاط']] as const;

const digits = (x: string) => plainDigits(x).replace(/\D/g, '');

/** A long list, a part at a time. */
function Long<T>({ all, row, empty }: { all: T[]; row(x: T): ReactNode; empty: string }) {
  const s = useStore();
  const [n, setN] = useState(50);
  return <>{all.slice(0, n).map(row)}{!all.length && <Empty>{empty}</Empty>}{all.length > n && <button className="btn sm" style={{ margin: '10px 0' }} onClick={() => setN(n + 50)}>{s.tr(`Show more (${all.length - n})`, `اعرض أكتر (${all.length - n})`)}</button>}</>;
}

export function People({ tab, open }: { tab?: string; open?: string }) {
  const s = useStore();
  const wsName = useWs();
  const names = [...new Set(s.db.joinRequests.filter((j) => j.status === 'pending').map((j) => j.workspaceId))];
  const at = TABS.find(([k]) => k === tab)?.[0] ?? 'athletes';
  const waiting = s.db.invitations.filter((i) => i.purpose === 'access_request' && i.status === 'pending' && i.athleteId);
  const asking = [...new Map(waiting.map((i) => [i.grantId, i])).values()];
  return (
    <div className="col">
      <h1>{s.tr('Athletes and people', 'الرياضيين والناس')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('The lab team sees everything here. You never ask for access; you give it.', 'فريق المعمل بيشوف كل حاجة هنا. إنتو مش بتطلبوا صلاحية، إنتو اللي بتدوها.')}</p>
      {asking.length > 0 && <div className="card" style={{ padding: '4px 14px' }} data-asking>
        <h3 style={{ marginTop: 10 }}>{s.tr('Asking for access', 'طالبين صلاحية')} <span className="num mu">{asking.length}</span></h3>
        {asking.map((i) => <a key={i.id} className="li click" href={`#/athlete/${i.athleteId}`}><Icon n="shield" /><div className="grow"><div>{s.db.accounts.find((x) => x.id === i.fromAccountId)?.name}</div><div className="xs mu">{s.tr('for', 'على جواز')} {aName(s.db.athletes.find((x) => x.id === i.athleteId), s.lang)} · {fmtDate(i.createdAt, s.lang)}</div></div><Icon n="arrow" s={16} /></a>)}
      </div>}
      {names.length > 0 && <div className="card" style={{ padding: '4px 14px' }} data-names-waiting>
        <h3 style={{ marginTop: 10 }}>{s.tr('Asking to join', 'طالبين ينضموا')}</h3>
        {names.map((id) => <a key={id} className="li click" href={`#/people/organisations/${id}`}><Icon n="users" /><div className="grow">{wsName(id)}<div className="xs mu">{s.tr('Their office or you can approve', 'إدارتهم أو إنتو تقدروا توافقوا')}</div></div><span className="num">{s.db.joinRequests.filter((j) => j.status === 'pending' && j.workspaceId === id).length}</span><Icon n="arrow" s={16} /></a>)}
      </div>}
      <div className="row wrap" role="tablist">{TABS.map(([k, en, ar]) => <a key={k} role="tab" aria-selected={k === at} className={`btn sm ${k === at ? 'pri' : ''}`} href={`#/people/${k}`}>{s.tr(en, ar)}</a>)}</div>
      {at === 'athletes' && <Athletes />}
      {at === 'accounts' && <Accounts />}
      {at === 'organisations' && <Organisations key={open} at={open} />}
      {at === 'studies' && <Studies />}
      {at === 'activity' && <div className="card" style={{ padding: '4px 14px' }}><Activity events={s.db.audit} /></div>}
    </div>
  );
}

function Search({ q, set, hint }: { q: string; set(x: string): void; hint: string }) {
  return <input className="in" type="search" placeholder={hint} aria-label={hint} value={q} onChange={(e) => set(e.target.value)} />;
}
function useWs() {
  const s = useStore();
  const by = new Map(s.db.workspaces.map((w) => [w.id, w]));
  return (id: string) => { const w = by.get(id); return !w ? '' : (s.lang === 'ar' && w.nameAr) || w.name; };
}

function Athletes() {
  const s = useStore();
  const wsName = useWs();
  const [q, setQ] = useState('');
  const account = new Map(s.db.accounts.map((a) => [a.id, a]));
  const family = new Map<string, string[]>(), orgs = new Map<string, string[]>();
  const put = (m: Map<string, string[]>, k: string, v: string) => { m.set(k, [...(m.get(k) ?? []), v]); };
  s.db.authorities.filter((x) => !x.revokedAt).forEach((x) => put(family, x.athleteId, x.controllerAccountId));
  s.db.affiliations.filter((x) => x.status === 'accepted').forEach((x) => put(orgs, x.athleteId, wsName(x.workspaceId)));
  const text = (a: Athlete) => forSearch([a.firstName, a.lastName, a.firstNameAr, a.lastNameAr, a.code, ...(family.get(a.id) ?? []).map((id) => account.get(id)?.name)].join(' '));
  const phone = (a: Athlete) => (family.get(a.id) ?? []).some((id) => digits(account.get(id)?.phone ?? '').includes(digits(q).replace(/^0/, '')));
  const hits = s.db.athletes.filter((a) => !q || text(a).includes(forSearch(q)) || (digits(q).length > 3 && phone(a))).sort((a, b) => a.firstName.localeCompare(b.firstName));
  return <>
    <Search q={q} set={setQ} hint={s.tr('Name, Athlete ID or phone', 'الاسم أو رقم الرياضي أو الموبايل')} />
    <div className="card" style={{ padding: '4px 14px' }}>
      <Long all={hits} empty={s.tr('No athlete matches.', 'مفيش رياضي مطابق.')} row={(a) => (
        <a key={a.id} className="li click" href={`#/athlete/${a.id}`}>
          <Av name={`${a.firstName} ${a.lastName}`} />
          <div className="grow"><div>{aName(a, s.lang)}</div><div className="xs mu">{[a.code, ageGroup(a.dob), ...a.sports.map((x) => sport(x, s.lang)), ...(orgs.get(a.id) ?? [])].join(' · ')}</div></div>
          <Icon n="arrow" s={16} />
        </a>)} />
    </div>
  </>;
}

function Accounts() {
  const s = useStore();
  const wsName = useWs();
  const [q, setQ] = useState('');
  const roles = new Map<string, Membership[]>();
  s.db.memberships.forEach((m) => roles.set(m.accountId, [...(roles.get(m.accountId) ?? []), m]));
  const athlete = new Map(s.db.athletes.map((a) => [a.id, a]));
  const holds = new Map<string, Athlete[]>();
  s.db.authorities.filter((x) => !x.revokedAt).forEach((x) => { const a = athlete.get(x.athleteId); if (a) holds.set(x.controllerAccountId, [...(holds.get(x.controllerAccountId) ?? []), a]); });
  const hits = s.db.accounts.filter((a) => a.id !== 'acc_deleted' && (!q || forSearch(a.name).includes(forSearch(q)) || (digits(q).length > 3 && digits(a.phone ?? '').includes(digits(q).replace(/^0/, '')))
    || (roles.get(a.id) ?? []).some((m) => forSearch(wsName(m.workspaceId)).includes(forSearch(q))))).sort((a, b) => a.name.localeCompare(b.name));
  const personal = new Set(s.db.workspaces.filter((w) => w.kind === 'personal').map((w) => w.id));
  return <>
    <Search q={q} set={setQ} hint={s.tr('Name, phone or organisation', 'الاسم أو الموبايل أو المؤسسة')} />
    <div className="card" style={{ padding: '4px 14px' }}>
      <Long all={hits} empty={s.tr('Nobody matches.', 'مفيش حد مطابق.')} row={(a) => (
        <div key={a.id} className="li top" data-account={a.id}>
          <Av name={a.name} />
          <div className="grow">
            <div>{a.name}</div>
            {(a.phone || a.email) && <div className="xs mu" dir="ltr" style={{ textAlign: 'start' }}>{[a.phone, a.email].filter(Boolean).join(' · ')}</div>}
            {(roles.get(a.id) ?? []).map((m) => <div key={m.id} className="xs mu">{s.tr(...ROLE_LABEL[m.role])}{personal.has(m.workspaceId) ? '' : ` · ${wsName(m.workspaceId)}`}{m.status === 'ended' ? ` · ${s.tr('ended', 'انتهت')} ${fmtDate(m.end, s.lang)}` : ''}</div>)}
            {(holds.get(a.id) ?? []).length > 0 && <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{holds.get(a.id)!.map((x) => <a key={x.id} className="btn sm" href={`#/athlete/${x.id}`}>{aName(x, s.lang)}</a>)}</div>}
          </div>
        </div>)} />
    </div>
  </>;
}

function Organisations({ at }: { at?: string }) {
  const s = useStore();
  const wsName = useWs();
  const [open, setOpen] = useState(at ?? '');
  const [end, setEnd] = useState<string | null>(null);
  const list = s.db.workspaces.filter((w) => w.kind !== 'personal' && w.kind !== 'study' && w.id !== 'ws_deleted');
  const name = (id?: string) => s.db.accounts.find((x) => x.id === id)?.name ?? '';
  const invites = (id: string) => s.db.invitations.filter((i) => i.fromWorkspaceId === id && (i.purpose === 'affiliation' || (i.purpose === 'staff' && i.role)) && !i.athleteId && i.status === 'pending');
  const inside = (w: Workspace) => {
    const staff = s.db.memberships.filter((m) => m.workspaceId === w.id && m.status === 'active');
    const teams = s.db.teams.filter((t) => t.workspaceId === w.id);
    const people = s.db.affiliations.filter((x) => x.workspaceId === w.id);
    const days = s.db.testingDays.filter((d) => d.workspaceId === w.id);
    return (
      <div className="col" style={{ gap: 10, paddingBottom: 12 }}>
        {ORG_KINDS.includes(w.kind) && <Waiting workspaceId={w.id} />}
        {STAFF_ROLES[w.kind] && <BrandCard w={w} />}
        {ORG_KINDS.includes(w.kind) && <GroupLink workspaceId={w.id} />}
        {STAFF_ROLES[w.kind] && <PersonLink hire={w} title={s.tr('Add somebody to their team', 'ضيف حد لفريقهم')} />}
        {invites(w.id).length > 0 && <PersonLinks list={invites(w.id)} />}
        <div><div className="xs mu">{s.tr('Staff', 'الفريق')}</div>{staff.map((m) => <div key={m.id} className="row sb sm" data-staff={m.id} style={{ minHeight: 40 }}><span>{name(m.accountId)} · {s.tr(...ROLE_LABEL[m.role])}</span>{STAFF_ROLES[w.kind]?.includes(m.role) && <button className="btn sm" onClick={() => setEnd(m.id)}>{s.tr('End access', 'أنهي الصلاحية')}</button>}</div>)}{!staff.length && <div className="sm mu">—</div>}</div>
        {teams.length > 0 && <div><div className="xs mu">{s.tr('Teams', 'الفرق')}</div>{teams.map((t) => <div key={t.id} className="sm">{t.name}{t.coachAccountId ? ` · ${name(t.coachAccountId)}` : ''}</div>)}</div>}
        {people.length > 0 && <div><div className="xs mu">{s.tr('Athletes', 'الرياضيين')}</div><Long all={people} empty="" row={(x) => <div key={x.id} className="li"><a className="grow" href={`#/athlete/${x.athleteId}`}>{aName(s.db.athletes.find((a) => a.id === x.athleteId), s.lang)}</a><Pill k={x.status === 'accepted' ? 'ok' : undefined}>{s.tr(...(AFFILIATION[x.status] ?? [x.status, x.status]))}</Pill></div>} /></div>}
        {days.length > 0 && <div><div className="xs mu">{s.tr('Testing days', 'أيام القياس')}</div>{days.map((d) => <div key={d.id} className="sm">{d.title} · {fmtDate(d.date, s.lang)} · {d.participants.length}</div>)}</div>}
      </div>
    );
  };
  return <>
    <AddOrganisation onAdded={setOpen} />
    <div className="card" style={{ padding: '4px 14px' }}>
      {list.map((w) => <div key={w.id} data-org={w.id}>
        <button className="li click" style={{ width: '100%', background: 'transparent', border: 0, textAlign: 'start' }} aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? '' : w.id)}><Icon n="team" /><div className="grow"><div>{wsName(w.id)}</div><div className="xs mu">{s.tr(...KIND_LABEL[w.kind])}</div></div><span className="num mu">{open === w.id ? '−' : '+'}</span></button>
        {open === w.id && inside(w)}
      </div>)}
    </div>
    <EndStaff id={end} onClose={() => setEnd(null)} />
  </>;
}

function Studies() {
  const s = useStore();
  const wsName = useWs();
  return <>
    {s.db.studies.map((st) => {
      const en = s.db.enrollments.filter((e) => e.studyId === st.id);
      const who = (id: string) => s.db.athletes.find((a) => a.id === s.db.identityLinks.find((l) => l.enrollmentId === id)?.athleteId);
      return (
        <div key={st.id} className="card col" data-study={st.id}>
          <div><h3 style={{ margin: 0 }}>{st.title}</h3><div className="xs mu">{wsName(st.universityId)} · {st.status} · {fmtDate(st.approvalFrom, s.lang)} → {fmtDate(st.approvalTo, s.lang)}</div></div>
          <div className="banner sm">{s.tr('Researchers see codes only. The lab team also sees the names, so do not pass them on to researchers.', 'الباحثين بيشوفوا أكواد بس. فريق المعمل بيشوف الأسماء كمان، فمتدوهاش للباحثين.')}</div>
          {en.map((e) => { const a = who(e.id); const seen = s.db.observations.filter((o) => o.enrollmentId === e.id); return (
            <div key={e.id} className="li top"><span className="num" style={{ width: 56 }}>{e.participantCode}</span><div className="grow">
              <div>{a ? <a href={`#/athlete/${a.id}`}>{aName(a, s.lang)}</a> : s.tr('Not on the platform', 'مش على المنصة')}</div>
              <div className="xs mu">{seen.length ? seen.map((o) => `${s.tr('visit', 'زيارة')} ${o.visit}: ${mLabel(o.metric, s.lang)} ${o.value === undefined ? '—' : fmtVal(o.metric, o.value)}`).join(' · ') : s.tr('No measurements yet', 'مفيش قياسات لسه')}</div>
            </div><Pill k={e.status === 'enrolled' ? 'ok' : undefined}>{e.status}</Pill></div>); })}
          <StudyInfo st={st} edit={false} />
        </div>
      );
    })}
    {!s.db.studies.length && <Empty>{s.tr('No studies.', 'مفيش دراسات.')}</Empty>}
  </>;
}

const VERB: Record<string, [string, string]> = { view: ['viewed', 'شاف'], export: ['exported', 'صدّر'], download: ['downloaded', 'حمّل'], approve: ['approved', 'وافق على'], decline: ['declined', 'رفض'], create: ['created', 'أنشأ'], update: ['updated', 'عدّل'], publish: ['published', 'نشر'], revoke: ['ended', 'أنهى'], invite: ['sent a request for', 'بعت طلب لـ'], accept: ['accepted', 'قبل'], check_in: ['checked in', 'سجّل حضور'], deny: ['was refused', 'اترفض له'], send: ['sent', 'بعت'], import: ['imported', 'استورد'], sign_in: ['signed in', 'دخل'] };

/** Who did what, newest first. Also the athlete's own access history. */
export function Activity({ events }: { events: AuditEvent[] }) {
  const s = useStore();
  const athlete = new Map(s.db.athletes.map((a) => [a.id, a])), account = new Map(s.db.accounts.map((a) => [a.id, a])), record = new Map(s.db.records.map((r) => [r.id, r]));
  const one = new Set(events.map((e) => e.athleteId)).size < 2; // all about the same passport: no need to say whose
  return <Long all={events} empty={s.tr('No activity yet.', 'مفيش نشاط لسه.')} row={(e) => {
    const rec = e.targetType === 'record' ? record.get(e.targetId) : undefined;
    return (
      <div key={e.id} className="li">
        <Icon n={e.outcome === 'denied' ? 'lock' : 'log'} />
        <div className="grow"><div><b>{account.get(e.actorAccountId)?.name ?? '—'}</b> {s.tr(...(VERB[e.action] ?? [e.action, e.action]))} {rec ? `${rec.label} · ${rec.title}` : e.targetType}{e.reason ? ` · ${e.reason}` : ''}</div><div className="xs mu">{!one && e.athleteId && athlete.has(e.athleteId) ? `${aName(athlete.get(e.athleteId), s.lang)} · ` : ''}{fmtDate(e.at, s.lang)} · {fmtTime(e.at, s.lang)}</div></div>
        {e.outcome === 'denied' && <Pill k="ac">{s.tr('refused', 'مرفوض')}</Pill>}
      </div>
    );
  }} />;
}

/** On an athlete's page, for the lab team: who the family is, who has access and who asks for it. */
export function LabSide({ a }: { a: Athlete }) {
  const s = useStore();
  const wsName = useWs();
  const [ending, setEnding] = useState<string | null>(null);
  const [past, setPast] = useState(false);
  const family = s.db.authorities.filter((x) => x.athleteId === a.id && !x.revokedAt);
  const orgs = s.db.affiliations.filter((x) => x.athleteId === a.id);
  const grants = s.db.grants.filter((g) => g.athleteId === a.id);
  const asks = [...new Map(s.db.invitations.filter((i) => i.athleteId === a.id && i.purpose === 'access_request' && i.status === 'pending' && grants.some((g) => g.id === i.grantId && g.status === 'pending')).map((i) => [i.grantId, i])).values()];
  const now = grants.filter((g) => g.status === 'active' || (g.status === 'pending' && g.approvedBy)), before = grants.filter((g) => !now.includes(g) && g.status !== 'pending');
  const consents = s.db.consents.filter((c) => c.subjectAthleteId === a.id);
  const links = s.db.identityLinks.filter((l) => l.athleteId === a.id).map((l) => s.db.enrollments.find((e) => e.id === l.enrollmentId)).filter((e) => !!e);
  const bookings = s.db.bookings.filter((b) => b.athleteId === a.id && b.status !== 'cancelled').map((b) => ({ b, x: s.db.slots.find((q) => q.id === b.slotId) })).filter((q) => q.x);
  const CONSENT: Record<string, [string, string]> = { testing: ['testing', 'الاختبار'], data_processing: ['storing results', 'حفظ النتايج'], research_contact: ['study invitations', 'دعوات الدراسات'], photos: ['photos', 'الصور'], marketing: ['news', 'الأخبار'] };
  const recordsRead = s.db.records.filter((r) => r.athleteId === a.id).length;
  return <>
    <div className="card" data-family>
      <h3>{isMinor(a) ? s.tr('Parent or guardian', 'ولي الأمر') : s.tr('Account holder', 'صاحب الحساب')}</h3>
      {family.map((x) => { const p = s.db.accounts.find((q) => q.id === x.controllerAccountId); return <div key={x.id} className="li"><Av name={p?.name ?? ''} /><div className="grow"><div>{p?.name}</div><div className="xs mu">{x.relationship === 'self' ? s.tr('the athlete', 'الرياضي نفسه') : s.tr('guardian', 'ولي أمر')}{controls(s.db, x.controllerAccountId, a.id) ? '' : ` · ${s.tr('not confirmed, or no longer valid', 'مش مؤكد أو مدته انتهت')}`}</div>{p?.phone && <div className="xs mu" dir="ltr" style={{ textAlign: 'start' }}>{p.phone}</div>}</div></div>; })}
      {!family.length && <p className="sm mu" style={{ margin: 0 }}>{s.tr('No account is linked yet.', 'مفيش حساب مربوط لسه.')}</p>}
      <dl className="kv" style={{ marginTop: 10 }}>
        <dt>{s.tr('Organisations', 'المؤسسات')}</dt><dd>{orgs.map((x) => `${wsName(x.workspaceId)} (${s.tr(...(AFFILIATION[x.status] ?? [x.status, x.status]))})`).join(', ') || '—'}</dd>
        <dt>{s.tr('Sessions', 'الجلسات')}</dt><dd>{bookings.map(({ x }) => `${fmtDate(x!.start, s.lang)} ${fmtTime(x!.start, s.lang)}`).join(', ') || '—'}</dd>
        <dt>{s.tr('Agreed to', 'موافق على')}</dt><dd>{consents.filter((c) => c.grantedAt && !c.withdrawnAt).map((c) => s.tr(...(CONSENT[c.purpose] ?? [c.purpose, c.purpose]))).join(', ') || '—'}</dd>
        {links.length > 0 && <><dt>{s.tr('Studies', 'الدراسات')}</dt><dd>{links.map((e) => `${s.db.studies.find((q) => q.id === e!.studyId)?.title} (${e!.participantCode})`).join(', ')}</dd></>}
      </dl>
    </div>
    <div className="sec" data-access>
      <div className="row sb wrap"><h2>{s.tr('Who has access', 'مين عنده صلاحية')} <span className="num mu">{now.length}</span></h2><a className="btn pri sm" href={`#/share/${a.id}`}><Icon n="plus" s={14} />{s.tr('Give access', 'ادي صلاحية')}</a></div>
      <div className="col">
        {asks.map((i) => <InviteCard key={`${i.id}-${recordsRead}`} id={i.id} />)}
        {now.map((g) => <GrantCard key={g.id} g={g} onRevoke={() => setEnding(g.id)} />)}
        {ending && <div className="banner ac wrap" role="alert"><div className="grow">{s.tr('End access for', 'تنهي صلاحية')} <b>{s.db.accounts.find((x) => x.id === grants.find((g) => g.id === ending)?.recipientAccountId)?.name}</b>? {s.tr('They and the family are told.', 'هو والأسرة هيتبلغوا.')}</div><div className="row"><button className="btn sm" onClick={() => setEnding(null)}>{s.tr('Keep', 'سيبها')}</button><button className="btn sm pri" onClick={() => { s.revokeGrant(ending); setEnding(null); s.say(s.tr('Access ended.', 'الصلاحية انتهت.')); }}>{s.tr('Yes, end it', 'أيوه، أنهيها')}</button></div></div>}
        {!now.length && !asks.length && <Empty>{s.tr('Only the family and the lab team see this passport.', 'الأسرة وفريق المعمل بس اللي بيشوفوا الجواز ده.')}</Empty>}
        {before.length > 0 && <button className="btn ghost sm" onClick={() => setPast(!past)}>{past ? s.tr('Hide ended access', 'اخفي المنتهي') : s.tr(`Ended or declined (${before.length})`, `منتهي أو مرفوض (${before.length})`)}</button>}
        {past && before.map((g) => <GrantCard key={g.id} g={g} />)}
      </div>
    </div>
  </>;
}
