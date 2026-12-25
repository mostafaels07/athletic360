import { useState } from 'react';
import { useStore } from '../data/store';
import { controlledAthletes, isMinor, STUDY_PARTS, studyOpen, studyTextOk } from '../data/access';
import type { Athlete, Invitation, Study, StudyPart, StudyText } from '../data/types';
import { Av, Icon, Modal, Pill, aName, fmtDate, mLabel } from '../ui/ui';
import { ReportProblem } from './Safety';

// Taking part in a study: what people read first, their answer, and leaving again. Apple's guideline 5.1.3 lists what
// has to be told; Google asks for the same agreement and for an ethics committee's approval.
const PART: Record<StudyPart, [string, string, string, string]> = {
  purpose: ['What it is about', 'الدراسة عن إيه', 'What you want to find out, and over how long', 'عايزين تعرفوا إيه، وعلى مدار قد إيه'],
  steps: ['What happens', 'إيه اللي بيحصل', 'What people do, how often, and how long each visit takes', 'المشارك بيعمل إيه، وكام مرة، وكل زيارة قد إيه'],
  risks: ['Risks and discomfort', 'المخاطر والتعب', 'What can go wrong or feel unpleasant', 'إيه اللي ممكن يحصل أو يضايق'],
  benefits: ['What you get from it', 'هتستفيد إيه', 'For the person, and for others', 'للمشارك، ولغيره'],
  privacy: ['Who gets the data', 'مين بياخد البيانات', 'Who sees what, who it is shared with, and how long it is kept', 'مين بيشوف إيه، وبتتشارك مع مين، وبتتحفظ قد إيه'],
  contact: ['Who to ask', 'تسأل مين', 'Name, and a phone number or email', 'الاسم، ورقم موبايل أو إيميل'],
  ethics: ['Approved by', 'مين وافق عليها', 'Ethics committee, approval number and date', 'لجنة أخلاقيات البحث، ورقم الموافقة وتاريخها'],
};
const blank = Object.fromEntries(STUDY_PARTS.map((k) => [k, ''])) as StudyText;

function About({ st }: { st: Study }) {
  const s = useStore();
  const t = [st.info[s.lang], st.info.en, st.info.ar].find(studyTextOk);
  if (!t) return <div className="banner">{s.tr('Nothing to read yet, so nobody can join.', 'لسه مفيش حاجة تتقري، فمحدش يقدر ينضم.')}</div>;
  const line = (k: string, title: string, text: string) => <div key={k}><div className="xs mu">{title}</div><div className="sm" style={{ whiteSpace: 'pre-line' }}>{text}</div></div>;
  return (
    <div className="col" style={{ gap: 10 }} data-study-text>
      <div><b>{st.title}</b><div className="xs mu">{s.tr(`${st.visits} visits, until ${fmtDate(st.approvalTo, s.lang)}`, `${st.visits} زيارات، لحد ${fmtDate(st.approvalTo, s.lang)}`)} · {st.variables.map((v) => mLabel(v, s.lang)).join(s.tr(', ', '، '))} · {s.tr('version', 'نسخة')} {st.protocolVersion}</div></div>
      {STUDY_PARTS.map((k) => line(k, s.tr(PART[k][0], PART[k][1]), t[k]))}
      {line('lab', s.tr('Athlete 360° lab team', 'فريق معمل Athlete 360°'), s.tr('Our lab team runs the platform and can see who takes part and the numbers collected.', 'فريق المعمل بتاعنا بيشغّل المنصة ويقدر يشوف مين بيشارك والأرقام اللي بتتجمع.'))}
      {line('leave', s.tr('Leaving', 'الخروج'), s.tr('It is your choice, and saying no changes nothing for you. You can leave at any time under Account, Consents, without a reason. Nothing new is collected after that; the numbers already collected stay in the study under the code.', 'القرار ليك، ولو قلت لأ مفيش حاجة هتتغير بالنسبالك. تقدر تخرج في أي وقت من الحساب، الموافقات، من غير سبب. بعدها مش بيتجمع حاجة جديدة، والأرقام اللي اتجمعت بتفضل في الدراسة تحت الكود.'))}
    </div>
  );
}

