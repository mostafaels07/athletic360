import { useState } from 'react';
import { useStore } from '../data/store';
import { activeMembership, grantIsLive, visibleRecords, ROLE_LABEL } from '../data/access';
import { invitationState } from '../data/invites';
import type { Role } from '../data/types';
import { compareRows } from '../data/compare';
import { metric } from '../data/metrics';
import { nameOk, normalisePhone } from '../data/text';
import { GroupLink, PersonLink, PersonLinks, Waiting } from './Invite';
import { Av, Back, Delta, Empty, Icon, Modal, NameHint, Pill, Stat, aName, ageGroup, fmtDate, fmtVal, mLabel, sport, sideOf } from '../ui/ui';

function useOrg() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!;
  return { s, m, ws, school: ws.kind === 'school', academy: ws.kind === 'academy' };
}

/* ---------------- Overview ---------------- */
export function Overview() {
  const { s, ws, school, academy } = useOrg();
  const affs = s.db.affiliations.filter((a) => a.workspaceId === ws.id);
  const acc = affs.filter((a) => a.status === 'accepted');
  const teams = s.db.teams.filter((t) => t.workspaceId === ws.id);
  const days = s.db.testingDays.filter((d) => d.workspaceId === ws.id);
  const testedIds = new Set(days.flatMap((d) => d.participants));
  const coverage = acc.length ? Math.round((acc.filter((a) => testedIds.has(a.athleteId)).length / acc.length) * 100) : 0;
  const waiting = s.db.joinRequests.filter((j) => j.workspaceId === ws.id && j.status === 'pending').length;
  const invites = s.db.invitations.filter((i) => i.fromWorkspaceId === ws.id && invitationState(i) === 'pending');
  return (
    <div className="col">
      <div><div className="xs mu">{s.tr(school ? 'School' : academy ? 'Academy' : 'Club', school ? 'مدرسة' : academy ? 'أكاديمية' : 'نادي')}</div><h1>{s.lang === 'ar' && ws.nameAr ? ws.nameAr : ws.name}</h1></div>
      {waiting > 0 && <a className="card hi row" href="#/invites" style={{ textDecoration: 'none' }} data-waiting-names><Icon n="users" /><div className="grow"><b>{s.tr('Names are waiting for your approval', 'فيه أسامي مستنية موافقتك')}</b><div className="xs mu">{s.tr(`${waiting} from your invitation link`, `${waiting} من لينك الدعوة`)}</div></div><Icon n="arrow" s={16} /></a>}
      <div className="grid g4">
        <Stat v={acc.length} l={s.tr('Linked athletes', 'رياضيين مربوطين')} />
        <Stat v={teams.length} l={s.tr(school ? 'Classes' : 'Squads', school ? 'فصول' : 'فرق')} />
        <Stat v={`${coverage}%`} l={s.tr('Testing coverage this season', 'نسبة القياس الموسم ده')} />
        <Stat v={invites.length} l={s.tr('Invitations pending', 'دعوات مستنية')} />
      </div>
      <div className="card" style={{ padding: 6 }}>
        <h3 style={{ padding: '6px 6px 0' }}>{s.tr(school ? 'Participation by class' : 'Participation by squad', school ? 'المشاركة حسب الفصل' : 'المشاركة حسب الفريق')}</h3>
        <table className="tbl cards">
          <thead><tr><th>{s.tr('Group', 'المجموعة')}</th><th>{s.tr('Sport', 'الرياضة')}</th><th>{s.tr('Athletes', 'رياضيين')}</th><th>{s.tr('Tested', 'اتقاسوا')}</th><th>{s.tr('Coach', 'المدرب')}</th></tr></thead>
          <tbody>{teams.map((t) => { const ids = acc.filter((a) => a.teamId === t.id).map((a) => a.athleteId); const tested = ids.filter((i) => testedIds.has(i)).length; return (
            <tr key={t.id}><td>{t.name}</td><td data-l={s.tr('Sport', 'الرياضة')}>{sport(t.sport, s.lang)}</td><td data-l={s.tr('Athletes', 'رياضيين')} className="num" style={{ fontSize: 18 }}>{ids.length}</td><td data-l={s.tr('Tested', 'اتقاسوا')}><div className="row"><div className="bar grow" style={{ minWidth: 60 }}><i style={{ width: `${ids.length ? (tested / ids.length) * 100 : 0}%` }} /></div><span className="xs">{tested}/{ids.length}</span></div></td><td data-l={s.tr('Coach', 'المدرب')} className="sm">{s.db.accounts.find((a) => a.id === t.coachAccountId)?.name ?? <span className="mu2">—</span>}</td></tr>
          ); })}</tbody>
        </table>
      </div>
      <div className="banner"><Icon n="lock" s={16} />{s.tr('Administrators see participation and counts. Individual results reach a coach only when the athlete or guardian approves. Assigning staff never grants access to personal data.', 'المسؤولين بيشوفوا المشاركة والأعداد. النتايج الفردية بتوصل للمدرب بس لما الرياضي أو ولي الأمر يوافق. تعيين الموظفين عمره ما بيدي صلاحية على البيانات الشخصية.')}</div>
      {days.filter((d) => d.status === 'planned').map((d) => (
        <a key={d.id} className="card row" href="#/days" style={{ textDecoration: 'none' }}><Icon n="cal" /><div className="grow"><b>{d.title}</b><div className="xs mu">{fmtDate(d.date, s.lang)} · {d.participants.length} {s.tr('approved participants', 'مشارك موافق عليه')}</div></div><Icon n="arrow" s={16} /></a>
      ))}
    </div>
  );
}

