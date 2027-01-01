import { useState } from 'react';
import { useStore } from '../data/store';
import { activeMembership, ROLE_LABEL } from '../data/access';
import { invitationState, LINK_DAYS, linkOpen, STAFF_ROLES } from '../data/invites';
import { inviteMessage, joinLink, whatsappLink, type Inviting } from '../data/links';
import { nameOk, normalisePhone } from '../data/text';
import type { Invitation, Role, Workspace } from '../data/types';
import { Av, Empty, Icon, NameHint, Pill, aName, age, fmtDate } from '../ui/ui';

// Inviting people, for an organisation's office, clinicians and the lab team.
// The platform makes the link and writes the message. The person sends it from their own WhatsApp.

const useOrgNames = (id: string) => {
  const w = useStore().db.workspaces.find((x) => x.id === id);
  return { en: w?.name ?? '', ar: w?.nameAr ?? w?.name ?? '' };
};

function useCopy() {
  const s = useStore();
  return async (text: string) => {
    try { await navigator.clipboard.writeText(text); s.say(s.tr('Copied.', 'اتنسخ.')); }
    catch { s.say(s.tr('Your browser did not allow copying. Use the WhatsApp button.', 'المتصفح ماسمحش بالنسخ. استخدم زرار واتساب.')); }
  };
}

/** The message, in either language and free to change, and the button that opens WhatsApp with it. */
export function Send({ code, phone, group, about }: { code: string; phone?: string; group: boolean; about(ar: boolean): Inviting }) {
  const s = useStore();
  const copy = useCopy();
  const [lang, setLang] = useState(s.lang);
  const written = inviteMessage(about(lang === 'ar'), lang, group);
  const [own, setOwn] = useState<string | null>(null);
  const text = own ?? written, link = joinLink(code), whole = `${text.trim()}\n${link}`;
  return (
    <div className="col" style={{ gap: 10 }} data-send={code}>
      <div className="row sb wrap"><span className="sm mu" style={{ fontWeight: 600 }}>{s.tr('Message', 'الرسالة')}</span>
        <div className="seg">{([['ar', 'العربية'], ['en', 'English']] as const).map(([k, l]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => { setLang(k); setOwn(null); }}>{l}</button>)}</div></div>
      <textarea className="in" rows={8} dir={lang === 'ar' ? 'rtl' : 'ltr'} maxLength={900} aria-label={s.tr('Message', 'الرسالة')} value={text} onChange={(e) => setOwn(e.target.value)} />
      <p className="xs mu" style={{ margin: 0 }}>{s.tr('The link is added at the end of the message.', 'اللينك بيتضاف في آخر الرسالة.')}</p>
      <div className="row wrap">
        <a className="btn pri" href={whatsappLink(whole, phone)} target="_blank" rel="noopener" data-whatsapp><Icon n="phone" s={16} />{group ? s.tr('Share in WhatsApp', 'شارك على واتساب') : s.tr('Open WhatsApp', 'افتح واتساب')}</a>
        <button className="btn" onClick={() => copy(link)}><Icon n="doc" s={16} />{s.tr('Copy link', 'انسخ اللينك')}</button>
      </div>
      {s.mode === 'demo' && <p className="xs mu" style={{ margin: 0 }}>{s.tr('Preview: this link works only in this browser, because the sample data is saved here.', 'تجربة: اللينك ده بيشتغل في المتصفح ده بس، لأن البيانات التجريبية محفوظة هنا.')}</p>}
    </div>
  );
}