/** Inbox: an invitation to a study. Parents decide for a child. */
export function StudyInvite({ i }: { i: Invitation }) {
  const s = useStore();
  const st = s.db.studies.find((x) => x.workspaceId === i.fromWorkspaceId);
  const from = s.db.accounts.find((x) => x.id === i.fromAccountId)?.name ?? '';
  const uni = s.db.workspaces.find((x) => x.id === st?.universityId);
  const takesPart = (a: Athlete) => s.db.identityLinks.some((l) => l.athleteId === a.id && s.db.enrollments.some((e) => e.id === l.enrollmentId && e.studyId === st?.id && (e.status === 'enrolled' || e.status === 'completed')));
  const people = controlledAthletes(s.db, s.session!.accountId).filter((a) => !takesPart(a));
  const [who, setWho] = useState('');
  const [yes, setYes] = useState(false);
  const a = people.find((x) => x.id === who) ?? (people.length === 1 ? people[0] : undefined);
  const name = aName(a, s.lang);
  return (
    <div className="card hi col" data-study-invite>
      <div className="row top"><Av name={from} /><div className="grow"><b>{from}</b><div className="xs mu">{(s.lang === 'ar' && uni?.nameAr) || uni?.name} · {fmtDate(i.createdAt, s.lang)} · {s.tr('expires', 'تنتهي')} {fmtDate(i.expiresAt, s.lang)}</div></div><Pill k="sp">{s.tr('Study', 'دراسة')}</Pill></div>
      {!st || !studyOpen(st) || i.expiresAt < new Date().toISOString() ? <div className="banner">{s.tr('This invitation is no longer open.', 'الدعوة دي مابقتش مفتوحة.')}</div>
        : !people.length ? <div className="banner">{s.tr('There is no passport left to join with.', 'مفيش جواز تاني يشارك.')}</div> : <>
          <About st={st} />
          {people.length > 1 && <label className="f">{s.tr('Who takes part?', 'مين اللي هيشارك؟')}<select className="in" value={who} onChange={(e) => { setWho(e.target.value); setYes(false); }}><option value="">{s.tr('Choose', 'اختار')}</option>{people.map((x) => <option key={x.id} value={x.id}>{aName(x, s.lang)}</option>)}</select></label>}
          {a && <label className={`chk ${yes ? 'on' : ''}`}><input type="checkbox" checked={yes} onChange={() => setYes(!yes)} />{isMinor(a) ? s.tr(`I have read this and agree that ${name} takes part. I asked ${name}, who wants to.`, a.sex === 'F' ? `قريت ده وموافق إن ${name} تشارك. وسألت ${name} ووافقت.` : `قريت ده وموافق إن ${name} يشارك. وسألت ${name} ووافق.`) : s.tr('I have read this and agree to take part.', 'قريت ده وموافق أشارك.')}</label>}
          <div className="row wrap"><button className="btn pri" disabled={!yes || !a} onClick={() => { s.respondStudy(i.id, a!.id, true); s.say(s.tr('Joined. You can leave at any time under Account, Consents.', 'تم. تقدر تخرج في أي وقت من الحساب، الموافقات.')); }}>{s.tr('Take part', 'هشارك')}</button><button className="btn" onClick={() => { s.respondStudy(i.id, '', false); s.say(s.tr('Declined. Nothing was shared.', 'اترفض. مفيش حاجة اتشاركت.')); }}>{s.tr('No, thanks', 'لأ، شكراً')}</button></div>
        </>}
      <ReportProblem type="invitation" id={i.id} from={i.fromAccountId} />
    </div>
  );
}