/* ---------------- Teams ---------------- */
export function Teams() {
  const { s, ws, school } = useOrg();
  const teams = s.db.teams.filter((t) => t.workspaceId === ws.id);
  const affs = s.db.affiliations.filter((a) => a.workspaceId === ws.id && a.status === 'accepted');
  const coaches = s.db.memberships.filter((m) => m.workspaceId === ws.id && m.role === 'coach' && m.status === 'active');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [sp, setSp] = useState(ws.sports?.[0] ?? 'athletics');
  const [age, setAge] = useState('');
  const [coach, setCoach] = useState('');
  const [moving, setMoving] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [removing, setRemoving] = useState('');
  const loose = affs.filter((x) => !teams.some((t) => t.id === x.teamId) && s.db.athletes.some((a) => a.id === x.athleteId));
  return (
    <div className="col">
      <div className="row sb wrap"><h1>{s.tr(school ? 'Classes' : 'Squads', school ? 'الفصول' : 'الفرق')}</h1><button className="btn pri" onClick={() => setAdding(true)}><Icon n="plus" s={16} />{s.tr('New group', 'مجموعة جديدة')}</button></div>
      {teams.map((t) => {
        const members = affs.filter((a) => a.teamId === t.id).map((a) => s.db.athletes.find((x) => x.id === a.athleteId)).filter(Boolean);
        return (
          <div key={t.id} className="card">
            <div className="row sb wrap"><div><h3 style={{ margin: 0 }}>{t.name}</h3><div className="xs mu">{sport(t.sport, s.lang)} · {t.ageGroup} · {t.season} · {s.tr('Coach', 'المدرب')}: {s.db.accounts.find((a) => a.id === t.coachAccountId)?.name ?? '—'}</div></div><Pill>{members.length}</Pill></div>
            {members.map((a) => (
              <div key={a!.id} className="li"><Av name={`${a!.firstName} ${a!.lastName}`} /><div className="grow">{aName(a, s.lang)}<div className="xs mu">{a!.code} · {ageGroup(a!.dob)}</div></div><button className="btn sm ghost" onClick={() => { setMoving(a!.id); setTo(''); }}><Icon n="swap" s={14} />{s.tr('Move', 'نقل')}</button><button className="btn sm danger" onClick={() => setRemoving(affs.find((x) => x.athleteId === a!.id)!.id)}>{s.tr('Remove', 'شيل')}</button></div>
            ))}
            {!members.length && <p className="sm mu" style={{ margin: '8px 0 0' }}>{s.tr('No athletes yet. Share a link from Invitations.', 'مفيش رياضيين لسه. شارك لينك الدعوة من صفحة الدعوات.')}</p>}
          </div>
        );
      })}
      {loose.length > 0 && <div className="card" data-loose>
        <h3 style={{ margin: 0 }}>{s.tr('Not in a group yet', 'لسه مش في مجموعة')}</h3>
        {loose.map((x) => { const a = s.db.athletes.find((y) => y.id === x.athleteId)!; return <div key={x.id} className="li"><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow">{aName(a, s.lang)}<div className="xs mu">{a.code} · {ageGroup(a.dob)}</div></div><button className="btn sm ghost" onClick={() => { setMoving(a.id); setTo(''); }}><Icon n="swap" s={14} />{s.tr('Move', 'نقل')}</button><button className="btn sm danger" onClick={() => setRemoving(x.id)}>{s.tr('Remove', 'شيل')}</button></div>; })}
      </div>}
      <Modal open={!!removing} onClose={() => setRemoving('')} title={s.tr('Take off your list?', 'تشيله من قائمتك؟')}>
        <p>{s.tr('Your organisation’s people lose their access to this passport now, and the family is told. The passport stays with the family.', 'ناس مؤسستك بتفقد صلاحيتها على الجواز ده دلوقتي، وبنبلغ الأسرة. الجواز بيفضل مع الأسرة.')}</p>
        <div className="row wrap"><button className="btn ghost" onClick={() => setRemoving('')}>{s.tr('Keep', 'سيبه')}</button><button className="btn pri" onClick={async () => { const id = removing; setRemoving(''); if (await s.endAffiliation(id)) s.say(s.tr('Removed. Their access ended.', 'اتشال. والصلاحية انتهت.')); }}>{s.tr('Remove now', 'شيله دلوقتي')}</button></div>
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title={s.tr('New group', 'مجموعة جديدة')}>
        <div className="col">
          <label className="f">{s.tr('Name', 'الاسم')}<input className="in" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <div className="grid g2">
            <label className="f">{s.tr('Sport', 'الرياضة')}<select className="in" value={sp} onChange={(e) => setSp(e.target.value)}>{(ws.sports ?? ['athletics', 'football', 'swimming', 'basketball']).map((k) => <option key={k} value={k}>{sport(k, s.lang)}</option>)}</select></label>
            <label className="f">{s.tr('Age group', 'الفئة العمرية')}<input className="in" value={age} onChange={(e) => setAge(e.target.value)} placeholder="U15" /></label>
          </div>
          <label className="f">{s.tr('Coach', 'المدرب')}<select className="in" value={coach} onChange={(e) => setCoach(e.target.value)}><option value="">—</option>{coaches.map((c) => <option key={c.id} value={c.accountId}>{s.db.accounts.find((a) => a.id === c.accountId)?.name}</option>)}</select></label>
          <NameHint names={[name, age]} lang={s.lang} />
          <button className="btn pri" disabled={!nameOk(name) || !!age && !nameOk(age)} onClick={() => { s.addTeam({ name, sport: sp, ageGroup: age, season: '2026/27', coachAccountId: coach || undefined }); setAdding(false); setName(''); }}>{s.tr('Create', 'إنشاء')}</button>
        </div>
      </Modal>
      <Modal open={!!moving} onClose={() => setMoving(null)} title={s.tr('Move to another group', 'انقل لمجموعة تانية')}>
        <div className="col">
          <select className="in" value={to} onChange={(e) => setTo(e.target.value)}><option value="">{s.tr('Choose a group', 'اختار مجموعة')}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <p className="xs mu">{s.tr('The old coach’s access through this team ends. The new coach must request their own access.', 'صلاحية المدرب القديم من خلال الفريق ده بتنتهي. المدرب الجديد لازم يطلب صلاحيته.')}</p>
          <button className="btn pri" disabled={!to} onClick={() => { s.moveAthlete(moving!, to); setMoving(null); s.say(s.tr('Moved. Old team permissions ended.', 'اتنقل. صلاحيات الفريق القديم انتهت.')); }}>{s.tr('Move', 'نقل')}</button>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- Invitations ---------------- */
export function Invites() {
  const { s, ws, school } = useOrg();
  const invs = s.db.invitations.filter((i) => i.fromWorkspaceId === ws.id && i.purpose === 'affiliation' && i.status !== 'revoked');
  return (
    <div className="col">
      <h1>{s.tr('Invitations', 'الدعوات')}</h1>
      <Waiting workspaceId={ws.id} />
      <GroupLink workspaceId={ws.id} />
      <PersonLink title={school ? s.tr('Invite one family', 'ادعي أسرة واحدة') : s.tr('Invite one person', 'ادعي شخص واحد')} />
      <PersonLinks list={invs} />
    </div>
  );
}

/* ---------------- Testing days ---------------- */
export function Days() {
  const { s, ws } = useOrg();
  const days = s.db.testingDays.filter((d) => d.workspaceId === ws.id);
  const affs = s.db.affiliations.filter((a) => a.workspaceId === ws.id);
  const [ask, setAsk] = useState<string | null>(null);
  return (
    <div className="col">
      <h1>{s.tr('Testing days', 'أيام القياس')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('The Athlete 360° mobile lab comes to you. The list is built only from approved participants.', 'معمل Athlete 360° المتنقل بييجي لحد عندك. القائمة بتتعمل من المشاركين الموافق عليهم بس.')}</p>
      {days.map((d) => {
        const pending = affs.filter((a) => a.status === 'pending');
        const declined = affs.filter((a) => a.status === 'declined');
        return (
          <div key={d.id} className="card">
            <div className="row sb wrap"><div><h3 style={{ margin: 0 }}>{d.title}</h3><div className="xs mu">{fmtDate(d.date, s.lang)} · {s.lang === 'ar' ? s.db.locations.find((l) => l.id === d.locationId)?.nameAr : s.db.locations.find((l) => l.id === d.locationId)?.name}</div></div><Pill k={d.status === 'planned' ? 'sp' : 'ok'}>{d.status}</Pill></div>
            <div className="grid g3" style={{ marginTop: 12 }}>
              <Stat v={d.participants.length} l={s.tr('Approved', 'موافق عليهم')} />
              <Stat v={pending.length} l={s.tr('Awaiting family', 'مستنيين الأسرة')} />
              <Stat v={declined.length} l={s.tr('Declined (not tested)', 'رفضوا (مش هيتقاسوا)')} />
            </div>
            <div style={{ marginTop: 10 }}>{d.participants.map((id) => { const a = s.db.athletes.find((x) => x.id === id); return a ? <div key={id} className="li"><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow">{aName(a, s.lang)}<div className="xs mu">{a.code}</div></div><Pill k="ok">{s.tr('approved', 'موافق')}</Pill></div> : null; })}</div>
          </div>
        );
      })}
      {!days.length && <Empty>{s.tr('No testing days yet.', 'مفيش أيام قياس لسه.')}</Empty>}
      <button className="btn" onClick={() => setAsk('')}><Icon n="cal" s={16} />{s.tr('Request a new testing day', 'اطلب يوم قياس جديد')}</button>
      <Modal open={ask !== null} onClose={() => setAsk(null)} title={s.tr('Request a testing day', 'اطلب يوم قياس')}>
        <div className="col">
          <label className="f">{s.tr('When, where, and about how many athletes?', 'إمتى وفين، وتقريباً كام رياضي؟')}<textarea className="in" maxLength={300} value={ask ?? ''} onChange={(e) => setAsk(e.target.value)} /></label>
          <button className="btn pri" disabled={(ask ?? '').trim().length < 3} onClick={async () => { if (await s.requestTestingDay(ask!)) { setAsk(null); s.say(s.tr('Request sent to Athlete 360°. They will contact you to agree on a date.', 'الطلب اتبعت لـ Athlete 360°. هيتواصلوا معاك علشان تتفقوا على ميعاد.')); } }}>{s.tr('Send request', 'ابعت الطلب')}</button>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- Staff ---------------- */
export function Staff() {
  const { s, m, ws } = useOrg();
  const staff = s.db.memberships.filter((x) => x.workspaceId === ws.id);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>(ws.kind === 'rehab' ? 'clinician' : ws.kind === 'university' ? 'researcher' : 'coach');
  const [end, setEnd] = useState<string | null>(null);
  const isAdmin = m.role === 'admin' || m.role === 'coordinator' || m.role === 'lab_admin';
  const roles: Role[] = ws.kind === 'rehab' ? ['clinician', 'reception'] : ws.kind === 'university' ? ['researcher', 'coordinator'] : ['coach', 'staff', 'admin'];
  return (
    <div className="col">
      <h1>{s.tr('Staff', 'الفريق')}</h1>
      <div className="card" style={{ padding: '4px 14px' }}>
        {staff.map((x) => { const acc = s.db.accounts.find((a) => a.id === x.accountId)!; return (
          <div key={x.id} className="li"><Av name={acc.name} /><div className="grow"><div>{acc.name}</div><div className="xs mu">{s.tr(...ROLE_LABEL[x.role])} · {s.tr('since', 'من')} {fmtDate(x.start, s.lang)}{x.end ? ` → ${fmtDate(x.end, s.lang)}` : ''}</div></div>
            {x.status === 'active' ? (isAdmin && x.accountId !== m.accountId ? <button className="btn sm danger" onClick={() => setEnd(x.id)}>{s.tr('End access', 'أنهي الصلاحية')}</button> : <Pill k="ok">{s.tr('active', 'نشط')}</Pill>) : <Pill>{s.tr('ended', 'انتهى')}</Pill>}
          </div>
        ); })}
      </div>
      {isAdmin && (
        <div className="card col">
          <h3>{s.tr('Add staff', 'ضيف موظف')}</h3>
          <div className="grid g2"><label className="f">{s.tr('Mobile', 'الموبايل')}<input className="in" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></label><label className="f">{s.tr('Role', 'الدور')}<select className="in" value={role} onChange={(e) => setRole(e.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{s.tr(...ROLE_LABEL[r])}</option>)}</select></label></div>
          <button className="btn pri" disabled={!normalisePhone(phone)} onClick={() => { s.invite({ purpose: 'staff', contact: phone, note: role }); setPhone(''); s.say(s.tr('Staff invitation sent.', 'دعوة الموظف اتبعتت.')); }}>{s.tr('Send invitation', 'ابعت الدعوة')}</button>
          <p className="xs mu" style={{ margin: 0 }}>{s.tr('A role sets the limit of what someone can do here. It never opens an athlete’s results by itself.', 'الدور بيحدد أقصى حاجة الشخص يقدر يعملها هنا. لوحده عمره ما بيفتح نتايج رياضي.')}</p>
        </div>
      )}
      <Modal open={!!end} onClose={() => setEnd(null)} title={s.tr('End staff access?', 'تنهي صلاحية الموظف؟')}>
        <p>{s.tr('They lose access to this workspace immediately. Their other affiliations stay as they are, and what they wrote keeps their name as author.', 'هيفقد صلاحيته على مساحة العمل دي فوراً. ارتباطاته التانية زي ما هي، واللي كتبه بيفضل باسمه.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setEnd(null)}>{s.tr('Cancel', 'إلغاء')}</button><button className="btn pri" onClick={() => { s.endStaff(end!); setEnd(null); }}>{s.tr('End access', 'أنهي الصلاحية')}</button></div>
      </Modal>
    </div>
  );
}

/* ---------------- Academy: family report for one athlete ---------------- */
export function FamilyReport({ id }: { id?: string }) {
  const { s, ws } = useOrg();
  const a = s.db.athletes.find((x) => x.id === id);
  if (!a) return <Empty>{s.tr('Not found.', 'مش موجود.')}</Empty>;
  const g = s.db.grants.find((x) => x.athleteId === a.id && x.recipientWorkspaceId === ws.id && grantIsLive(x));
  const rows = compareRows(visibleRecords(s.db, s.session, a.id).filter((r) => r.type === 'test_result'));
  if (!g || !rows.length) return <div className="col"><Back to="/" /><div className="banner ac"><Icon n="lock" />{s.tr('No permitted results for this athlete.', 'مفيش نتايج مسموح بيها للرياضي ده.')}</div></div>;
  return (
    <div className="col">
      <Back to="/" />
      <h1>{s.tr('Family report', 'تقرير للأسرة')} · {aName(a, s.lang)}</h1>
      <div className="card" style={{ padding: 6 }}><table className="tbl"><tbody>{rows.map((r) => <tr key={r.k}><td>{mLabel(r.k, s.lang)}</td><td className="num">{fmtVal(r.k, r.cur.value)} {metric(r.k).unit}{sideOf(r.of, s.tr)}</td><td>{r.prev && <Delta from={r.first.value} to={r.cur.value} better={metric(r.k).better} unit={metric(r.k).unit} k={r.k} />}</td></tr>)}</tbody></table></div>
    </div>
  );
}
