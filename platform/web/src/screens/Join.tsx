import { useState } from 'react';
import { useStore } from '../data/store';
import { openLinksFor } from '../data/invites';
import type { Athlete } from '../data/types';
import { Empty, Icon, Modal, aName, fmtDate } from '../ui/ui';
import { Dial } from '../ui/Dial';
import { useBrand } from './Brand';

// Invitations as they show inside the app. The page that a link opens is Welcome.tsx.

/** Private links that wait for this person's answer, for the home page and the inbox. */
export function OpenLinks() {
  const s = useStore();
  const me = s.db.accounts.find((x) => x.id === s.session?.accountId);
  const list = me ? openLinksFor(s.db, me) : [];
  return <>{list.map((i) => {
    const w = s.db.workspaces.find((x) => x.id === i.fromWorkspaceId), from = s.db.accounts.find((x) => x.id === i.fromAccountId);
    return <a key={i.id} className="card hi row" href={`#/join/${i.id}`} style={{ textDecoration: 'none' }} data-open-link={i.id}><Icon n="inbox" /><div className="grow"><b>{i.purpose === 'claim_passport' ? from?.name : s.tr(w?.name ?? '', w?.nameAr ?? w?.name ?? '')}</b><div className="xs mu">{i.purpose === 'staff' ? s.tr('wants you on the team. Open to answer.', 'عايزينك في الفريق. افتح علشان ترد.') : s.tr('invites you. Open to answer.', 'بيدعوك. افتح علشان ترد.')} · {s.tr('until', 'لحد')} {fmtDate(i.expiresAt, s.lang)}</div></div><Icon n="arrow" s={16} /></a>;
  })}</>;
}

/** An organisation that still has to say yes, with its dial at three quarters. Opens the page the person asked from. */
function AskedOne({ linkId, workspaceId, a }: { linkId: string; workspaceId: string; a: Athlete }) {
  const s = useStore(), brand = useBrand(workspaceId);
  const w = s.db.workspaces.find((x) => x.id === workspaceId), name = s.tr(w?.name ?? '', w?.nameAr ?? w?.name ?? '');
  return <a className="card row" href={`#/join/${linkId}`} style={{ textDecoration: 'none' }} data-asked-card={linkId}><Dial name={name} brand={brand ?? undefined} turn={270} small wait label="" />
    <div className="grow"><b>{name}</b><div className="sm mu">{s.tr(`has the name of ${aName(a, s.lang)}. We tell you when they say yes.`, `وصلها اسم ${aName(a, s.lang)}. هنبلغك أول ما يوافقوا.`)}</div></div><Icon n="arrow" s={16} /></a>;
}
export function Asked({ a }: { a: Athlete }) {
  const s = useStore();
  return <>{s.db.joinRequests.filter((j) => j.athleteId === a.id && j.status === 'pending').map((j) => <AskedOne key={j.id} linkId={j.linkId} workspaceId={j.workspaceId} a={a} />)}</>;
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