/** Consents: the studies this athlete takes part in. */
export function MyStudies({ a }: { a: Athlete }) {
  const s = useStore();
  const [read, setRead] = useState<string | null>(null);
  const [leave, setLeave] = useState<string | null>(null);
  const mine = s.db.identityLinks.filter((l) => l.athleteId === a.id).flatMap((l) => s.db.enrollments.filter((e) => e.id === l.enrollmentId && e.status !== 'invited'));
  return <>
    {mine.map((e) => { const st = s.db.studies.find((x) => x.id === e.studyId); return st && (
      <div key={e.id} className="card col" data-my-study>
        <div className="row sb wrap"><div className="grow" style={{ minWidth: 220 }}><div>{st.title}</div><div className="xs mu">{s.tr('Study', 'دراسة')} · {e.participantCode} · {s.tr('you agreed to version', 'وافقت على نسخة')} {e.consentVersion}{e.consentVersion !== st.protocolVersion ? s.tr(`, now ${st.protocolVersion}`, `، ودلوقتي ${st.protocolVersion}`) : ''}{e.status === 'withdrawn' ? ` · ${s.tr('left', 'خرجت')}` : ''}</div></div>
          <button className="btn sm ghost" onClick={() => setRead(read === e.id ? null : e.id)}>{s.tr('Read it', 'اقراها')}</button>{e.status === 'enrolled' && <button className="btn sm" onClick={() => setLeave(e.id)}>{s.tr('Leave', 'اخرج')}</button>}</div>
        {read === e.id && <About st={st} />}
      </div>
    ); })}
    <Modal open={!!leave} onClose={() => setLeave(null)} title={s.tr('Leave the study?', 'تخرج من الدراسة؟')}>
      <p>{s.tr('Nothing new is collected from now on. The numbers already collected stay in the study under the code.', 'مش هيتجمع أي حاجة جديدة من دلوقتي. الأرقام اللي اتجمعت بتفضل في الدراسة تحت الكود.')}</p>
      <div className="row"><button className="btn ghost" onClick={() => setLeave(null)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" onClick={() => { s.leaveStudy(leave!); setLeave(null); }}>{s.tr('Leave the study', 'اخرج من الدراسة')}</button></div>
    </Modal>
  </>;
}

/** Study page: what participants read. The coordinator writes it, in the language the app is set to. */
export function StudyInfo({ st, edit }: { st: Study; edit: boolean }) {
  const s = useStore();
  const [t, setT] = useState<StudyText | null>(null);
  const [v, setV] = useState(st.protocolVersion);
  const [show, setShow] = useState(false);
  const save = async () => { if (await s.saveStudyInfo(st.id, s.lang, t!, v.trim())) { setT(null); s.say(s.tr('Saved. If the text changed, change the Arabic one too.', 'اتحفظ. لو النص اتغير، غيّر الإنجليزي كمان.')); } };
  return (
    <div className="card col" data-study-info>
      <div className="row sb wrap"><h3 style={{ margin: 0 }}>{s.tr('What people read before they join', 'اللي الناس بتقراه قبل ما تشارك')}</h3><div className="row"><button className="btn sm ghost" onClick={() => setShow(!show)}>{show ? s.tr('Hide', 'اخفي') : s.tr('Show', 'اظهر')}</button>{edit && <button className="btn sm" onClick={() => { setT({ ...blank, ...st.info[s.lang] }); setV(st.protocolVersion); }}><Icon n="doc" s={14} />{s.tr('Write', 'اكتب')}</button>}</div></div>
      {show && <About st={st} />}
      <Modal open={!!t} onClose={() => setT(null)} title={s.tr('What people read, in English', 'اللي الناس بتقراه، بالعربي')}>
        <div className="col">
          <p className="sm mu" style={{ margin: 0 }}>{s.tr('Short and plain. Switch the app to Arabic to write the Arabic text.', 'قصير وبسيط. حوّل التطبيق للإنجليزي علشان تكتب النص الإنجليزي.')}</p>
          {t && STUDY_PARTS.map((k) => <label key={k} className="f">{s.tr(PART[k][0], PART[k][1])}<textarea className="in" maxLength={3000} placeholder={s.tr(PART[k][2], PART[k][3])} value={t[k]} onChange={(e) => setT({ ...t, [k]: e.target.value })} /></label>)}
          <label className="f">{s.tr('Version of the protocol', 'نسخة البروتوكول')}<input className="in num" dir="ltr" maxLength={12} value={v} onChange={(e) => setV(e.target.value)} /></label>
          <button className="btn pri" disabled={!t || !studyTextOk(t) || !v.trim()} onClick={() => void save()}>{s.tr('Save', 'احفظ')}</button>
        </div>
      </Modal>
    </div>
  );
}