/** One link for a WhatsApp group: the whole organisation or one of its teams. */
export function GroupLink({ workspaceId }: { workspaceId: string }) {
  const s = useStore();
  const org = useOrgNames(workspaceId);
  const teams = s.db.teams.filter((t) => t.workspaceId === workspaceId);
  const open = s.db.inviteLinks.filter((l) => l.workspaceId === workspaceId && linkOpen(l));
  const [team, setTeam] = useState(open[0]?.teamId ?? '');
  const [days, setDays] = useState<number>(30);
  const [stop, setStop] = useState(false);
  const l = open.find((x) => (x.teamId ?? '') === team);
  const label = s.tr('Everyone', 'الكل');
  const make = (forDays: number) => s.makeInviteLink(workspaceId, team || undefined, forDays);
  return (
    <div className="card col" data-group-link={workspaceId}>
      <div><h3 style={{ margin: 0 }}>{s.tr('One link for your WhatsApp group', 'لينك واحد لجروب الواتساب')}</h3>
        <p className="sm mu" style={{ margin: '4px 0 0' }}>{s.tr('Share it once. Each person signs in with their own number and fills in their passport. You approve every name before they join.', 'شاركه مرة واحدة. كل واحد بيدخل برقمه ويملا جوازه. وإنت بتوافق على كل اسم قبل ما ينضم.')}</p></div>
      <label className="f">{s.tr('Who is it for?', 'لمين؟')}<select className="in" value={team} onChange={(e) => { setTeam(e.target.value); setStop(false); }}>
        <option value="">{label}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      {!l && <>
        <div className="col" style={{ gap: 6 }}><span className="sm mu" style={{ fontWeight: 600 }}>{s.tr('The link works for', 'اللينك يشتغل لمدة')}</span>
          <div><div className="seg">{LINK_DAYS.map((d) => <button key={d} className={d === days ? 'on' : ''} onClick={() => setDays(d)}>{s.tr(`${d} days`, `${d} يوم`)}</button>)}</div></div></div>
        <button className="btn pri" onClick={() => make(days)}>{s.tr('Make the link', 'اعمل اللينك')}</button>
      </>}
      {l && <>
        <div className="row wrap"><Pill k="ok" dot>{s.tr('Open until', 'شغال لحد')} {fmtDate(l.expiresAt, s.lang)}</Pill></div>
        <Send key={l.id} code={l.id} group about={(ar) => ({ org: ar ? org.ar : org.en, team: teams.find((t) => t.id === l.teamId)?.name })} />
        {!stop ? <div className="row wrap"><button className="btn sm" onClick={async () => { if (await make(30)) s.say(s.tr('The link works for 30 more days.', 'اللينك هيشتغل 30 يوم كمان.')); }}>{s.tr('30 days from today', '30 يوم من النهارده')}</button><button className="btn sm danger" onClick={() => setStop(true)}>{s.tr('Stop this link', 'وقّف اللينك')}</button></div>
          : <div className="banner ac col" style={{ alignItems: 'stretch' }}><div>{s.tr('Nobody new can use it after this. People who already asked stay on your list.', 'بعد كده محدش جديد يقدر يستخدمه. اللي طلبوا قبل كده بيفضلوا في القائمة.')}</div>
            <div className="row wrap"><button className="btn sm ghost" onClick={() => setStop(false)}>{s.tr('Keep it', 'سيبه')}</button><button className="btn sm pri" onClick={async () => { if (await s.stopInviteLink(l.id)) { setStop(false); setDays(30); s.say(s.tr('The link is stopped.', 'اللينك وقف.')); } }}>{s.tr('Stop it now', 'وقّفه دلوقتي')}</button></div></div>}
      </>}
    </div>
  );
}

