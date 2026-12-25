import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { activeMembership, controlledAthletes, ROLE_LABEL } from '../data/access';
import { openLinksFor, type LinkInfo } from '../data/invites';
import type { Athlete, WorkspaceKind } from '../data/types';
import { Av, Empty, Icon, Modal, Pill, aName, age, fmtDate, go } from '../ui/ui';
import { Onboard } from './SignIn';

// Where an invitation link opens: #/join/<code>. Opening it changes nothing, so WhatsApp's preview cannot use it up.

const KIND: Partial<Record<WorkspaceKind, [string, string]>> = { club: ['Club', 'نادي'], academy: ['Academy', 'أكاديمية'], school: ['School', 'مدرسة'], physio: ['Physiotherapy', 'علاج طبيعي'], rehab: ['Rehab centre', 'مركز تأهيل'] };

/** undefined: still asking. */
export function useLink(code: string | undefined): { info: LinkInfo | null | 'error' | undefined; again(): void } {
  const s = useStore();
  const [got, setGot] = useState<{ code: string; info: LinkInfo | null | 'error' }>();
  const [n, setN] = useState(0);
  const who = s.session?.accountId;
  useEffect(() => {
    if (!code) return;
    let on = true;
    void s.linkInfo(code).then((info) => { if (on) setGot({ code, info }); });
    return () => { on = false; };
  }, [code, who, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { info: got?.code === code ? got?.info : undefined, again: () => setN((x) => x + 1) };
}

function Problem({ info, again }: { info: LinkInfo | null | 'error'; again(): void }) {
  const s = useStore();
  if (info === 'error') return <div className="banner ac col" style={{ alignItems: 'stretch' }} data-link="error"><div>{s.tr('We could not check this link. Look at your connection and try again.', 'مقدرناش نتأكد من اللينك. راجع النت وجرب تاني.')}</div><button className="btn sm" onClick={again}>{s.tr('Try again', 'جرب تاني')}</button></div>;
  const [en, ar] = !info ? ['This link is not right. Ask the person who sent it to share it again.', 'اللينك ده مش مظبوط. اطلب من اللي بعته يشاركه تاني.']
    : info.state === 'used' ? ['This private invitation was already answered.', 'الدعوة الخاصة دي اترد عليها قبل كده.']
      : [`This link no longer works. Ask ${info.name} for a new one.`, `اللينك ده مابقاش شغال. اطلب لينك جديد من ${info.nameAr}.`];
  return <div className="banner ac" data-link="closed">{s.tr(en, ar)}</div>;
}

function Who({ i }: { i: LinkInfo }) {
  const s = useStore();
  const name = s.tr(i.name, i.nameAr);
  return (
    <div className="col" style={{ gap: 6 }} data-link={i.state}>
      <div className="xs mu">{s.tr(...(KIND[i.orgKind] ?? ['Invitation', 'دعوة']))}</div>
      <h1>{i.clinic ? s.tr(`${i.from} invites you`, `${i.from} بيدعوك`) : s.tr(`Join ${name}`, `انضم لـ ${name}`)}</h1>
      {(i.clinic || i.team) && <div className="mu">{i.clinic ? name : i.team}</div>}
      {i.note && <div className="banner">“{i.note}”</div>}
    </div>
  );
}
function WhatTheySee({ i }: { i: LinkInfo }) {
  const s = useStore();
  return <div className="banner sm"><Icon n="lock" s={16} /><div>{i.clinic
    ? s.tr(`If you accept, ${i.from} can open a treatment file and write in it for 12 weeks. Your earlier results stay closed until you share them. You can end this at any time.`, `لو قبلت، ${i.from} يقدر يفتح ملف علاج ويكتب فيه لمدة 12 أسبوع. نتايجك القديمة بتفضل مقفولة لحد ما تشاركها. وتقدر تنهي ده في أي وقت.`)
    : s.tr('They see the name, age, sport and Athlete ID. They do not see results until you say yes to that separately. You can leave at any time.', 'بيشوفوا الاسم والسن والرياضة ورقم الرياضي. ومش بيشوفوا النتايج إلا لما توافق على ده لوحده. وتقدر تسيبهم في أي وقت.')}</div></div>;
}

/** Above the sign-in form for somebody who opened an invitation. */
export function JoinIntro({ code }: { code: string }) {
  const s = useStore();
  const { info: i, again } = useLink(code);
  if (i === undefined) return <p className="mu">{s.tr('Opening the invitation…', 'بنفتح الدعوة…')}</p>;
  if (!i || i === 'error' || i.state !== 'open') return <><h1>{s.tr('Invitation', 'دعوة')}</h1><Problem info={i} again={again} /></>;
  const steps: [string, string][] = [
    i.kind === 'person' ? [`Sign in with the number ending in ${i.ends}.`, `ادخل بالرقم اللي آخره ${i.ends}.`] : ['Sign in with your mobile number and the code we send.', 'ادخل برقم موبايلك والكود اللي هنبعته.'],
    ['Fill in the passport, or pick the one you already have. Parents do this for children under 18.', 'املا الجواز، أو اختار اللي عندك. ولي الأمر بيعمل ده للي أقل من 18 سنة.'],
    i.kind === 'group' ? [`${i.name} approves the name.`, `${i.nameAr} بتوافق على الاسم.`] : ['Accept or decline.', 'اقبل أو ارفض.'],
  ];
  return <>
    <Who i={i} />
    <ol className="col" style={{ gap: 8, margin: 0, paddingInlineStart: 20 }}>{steps.map(([en, ar]) => <li key={en}>{s.tr(en, ar)}</li>)}</ol>
    <WhatTheySee i={i} />
  </>;
}

/** The same address once signed in: who joins, then ask, accept or decline. */
export function Join({ code }: { code?: string }) {
  const s = useStore();
  const { info: i, again } = useLink(code);
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState<null | 'self' | 'guardian'>(null);
  const [answered, setAnswered] = useState<null | 'yes' | 'no'>(null);
  const [sending, setSending] = useState(false);
  const m = activeMembership(s.db, s.session)!;
  const mine = controlledAthletes(s.db, m.accountId);
  const home = <button className="btn" onClick={() => go('/')}>{s.tr('Go to home', 'الرئيسية')}</button>;

  if (i === undefined) return <p className="mu">{s.tr('Opening the invitation…', 'بنفتح الدعوة…')}</p>;
  if (answered && i && i !== 'error') return <div className="col" style={{ maxWidth: 560 }} data-answered={answered}><h1>{answered === 'yes' ? s.tr('Done', 'تمام') : s.tr('Declined', 'اترفضت')}</h1>
    <p className="mu" style={{ margin: 0 }}>{answered === 'no' ? s.tr('Nothing was shared.', 'مفيش حاجة اتشاركت.') : i.clinic ? s.tr(`${i.from} can now open a treatment file. You can end this under Who has access.`, `${i.from} يقدر دلوقتي يفتح ملف علاج. وتقدر تنهي ده من صفحة مين يشوف.`) : s.tr(`You are on the list of ${i.name}.`, `إنتو دلوقتي في قائمة ${i.nameAr}.`)}</p>
    <div className="row wrap">{home}{answered === 'yes' && <a className="btn pri" href="#/access">{s.tr('Who has access', 'مين يشوف')}</a>}</div></div>;
  if (!i || i === 'error' || i.state !== 'open') return <div className="col" style={{ maxWidth: 560 }}><h1>{s.tr('Invitation', 'دعوة')}</h1><Problem info={i} again={again} /><div className="row">{home}</div></div>;
  if (i.kind === 'person' && !i.yours) return <div className="col" style={{ maxWidth: 560 }}><Who i={i} />
    <div className="banner ac" data-link="other">{s.tr(`This private invitation is for the number ending in ${i.ends}. Sign in with that number to answer it.`, `الدعوة الخاصة دي للرقم اللي آخره ${i.ends}. ادخل بالرقم ده علشان ترد عليها.`)}</div>
    <div className="row wrap">{home}<button className="btn ghost" onClick={() => s.signOut()}>{s.tr('Sign out', 'خروج')}</button></div></div>;
  if (i.forAthlete) return <div className="col" style={{ maxWidth: 560 }}><Who i={i} /><div className="row"><button className="btn pri" onClick={() => go('/inbox')}>{s.tr('Answer it in your inbox', 'رد عليها من الوارد')}</button></div></div>;

  // Signed in for work: joining is done from the person's own space.
  if (m.role !== 'athlete' && m.role !== 'guardian') {
    const office = m.workspaceId === i.workspaceId;
    return <div className="col" style={{ maxWidth: 560 }} data-own-space><Who i={i} />
      <p className="mu" style={{ margin: 0 }}>{s.tr(`You are signed in as ${ROLE_LABEL[m.role][0].toLowerCase()}. Athletes and parents join from their own space. Who is joining?`, `إنت داخل بدور ${ROLE_LABEL[m.role][1]}. الرياضيين وأولياء الأمور بينضموا من مساحتهم الخاصة. مين اللي هينضم؟`)}</p>
      <div className="row wrap"><button className="btn pri" onClick={() => void s.openOwnSpace('self')}>{s.tr('Me', 'أنا')}</button><button className="btn pri" onClick={() => void s.openOwnSpace('guardian')}>{s.tr('My child', 'ابني أو بنتي')}</button>{office && m.role !== 'coach' ? <button className="btn" onClick={() => go('/invites')}>{s.tr('Back to Invitations', 'رجوع للدعوات')}</button> : home}</div></div>;
  }

  if (adding) return <Onboard key={adding} who={adding} onCancel={() => setAdding(null)} onMade={(id) => { setPicked([...picked, id]); setAdding(null); }} />;

  const member = (a: Athlete) => !i.clinic && s.db.affiliations.some((x) => x.athleteId === a.id && x.workspaceId === i.workspaceId && x.status === 'accepted');
  const waiting = (a: Athlete) => s.db.joinRequests.find((x) => x.athleteId === a.id && x.workspaceId === i.workspaceId && x.status === 'pending');
  const can = mine.filter((a) => !member(a) && !(i.kind === 'group' && waiting(a)));
  const on = picked.filter((id) => can.some((a) => a.id === id));
  const hasSelf = s.db.authorities.some((x) => x.controllerAccountId === m.accountId && x.relationship === 'self' && !x.revokedAt);
  const asked = i.kind === 'group' && mine.some(waiting);
  const send = async (yes: boolean) => {
    setSending(true);
    const ok = i.kind === 'group' ? await s.requestJoin(code!, on) : await s.respondLink(code!, yes ? on : [], yes);
    setSending(false);
    if (!ok) return;
    setPicked([]);
    if (i.kind === 'person') setAnswered(yes ? 'yes' : 'no');
  };
  return (
    <div className="col" style={{ maxWidth: 560 }} data-join={i.kind}>
      <Who i={i} />
      {asked && <div className="banner sp" data-asked><Icon n="check" s={16} /><div>{s.tr(`Sent. ${i.name} will look at the name, and we tell you here when they answer.`, `اتبعت. ${i.nameAr} هتراجع الاسم، وهنبلغك هنا لما يردوا.`)}</div></div>}
      {mine.length > 0 && <h3 style={{ margin: 0 }}>{can.length ? i.clinic ? s.tr('Who is this for?', 'ده لمين؟') : s.tr('Who is joining?', 'مين اللي هينضم؟') : s.tr('Your passports', 'جوازاتك')}</h3>}
      <div className="col" style={{ gap: 6 }}>{mine.map((a) => {
        const w = i.kind === 'group' ? waiting(a) : undefined;
        if (member(a) || w) return <div key={a.id} className="li"><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow">{aName(a, s.lang)}<div className="xs mu">{a.code}</div></div>{w ? <><Pill k="warn" dot>{s.tr('Waiting', 'مستني')}</Pill><button className="btn sm ghost" onClick={() => void s.withdrawJoin(w.id)}>{s.tr('Take back', 'اسحب الطلب')}</button></> : <Pill k="ok" dot>{s.tr('Already a member', 'عضو بالفعل')}</Pill>}</div>;
        return <label key={a.id} className={`chk ${on.includes(a.id) ? 'on' : ''}`}><input type="checkbox" checked={on.includes(a.id)} onChange={() => setPicked(on.includes(a.id) ? on.filter((x) => x !== a.id) : [...on, a.id])} /><div><b>{aName(a, s.lang)}</b> · {s.tr(`${age(a.dob)} years`, `${age(a.dob)} سنة`)}<div className="xs mu">{a.code}</div></div></label>;
      })}</div>
      {!mine.length && <p style={{ margin: 0 }}>{s.tr('First, fill in a passport. It takes about a minute.', 'الأول املا جواز. بياخد حوالي دقيقة.')}</p>}
      <div className="row wrap">
        <button className={`btn ${mine.length ? 'sm' : m.role === 'guardian' ? 'pri' : ''}`} onClick={() => setAdding('guardian')}><Icon n="plus" s={16} />{mine.length ? s.tr('Add a child', 'ضيف طفل') : s.tr('For my child', 'لابني أو بنتي')}</button>
        {!hasSelf && <button className={`btn ${mine.length ? 'sm' : m.role === 'athlete' ? 'pri' : ''}`} onClick={() => setAdding('self')}><Icon n="plus" s={16} />{mine.length ? s.tr('Add my own passport', 'ضيف جوازي أنا') : s.tr('For me', 'لنفسي')}</button>}
      </div>
      <WhatTheySee i={i} />
      <div className="row wrap">
        {can.length > 0 && <button className="btn pri" disabled={!on.length || sending} onClick={() => void send(true)}>{i.kind === 'group' ? s.tr('Ask to join', 'اطلب الانضمام') : s.tr('Accept', 'قبول')}{on.length > 1 ? ` (${on.length})` : ''}</button>}
        {i.kind === 'person' && <button className="btn" disabled={sending} onClick={() => void send(false)}>{s.tr('Decline', 'رفض')}</button>}
        {(asked || (!can.length && mine.length > 0)) && home}
      </div>
    </div>
  );
}

/** Private links that wait for this person's answer, for the home page and the inbox. */
export function OpenLinks() {
  const s = useStore();
  const me = s.db.accounts.find((x) => x.id === s.session?.accountId);
  const list = me ? openLinksFor(s.db, me) : [];
  return <>{list.map((i) => {
    const w = s.db.workspaces.find((x) => x.id === i.fromWorkspaceId), from = s.db.accounts.find((x) => x.id === i.fromAccountId);
    return <a key={i.id} className="card hi row" href={`#/join/${i.id}`} style={{ textDecoration: 'none' }} data-open-link={i.id}><Icon n="inbox" /><div className="grow"><b>{i.purpose === 'claim_passport' ? from?.name : s.tr(w?.name ?? '', w?.nameAr ?? w?.name ?? '')}</b><div className="xs mu">{s.tr('invites you. Open to answer.', 'بيدعوك. افتح علشان ترد.')} · {s.tr('until', 'لحد')} {fmtDate(i.expiresAt, s.lang)}</div></div><Icon n="arrow" s={16} /></a>;
  })}</>;
}

/** The clubs, academies and schools a passport is linked to, on the page about who has access. */
export function Organisations({ a }: { a: Athlete }) {
  const s = useStore();
  const [leave, setLeave] = useState('');
  const affs = s.db.affiliations.filter((x) => x.athleteId === a.id && x.status === 'accepted');
  const asks = s.db.joinRequests.filter((x) => x.athleteId === a.id && x.status === 'pending');
  const org = (id?: string) => { const w = s.db.workspaces.find((x) => x.id === id); return w ? s.tr(w.name, w.nameAr ?? w.name) : ''; };
  const going = affs.find((x) => x.id === leave);
  return (
    <div className="sec" data-organisations><h2>{s.tr('Clubs, academies and schools', 'النوادي والأكاديميات والمدارس')}</h2>
      <div className="card" style={{ padding: '4px 14px' }}>
        {affs.map((x) => <div key={x.id} className="li"><Icon n="team" /><div className="grow">{org(x.workspaceId)}<div className="xs mu">{[s.db.teams.find((t) => t.id === x.teamId)?.name, `${s.tr('since', 'من')} ${fmtDate(x.start, s.lang)}`].filter(Boolean).join(' · ')}</div></div><button className="btn sm danger" onClick={() => setLeave(x.id)}>{s.tr('Leave', 'اخرج')}</button></div>)}
        {asks.map((x) => <div key={x.id} className="li"><Icon n="team" /><div className="grow">{org(x.workspaceId)}<div className="xs mu">{s.tr('waiting for their approval since', 'مستني موافقتهم من')} {fmtDate(x.createdAt, s.lang)}</div></div><button className="btn sm" onClick={() => void s.withdrawJoin(x.id)}>{s.tr('Take back', 'اسحب الطلب')}</button></div>)}
        {!affs.length && !asks.length && <Empty>{s.tr('None yet. Open the link your club or academy shares to join.', 'مفيش لسه. افتح اللينك اللي النادي أو الأكاديمية بيشاركوه علشان تنضم.')}</Empty>}
      </div>
      <Modal open={!!going} onClose={() => setLeave('')} title={s.tr('Leave?', 'تخرج؟')}>
        <p>{s.tr(`${aName(a, s.lang)} comes off the list of ${org(going?.workspaceId)}, and any access their people have ends now. The passport and its results stay with you.`, `${aName(a, s.lang)} هيتشال من قائمة ${org(going?.workspaceId)}، وأي صلاحية عند ناسهم بتنتهي دلوقتي. الجواز ونتايجه بيفضلوا معاك.`)}</p>
        <div className="row wrap"><button className="btn ghost" onClick={() => setLeave('')}>{s.tr('Stay', 'خليك')}</button><button className="btn pri" onClick={async () => { const id = leave; setLeave(''); if (await s.endAffiliation(id)) s.say(s.tr('Done. Their access ended.', 'تم. صلاحيتهم انتهت.')); }}>{s.tr('Leave now', 'اخرج دلوقتي')}</button></div>
      </Modal>
    </div>
  );
}