/** People who used a group link and wait for a yes. */
export function Waiting({ workspaceId }: { workspaceId: string }) {
  const s = useStore();
  const js = s.db.joinRequests.filter((j) => j.workspaceId === workspaceId && j.status === 'pending').sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const teams = s.db.teams.filter((t) => t.workspaceId === workspaceId);
  const [picked, setPicked] = useState<string[]>([]);
  const [team, setTeam] = useState('');
  if (!js.length) return null;
  const on = picked.filter((id) => js.some((j) => j.id === id)), all = on.length === js.length;
  const decide = async (ok: boolean) => {
    if (await s.decideJoins(on, ok, team || undefined)) { setPicked([]); s.say(ok ? s.tr('Approved. The families are told.', 'اتوافق عليهم. وبلغنا الأهالي.') : s.tr('Not approved. The families are told.', 'ماتوافقش عليهم. وبلغنا الأهالي.')); }
  };
  return (
    <div className="card hi col" data-waiting={workspaceId}>
      <div className="row sb wrap"><h3 style={{ margin: 0 }}>{s.tr('Waiting for your approval', 'مستنيين موافقتك')} <span className="num mu">{js.length}</span></h3>
        {js.length > 1 && <button className="btn sm ghost" onClick={() => setPicked(all ? [] : js.map((j) => j.id))}>{all ? s.tr('Choose none', 'شيل الاختيار') : s.tr('Choose all', 'اختار الكل')}</button>}</div>
      <p className="sm mu" style={{ margin: 0 }}>{s.tr('Tick the people you know. Approving puts them on your list; it does not open their results.', 'علّم على الناس اللي تعرفهم. الموافقة بتحطهم في قائمتك، ومش بتفتح نتايجهم.')}</p>
      <div className="col" style={{ gap: 6 }}>{js.map((j) => {
        const a = s.db.athletes.find((x) => x.id === j.athleteId), by = s.db.accounts.find((x) => x.id === j.askedBy);
        const self = s.db.authorities.some((x) => x.athleteId === j.athleteId && x.controllerAccountId === j.askedBy && x.relationship === 'self') || (a && by && `${a.firstName} ${a.lastName}` === by.name);
        return <label key={j.id} className={`chk ${on.includes(j.id) ? 'on' : ''}`}><input type="checkbox" checked={on.includes(j.id)} onChange={() => setPicked(on.includes(j.id) ? on.filter((x) => x !== j.id) : [...on, j.id])} />
          <div><b>{aName(a, s.lang) || s.tr('Name not available', 'الاسم مش متاح')}</b>{a && <> · {s.tr(`${age(a.dob)} years`, `${age(a.dob)} سنة`)}</>}
            <div className="xs mu">{[teams.find((t) => t.id === j.teamId)?.name, by && !self ? s.tr(`asked by ${by.name}`, `طلب: ${by.name}`) : '', fmtDate(j.createdAt, s.lang)].filter(Boolean).join(' · ')}</div></div></label>;
      })}</div>
      {teams.length > 0 && <label className="f">{s.tr('Put them in', 'حطهم في')}<select className="in" value={team} onChange={(e) => setTeam(e.target.value)}><option value="">{s.tr('The group of the link they used', 'مجموعة اللينك اللي استخدموه')}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
      <div className="row wrap"><button className="btn pri" disabled={!on.length} onClick={() => decide(true)}>{s.tr('Approve', 'موافقة')}{on.length ? ` (${on.length})` : ''}</button><button className="btn" disabled={!on.length} onClick={() => decide(false)}>{s.tr('Do not approve', 'مش موافق')}</button></div>
    </div>
  );
}

export const useAbout = () => {
  const s = useStore();
  return (i: Invitation) => (ar: boolean): Inviting => {
    const w = s.db.workspaces.find((x) => x.id === i.fromWorkspaceId);
    return { org: (ar && w?.nameAr) || (w?.name ?? ''), clinician: i.purpose === 'claim_passport' ? s.db.accounts.find((x) => x.id === i.fromAccountId)?.name : undefined, role: i.purpose === 'staff' ? i.role : undefined, name: i.recipientName, note: i.note };
  };
};

/** A private link for one number: somebody who joins, or with `hire` somebody who will work there. */
export function PersonLink({ title, hire }: { title: string; hire?: Workspace }) {
  const s = useStore();
  const about = useAbout();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const roles = (hire && STAFF_ROLES[hire.kind]) ?? [];
  const [role, setRole] = useState<Role>(roles[0]);
  const [ready, setReady] = useState('');
  const i = s.db.invitations.find((x) => x.id === ready && x.status === 'pending');
  if (i) return (
    <div className="card hi col" data-person-ready>
      <div><h3 style={{ margin: 0 }}>{s.tr('The invitation is ready', 'الدعوة جاهزة')}</h3><p className="sm mu" style={{ margin: '4px 0 0' }}>{s.tr('Nothing is sent yet. Open WhatsApp and tap Send there. The link works for 14 days, for this number only.', 'لسه مفيش حاجة اتبعتت. افتح واتساب واضغط إرسال هناك. اللينك بيشتغل 14 يوم، وللرقم ده بس.')}</p></div>
      <div className="sm"><b>{i.recipientName}</b> <span dir="ltr">{i.recipientContact}</span>{i.role && ` · ${s.tr(...ROLE_LABEL[i.role])}`}</div>
      <Send code={i.id} phone={i.recipientContact} group={false} about={about(i)} />
      <button className="btn ghost sm" onClick={() => { setReady(''); setName(''); setPhone(''); setNote(''); }}>{s.tr('Invite someone else', 'ادعي حد تاني')}</button>
    </div>
  );
  return (
    <div className="card col" data-person-link>
      <div><h3 style={{ margin: 0 }}>{title}</h3><p className="sm mu" style={{ margin: '4px 0 0' }}>{s.tr('A private link for one number. You send it from your own WhatsApp.', 'لينك خاص لرقم واحد. وإنت بتبعته من واتساب بتاعك.')}</p></div>
      <div className="grid g2">
        <label className="f">{s.tr('Name', 'الاسم')}<input className="in" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="f">{hire ? s.tr('Mobile', 'الموبايل') : s.tr('Mobile of the adult athlete or parent', 'موبايل الرياضي البالغ أو ولي الأمر')}<input className="in" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+20 1xx xxx xxxx" /></label>
      </div>
      {!hire ? <label className="f">{s.tr('Your note (optional)', 'ملاحظة منك (اختياري)')}<input className="in" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        : <label className="f">{s.tr('Role', 'الدور')}<select className="in" value={role} onChange={(e) => setRole(e.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{s.tr(...ROLE_LABEL[r])}</option>)}</select></label>}
      <NameHint names={[name]} lang={s.lang} />
      <button className="btn pri" disabled={!normalisePhone(phone) || (!!name.trim() && !nameOk(name))} onClick={async () => { const id = hire ? await s.inviteOrgStaff({ workspaceId: hire.id, role, name, contact: phone }) : await s.invitePerson({ name, contact: phone, note }); if (id) setReady(id); }}>{s.tr('Make the private link', 'اعمل اللينك الخاص')}</button>
    </div>
  );
}

const STATE: Record<string, ['ok' | 'warn' | undefined, string, string]> = {
  pending: ['warn', 'Waiting', 'مستنية'], accepted: ['ok', 'Accepted', 'اتقبلت'], declined: [undefined, 'Declined', 'اترفضت'], expired: [undefined, 'Expired', 'انتهت'], revoked: [undefined, 'Cancelled', 'اتلغت'],
};
/** Private links already made, with what happened to each. */
export function PersonLinks({ list }: { list: Invitation[] }) {
  const s = useStore();
  const about = useAbout();
  const [open, setOpen] = useState('');
  const me = activeMembership(s.db, s.session);
  return (
    <div className="card" style={{ padding: '4px 14px' }}>
      <h3 style={{ marginTop: 10 }}>{s.tr('Private invitations', 'الدعوات الخاصة')}</h3>
      {list.map((i, n) => {
        const a = s.db.athletes.find((x) => x.id === i.athleteId), state = invitationState(i), [k, en, ar] = STATE[state] ?? [undefined, state, state];
        const mine = !i.athleteId && i.status === 'pending' && (i.purpose !== 'claim_passport' || i.fromAccountId === me?.accountId);
        return (
          <div key={i.id} style={{ borderBottom: n < list.length - 1 ? '1px solid var(--ln)' : 0 }} data-invitation={i.id}>
            <div className="li" style={{ borderBottom: 0 }}><Av name={i.recipientName || aName(a, s.lang) || '#'} /><div className="grow"><div>{i.recipientName || aName(a, s.lang) || <span dir="ltr">{i.recipientContact}</span>}</div>
              <div className="xs mu">{(i.recipientName || a) && i.recipientContact && <><span dir="ltr">{i.recipientContact}</span> · </>}{state === 'pending' ? `${s.tr('works until', 'شغالة لحد')} ${fmtDate(i.expiresAt, s.lang)}` : fmtDate(i.usedAt ?? i.createdAt, s.lang)}{i.role && ` · ${s.tr(...ROLE_LABEL[i.role])}`}</div></div>
              <Pill k={k} dot>{s.tr(en, ar)}</Pill>
              {mine && <button className="btn sm" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? '' : i.id)}>{open === i.id ? s.tr('Close', 'اقفل') : s.tr('Manage', 'إدارة')}</button>}</div>
            {mine && open === i.id && <div className="col" style={{ paddingBottom: 14 }}>
              {state === 'expired'
                ? <button className="btn pri" onClick={() => void (i.role ? s.inviteOrgStaff({ workspaceId: i.fromWorkspaceId, role: i.role, name: i.recipientName ?? '', contact: i.recipientContact }) : s.invitePerson({ name: i.recipientName ?? '', contact: i.recipientContact, note: i.note ?? '' }))}>{s.tr('Open it for 14 more days', 'افتحها 14 يوم كمان')}</button>
                : <Send code={i.id} phone={i.recipientContact} group={false} about={about(i)} />}
              <button className="btn sm danger" style={{ alignSelf: 'flex-start' }} onClick={async () => { if (await s.cancelInvitation(i.id)) s.say(s.tr('Cancelled. The link no longer works.', 'اتلغت. اللينك مابقاش شغال.')); }}>{s.tr('Cancel invitation', 'الغي الدعوة')}</button>
            </div>}
          </div>
        );
      })}
      {!list.length && <Empty>{s.tr('No private invitations yet.', 'مفيش دعوات خاصة لسه.')}</Empty>}
    </div>
  );
}
