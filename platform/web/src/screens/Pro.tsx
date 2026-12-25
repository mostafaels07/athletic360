import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { activeMembership, canDo, grantIsLive, labTeam, liveGrantsFor, rosterFor, visibleRecords, ROLE_LABEL } from '../data/access';
import type { GrantAction, PassportRecord } from '../data/types';
import { METRICS, metric } from '../data/metrics';
import { ACTION_LABEL } from './Person';
import { ReportList } from './Common';
import { Activity, LabSide } from './People';
import { ReportProblem } from './Safety';
import { Av, Back, Delta, Empty, Icon, Modal, Pill, SourceTag, Visibility, aName, ageGroup, fmtDate, fmtTime, fmtVal, go, mLabel, sport, typeLabel } from '../ui/ui';

/* ---------------- Coach roster ---------------- */
export function Roster() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!;
  const roster = rosterFor(s.db, s.session);
  const teams = s.db.teams.filter((t) => t.workspaceId === ws.id && (t.coachAccountId === m.accountId || m.role !== 'coach'));
  const [q, setQ] = useState('');
  const shown = roster.filter((r) => `${r.athlete.firstName} ${r.athlete.lastName} ${r.athlete.code}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="col">
      <div className="row sb wrap"><div><div className="xs mu">{s.lang === 'ar' && ws.nameAr ? ws.nameAr : ws.name}</div><h1>{s.tr('Training roster', 'قائمة اللاعبين')}</h1></div></div>
      {teams.length > 0 && <div className="row wrap">{teams.map((t) => <Pill key={t.id}>{t.name} · {sport(t.sport, s.lang)}</Pill>)}</div>}
      <input className="in" placeholder={s.tr('Search by name or Athlete ID', 'دوّر بالاسم أو رقم الرياضي')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card" style={{ padding: '4px 14px' }}>
        {shown.map(({ athlete: a, grants }) => {
          const recs = visibleRecords(s.db, s.session, a.id);
          const lastTest = recs.find((r) => r.type === 'test_result');
          return (
            <a key={a.id} className="li click" href={`#/athlete/${a.id}`}>
              <Av name={`${a.firstName} ${a.lastName}`} />
              <div className="grow"><div>{aName(a, s.lang)}</div><div className="xs mu">{a.code} · {ageGroup(a.dob)} · {a.sports.map((x) => sport(x, s.lang)).join(', ')}</div></div>
              <div className="col" style={{ gap: 4, alignItems: 'flex-end' }}>
                {grants.length ? <Pill k="ok" dot>{recs.length} {s.tr('shared items', 'عناصر مشاركة')}</Pill> : <Pill>{s.tr('Nothing shared', 'مفيش مشاركة')}</Pill>}
                {lastTest && <span className="xs mu">{s.tr('Last test', 'آخر اختبار')} {fmtDate(lastTest.date, s.lang, false)}</span>}
              </div>
            </a>
          );
        })}
        {!shown.length && <Empty>{s.tr('No athletes yet. Ask an athlete to share, or request access from their profile.', 'مفيش لاعبين لسه. اطلب من اللاعب يشارك، أو اطلب صلاحية من ملفه.')}</Empty>}
      </div>
      <p className="xs mu">{s.tr('You see an athlete’s name when they are in your squad or share with you. Results appear only for the items you were given access to.', 'بتشوف اسم اللاعب لما يكون في فريقك أو يشاركك. النتايج بتظهر بس للعناصر اللي خدت صلاحية عليها.')}</p>
    </div>
  );
}

/* ---------------- Professional view of one athlete ---------------- */
export function AthleteView({ id }: { id?: string }) {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const a = s.db.athletes.find((x) => x.id === id);
  const [req, setReq] = useState(false);
  const [write, setWrite] = useState<null | 'goal' | 'training_note' | 'progress_update'>(null);
  const [epOpen, setEpOpen] = useState(false);
  const { openAthlete } = s;
  useEffect(() => { if (a) openAthlete(a.id); }, [a?.id, openAthlete]);
  if (!a) return <Empty>{s.tr('Athlete not found.', 'اللاعب مش موجود.')}</Empty>;
  const lab = labTeam(s.db, s.session); // sees everything without asking, and gives access
  const inRoster = lab || rosterFor(s.db, s.session).some((r) => r.athlete.id === a.id);
  if (!inRoster) return <div className="col"><Back to="/" /><div className="banner ac"><Icon n="lock" />{s.tr('This athlete is not linked to your workspace.', 'اللاعب ده مش مربوط بمساحة العمل بتاعتك.')}</div></div>;
  const recs = visibleRecords(s.db, s.session, a.id);
  const grants = liveGrantsFor(s.db, s.session, a.id);
  const summaries = recs.filter((r) => r.type === 'summary');
  const pending = s.db.grants.filter((g) => g.athleteId === a.id && g.recipientAccountId === m.accountId && g.recipientWorkspaceId === m.workspaceId && g.status === 'pending');
  const eps = s.db.episodes.filter((e) => e.athleteId === a.id && (lab || e.workspaceId === m.workspaceId));
  const tests = recs.filter((r) => r.type === 'test_result').sort((x, y) => (x.date < y.date ? -1 : 1));
  const last = tests[tests.length - 1], prev = tests[tests.length - 2];
  const can = (x: GrantAction) => !!canDo(s.db, s.session, a.id, x);
  const back = lab ? '/people' : '/';

  return (
    <div className="col">
      <Back to={back} />
      <div className="row wrap top">
        <Av name={`${a.firstName} ${a.lastName}`} lg />
        <div className="grow"><div className="xs mu">{a.code} · {ageGroup(a.dob)} · {a.sports.map((x) => sport(x, s.lang)).join(', ')}</div><h1>{aName(a, s.lang)}</h1></div>
        <div className="row wrap">
          {!lab && <button className="btn" onClick={() => setReq(true)}><Icon n="share" s={16} />{s.tr('Request access', 'اطلب صلاحية')}</button>}
          {lab && last && <a className="btn" href={`#/report/${a.id}`}><Icon n="doc" s={16} />{s.tr('Report', 'التقرير')}</a>}
          {can('write_goal') && <button className="btn" onClick={() => setWrite('goal')}><Icon n="target" s={16} />{s.tr('Add goal', 'ضيف هدف')}</button>}
          {can('write_training_note') && <button className="btn" onClick={() => setWrite('training_note')}><Icon n="doc" s={16} />{s.tr('Training note', 'ملاحظة تدريب')}</button>}
          {can('write_training_note') && <button className="btn" onClick={() => setWrite('progress_update')}><Icon n="arrow" s={16} />{s.tr('Publish update', 'انشر تحديث')}</button>}
          {m.role === 'clinician' && can('write_episode') && <button className="btn pri" onClick={() => setEpOpen(true)}><Icon n="plus" s={16} />{s.tr('Open episode', 'افتح حلقة علاجية')}</button>}
        </div>
      </div>

      {lab ? <LabSide a={a} /> : <div className="card">
        <h3>{s.tr('Your access', 'صلاحيتك')}</h3>
        {grants.length ? grants.map((g) => (
          <div key={g.id} className="sm" style={{ marginBottom: 6 }}><Pill k="ok" dot>{s.tr('Active', 'سارية')}</Pill> {g.purpose} · {g.actions.map((x) => s.tr(...ACTION_LABEL[x])).join(', ')} · {s.tr('until', 'لحد')} {fmtDate(g.expiry, s.lang)}</div>
        )) : <p className="sm mu" style={{ margin: 0 }}>{s.tr('No active access. Request the items you need; the athlete, the guardian or the lab team decides.', 'مفيش صلاحية سارية. اطلب العناصر اللي محتاجها، والرياضي أو ولي الأمر أو فريق المعمل هو اللي بيقرر.')}</p>}
        {pending.map((g) => <div key={g.id} className="sm"><Pill k="warn" dot>{s.tr('Pending', 'في الانتظار')}</Pill> {g.purpose}</div>)}
      </div>}

      {m.role === 'coach' && (
        <div className="card">
          <h3>{s.tr('Released summary', 'الملخص المنشور')}</h3>
          {summaries.length ? summaries.map((r) => <div key={r.id}><div className="xs mu">{r.label} · {fmtDate(r.date, s.lang)} · {s.db.accounts.find((x) => x.id === r.authorAccountId)?.name}</div><p style={{ marginBottom: 0 }}>{r.text}</p></div>) : <p className="mu" style={{ margin: 0 }}><b>{s.tr('No summary shared.', 'مفيش ملخص متشارك.')}</b> {s.tr('Do not assume clearance from a closed episode or a missing restriction.', 'متفترضش إن اللاعب جاهز لمجرد إن الحلقة العلاجية اتقفلت أو مفيش قيود مكتوبة.')}</p>}
        </div>
      )}

      {last && (
        <div className="card" style={{ padding: 6 }}>
          <div className="row sb" style={{ padding: '6px 6px 0' }}><h3>{lab ? s.tr('Latest test', 'آخر اختبار') : s.tr('Latest shared test', 'آخر اختبار متشارك')} · {last.label}</h3><span className="xs mu">{fmtDate(last.date, s.lang)}</span></div>
          <table className="tbl">
            <tbody>{last.values!.filter((v) => !v.side).map((v) => { const mm = metric(v.metric); const pv = prev?.values?.find((x) => x.metric === v.metric && !x.side); return (
              <tr key={v.metric}><td>{mLabel(v.metric, s.lang)}</td><td><span className="num" style={{ fontSize: 19 }}>{fmtVal(v.metric, v.value)}</span> <span className="xs mu">{mm.unit}</span></td><td>{pv && <Delta from={pv.value} to={v.value} better={mm.better} unit={mm.unit} k={v.metric} />}</td></tr>
            ); })}</tbody>
          </table>
        </div>
      )}

      {eps.length > 0 && (
        <div className="card">
          <h3>{s.tr('Care episodes', 'الحلقات العلاجية')}</h3>
          {eps.map((e) => <a key={e.id} className="li click" href={`#/episode/${e.id}`}><span className="num" style={{ width: 30 }}>{e.label}</span><div className="grow"><div>{e.title}</div><div className="xs mu">{fmtDate(e.openedAt, s.lang)}{e.closedAt ? ` → ${fmtDate(e.closedAt, s.lang)}` : ''}</div></div><Pill k={e.status === 'open' ? 'ok' : undefined}>{e.status}</Pill></a>)}
        </div>
      )}

      {lab && <ReportList a={a} />}

      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{lab ? s.tr('Everything in the passport', 'كل اللي في الجواز') : s.tr('Items you can open', 'العناصر اللي تقدر تفتحها')}</h3>
        {recs.map((r) => <RecordRow key={r.id} r={r} />)}
        {!recs.length && <Empty>{lab ? s.tr('Nothing here yet.', 'مفيش حاجة هنا لسه.') : s.tr('Nothing shared with you.', 'مفيش حاجة متشاركة معاك.')}</Empty>}
      </div>
      {lab && <div className="card" style={{ padding: '4px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('Access history', 'سجل الوصول')}</h3><Activity events={s.db.audit.filter((e) => e.athleteId === a.id)} /></div>}

      <RequestModal open={req} onClose={() => setReq(false)} athleteId={a.id} />
      <WriteModal kind={write} onClose={() => setWrite(null)} athleteId={a.id} />
      <EpisodeModal open={epOpen} onClose={() => setEpOpen(false)} athleteId={a.id} />
    </div>
  );
}

function RecordRow({ r }: { r: PassportRecord }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="li click" style={{ width: '100%', background: 'transparent', border: 0, borderBottom: '1px solid var(--ln)', textAlign: 'start' }} onClick={() => { setOpen(true); s.log({ action: 'view', targetType: 'record', targetId: r.id, athleteId: r.athleteId }); }}>
        <span className="num" style={{ width: 34, fontSize: 18 }}>{r.label}</span>
        <div className="grow"><div>{r.title}</div><div className="xs mu">{typeLabel(r.type, s.tr)} · {fmtDate(r.date, s.lang)}</div></div>
        <SourceTag r={r} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`${r.label} · ${r.title}`}>
        <div className="row wrap" style={{ marginBottom: 10 }}><SourceTag r={r} /><Visibility r={r} /></div>
        {r.text && <p style={{ whiteSpace: 'pre-wrap' }}>{r.text}</p>}
        {r.values && <table className="tbl"><tbody>{r.values.map((v, i) => <tr key={i}><td>{mLabel(v.metric, s.lang)}{v.side ? ` (${v.side})` : ''}</td><td className="num" style={{ fontSize: 18 }}>{fmtVal(v.metric, v.value)} <span className="xs mu">{metric(v.metric).unit}</span></td></tr>)}</tbody></table>}
        {r.visibility === 'private' && r.authorAccountId === s.session?.accountId && <button className="btn pri" style={{ marginTop: 12 }} onClick={() => { s.publishRecord(r.id); setOpen(false); s.say(s.tr('Published to the athlete.', 'اتنشر للرياضي.')); }}>{s.tr('Publish to the athlete', 'انشر للرياضي')}</button>}
        <p className="xs mu">{s.tr('This view is logged in the athlete’s access history.', 'المشاهدة دي بتتسجل في سجل الوصول بتاع الرياضي.')}</p>
        <ReportProblem type="record" id={r.id} from={r.authorAccountId} block={r.source !== 'lab'} />
      </Modal>
    </>
  );
}

function RequestModal({ open, onClose, athleteId }: { open: boolean; onClose(): void; athleteId: string }) {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const [types, setTypes] = useState<PassportRecord['type'][]>([]);
  const [acts, setActs] = useState<GrantAction[]>(['read']);
  const [weeks, setWeeks] = useState(8);
  const [purpose, setPurpose] = useState('');
  const [note, setNote] = useState('');
  // Before access the professional cannot see which items exist, so they ask by kind of record.
  const kinds: [PassportRecord['type'], string, string][] = [
    ['test_result', 'Lab test results', 'نتايج اختبارات المعمل'],
    ['report', 'Assessment reports', 'تقارير التقييم'],
    ['summary', 'Released summaries from clinicians', 'ملخصات منشورة من الأخصائيين'],
    ['progress_update', 'Progress updates from other coaches', 'تحديثات تقدم من مدربين تانيين'],
  ];
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const opts: GrantAction[] = m.role === 'clinician' ? ['write_episode'] : ['write_goal', 'write_training_note'];
  return (
    <Modal open={open} onClose={onClose} title={s.tr('Request access', 'اطلب صلاحية')}>
      <div className="col">
        <div className="xs mu">{s.tr('Ask only for what you need. The athlete or guardian picks the exact items and can shorten the dates.', 'اطلب اللي محتاجه بس. الرياضي أو ولي الأمر بيختار العناصر بالظبط ويقدر يقصّر المدة.')}</div>
        <div className="col" style={{ gap: 6 }}>
          {kinds.map(([k, en, ar]) => <label key={k} className={`chk ${types.includes(k) ? 'on' : ''}`}><input type="checkbox" checked={types.includes(k)} onChange={() => setTypes(toggle(types, k))} /><div>{s.tr(en, ar)}</div></label>)}
        </div>
        {opts.map((x) => <label key={x} className={`chk ${acts.includes(x) ? 'on' : ''}`}><input type="checkbox" checked={acts.includes(x)} onChange={() => setActs(toggle(acts, x))} /><div>{s.tr('Also', 'وكمان')} {s.tr(...ACTION_LABEL[x])}</div></label>)}
        <div className="seg">{[4, 8, 12].map((w) => <button key={w} className={weeks === w ? 'on' : ''} onClick={() => setWeeks(w)}>{w} {s.tr('weeks', 'أسبوع')}</button>)}</div>
        <label className="f">{s.tr('Purpose', 'الغرض')}<input className="in" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></label>
        <label className="f">{s.tr('Message', 'رسالة')}<textarea className="in" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button className="btn pri" disabled={!types.length || !purpose} onClick={() => { s.requestAccess({ athleteId, types, actions: acts, purpose, weeks, note }); onClose(); s.say(s.tr('Request sent. You will be notified when they decide.', 'الطلب اتبعت. هيوصلك إشعار لما يقرروا.')); }}>{s.tr('Send request', 'ابعت الطلب')}</button>
      </div>
    </Modal>
  );
}

function WriteModal({ kind, onClose, athleteId }: { kind: null | 'goal' | 'training_note' | 'progress_update'; onClose(): void; athleteId: string }) {
  const s = useStore();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [mk, setMk] = useState('cmj');
  const [val, setVal] = useState('');
  if (!kind) return null;
  const titles = { goal: ['Add a training goal', 'ضيف هدف تدريبي'], training_note: ['Private training note', 'ملاحظة تدريب خاصة'], progress_update: ['Publish a progress update', 'انشر تحديث للتقدم'] } as const;
  return (
    <Modal open onClose={onClose} title={s.tr(titles[kind][0], titles[kind][1])}>
      <div className="col">
        <label className="f">{s.tr('Title', 'العنوان')}<input className="in" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {kind === 'goal' ? (
          <div className="grid g2"><label className="f">{s.tr('Test', 'الاختبار')}<select className="in" value={mk} onChange={(e) => setMk(e.target.value)}>{METRICS.map((m) => <option key={m.key} value={m.key}>{s.lang === 'ar' ? m.ar : m.en}</option>)}</select></label><label className="f">{s.tr('Target', 'الهدف')} ({metric(mk).unit})<input className="in" value={val} onChange={(e) => setVal(e.target.value)} inputMode="decimal" /></label></div>
        ) : <label className="f">{s.tr('Text', 'النص')}<textarea className="in" value={text} onChange={(e) => setText(e.target.value)} /></label>}
        <div className="xs mu">{kind === 'training_note' ? s.tr('Not shown to the athlete. You and the Athlete 360° lab team see it.', 'مش بتظهر للرياضي. إنت وفريق معمل Athlete 360° بتشوفوها.') : s.tr('Appears on the athlete’s passport.', 'بتظهر في جواز الرياضي.')}</div>
        <button className="btn pri" disabled={!title} onClick={async () => { const r = await s.addRecord({ athleteId, type: kind, title, text: text || undefined, values: kind === 'goal' && val ? [{ metric: mk, value: +val }] : undefined }); if (r) { s.say(s.tr('Saved.', 'اتحفظ.')); onClose(); setTitle(''); setText(''); setVal(''); } }}>{s.tr('Save', 'حفظ')}</button>
      </div>
    </Modal>
  );
}

function EpisodeModal({ open, onClose, athleteId }: { open: boolean; onClose(): void; athleteId: string }) {
  const s = useStore();
  const [t, setT] = useState('');
  return (
    <Modal open={open} onClose={onClose} title={s.tr('Open a care episode', 'افتح حلقة علاجية')}>
      <div className="col">
        <label className="f">{s.tr('Episode title', 'عنوان الحلقة')}<input className="in" value={t} onChange={(e) => setT(e.target.value)} placeholder={s.tr('e.g. Right ankle sprain', 'مثلاً: التواء الكاحل اليمين')} /></label>
        <button className="btn pri" disabled={!t} onClick={() => { s.openEpisode(athleteId, t); onClose(); setT(''); }}>{s.tr('Open episode', 'افتح الحلقة')}</button>
      </div>
    </Modal>
  );
}

/** Shown in place of the name once a share has ended: the database then stops sending the athlete's identity. */
const noLongerShared = (s: ReturnType<typeof useStore>) => s.tr('Athlete no longer shared with you', 'رياضي مبقاش بيشاركك');

/* ---------------- Coach: outgoing requests ---------------- */
export function Requests() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const mine = s.db.grants.filter((g) => g.recipientAccountId === m.accountId && g.recipientWorkspaceId === m.workspaceId).sort((a, b) => (a.start < b.start ? 1 : -1));
  const st: Record<string, 'ok' | 'warn' | undefined> = { active: 'ok', pending: 'warn' };
  return (
    <div className="col">
      <h1>{s.tr('Access requests', 'طلبات الصلاحية')}</h1>
      <div className="card" style={{ padding: '4px 14px' }}>
        {mine.map((g) => { const a = s.db.athletes.find((x) => x.id === g.athleteId); const status = g.status === 'active' && !grantIsLive(g) ? 'expired' : g.status; return (
          <a key={g.id} className={a ? 'li click' : 'li'} href={a ? `#/athlete/${a.id}` : undefined}>{a ? <Av name={`${a.firstName} ${a.lastName}`} /> : <Icon n="lock" />}<div className="grow"><div>{a ? aName(a, s.lang) : noLongerShared(s)} · {g.purpose}</div><div className="xs mu">{g.itemIds.length} {s.tr('items', 'عناصر')} · {fmtDate(g.start, s.lang)} → {fmtDate(g.expiry, s.lang)}</div></div><Pill k={st[status]} dot>{g.status === 'pending' && g.approvedBy ? s.tr('Offered to you', 'معروض عليك') : status}</Pill></a>
        ); })}
        {!mine.length && <Empty>{s.tr('No requests yet.', 'مفيش طلبات لسه.')}</Empty>}
      </div>
    </div>
  );
}

/* ---------------- Professional inbox: offers from athletes ---------------- */
export function ProInbox() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const offers = s.db.grants.filter((g) => g.recipientAccountId === m.accountId && g.status === 'pending' && g.approvedBy);
  const notes = s.db.notifications.filter((n) => n.accountId === m.accountId).slice(0, 12);
  return (
    <div className="col">
      <h1>{s.tr('Inbox', 'الوارد')}</h1>
      {offers.map((g) => { const a = s.db.athletes.find((x) => x.id === g.athleteId)!; const ws = s.db.workspaces.find((w) => w.id === g.recipientWorkspaceId)!; const wrongWs = g.recipientWorkspaceId !== m.workspaceId; const inv = s.db.invitations.find((i) => i.grantId === g.id); return (
        <div key={g.id} className="card hi col">
          <div className="row"><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow"><b>{aName(a, s.lang)}</b> {s.tr('wants to share with you', 'عايز يشاركك')}<div className="xs mu">{g.purpose} · {s.tr('for', 'لـ')} {ws.name}</div></div></div>
          <div className="row wrap">{g.itemIds.map((id) => { const r = s.db.records.find((x) => x.id === id); return r ? <Pill key={id}>{r.label} · {typeLabel(r.type, s.tr)}</Pill> : null; })}</div>
          <div className="xs mu">{g.actions.map((x) => s.tr(...ACTION_LABEL[x])).join(', ')} · {s.tr('until', 'لحد')} {fmtDate(g.expiry, s.lang)}</div>
          {wrongWs ? <div className="banner">{s.tr('Switch to', 'حوّل لـ')} {ws.name} {s.tr('to accept.', 'علشان تقبل.')}</div> : <button className="btn pri" onClick={() => { s.acceptOffer(g.id); s.say(s.tr('Accepted. The items are now in your roster.', 'اتقبل. العناصر بقت في قائمتك.')); }}>{s.tr('Accept', 'قبول')}</button>}
          {inv && <ReportProblem type="invitation" id={inv.id} from={inv.fromAccountId} />}
        </div>
      ); })}
      {!offers.length && <Empty>{s.tr('No offers waiting.', 'مفيش عروض مستنية.')}</Empty>}
      {notes.length > 0 && <div className="card" style={{ padding: '4px 14px' }}>{notes.map((n) => <div key={n.id} className="li"><Icon n="bell" /><div className="grow"><div className="sm">{s.lang === 'ar' ? n.textAr : n.text}</div><div className="xs mu">{fmtDate(n.at, s.lang)}</div></div></div>)}</div>}
    </div>
  );
}

/* ---------------- Clinician: patients ---------------- */
export function Patients() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const ws = s.db.workspaces.find((w) => w.id === m.workspaceId)!;
  const roster = rosterFor(s.db, s.session);
  const eps = s.db.episodes.filter((e) => e.workspaceId === ws.id && e.clinicianAccountId === m.accountId);
  const pendingInv = s.db.invitations.filter((i) => i.fromAccountId === m.accountId && i.purpose === 'claim_passport' && i.status === 'pending');
  return (
    <div className="col">
      <div className="row sb wrap"><div><div className="xs mu">{s.lang === 'ar' && ws.nameAr ? ws.nameAr : ws.name}</div><h1>{s.tr('Rehabilitation', 'التأهيل')}</h1></div><a className="btn pri" href="#/invite"><Icon n="plus" s={16} />{s.tr('Invite athlete', 'دعوة رياضي')}</a></div>
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Patients with a clinical grant', 'مرضى عندهم تصريح علاجي')}</h3>
        {roster.map(({ athlete: a, grants }) => (
          <a key={a.id} className="li click" href={`#/athlete/${a.id}`}><Av name={`${a.firstName} ${a.lastName}`} /><div className="grow"><div>{aName(a, s.lang)}</div><div className="xs mu">{a.code} · {grants.map((g) => g.purpose).join(', ')}</div></div><Pill k="ok" dot>{s.tr('until', 'لحد')} {fmtDate(grants[0]?.expiry, s.lang, false)}</Pill></a>
        ))}
        {!roster.length && <Empty>{s.tr('No active clinical grants.', 'مفيش تصاريح علاجية سارية.')}</Empty>}
      </div>
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('My episodes', 'حلقاتي العلاجية')}</h3>
        {eps.map((e) => { const a = s.db.athletes.find((x) => x.id === e.athleteId); return <a key={e.id} className="li click" href={`#/episode/${e.id}`}><span className="num" style={{ width: 30 }}>{e.label}</span><div className="grow"><div>{e.title}</div><div className="xs mu">{a ? aName(a, s.lang) : noLongerShared(s)} · {fmtDate(e.openedAt, s.lang)}</div></div><Pill k={e.status === 'open' ? 'ok' : undefined}>{e.status}</Pill></a>; })}
        {!eps.length && <Empty>{s.tr('No episodes yet.', 'مفيش حلقات لسه.')}</Empty>}
      </div>
      {pendingInv.length > 0 && <div className="card"><h3>{s.tr('Invitations sent', 'دعوات اتبعتت')}</h3>{pendingInv.map((i) => <div key={i.id} className="li"><Icon n="inbox" /><div className="grow"><div dir="ltr" style={{ textAlign: 'start' }}>{i.recipientContact}</div><div className="xs mu">{s.tr('expires', 'تنتهي')} {fmtDate(i.expiresAt, s.lang)}</div></div><Pill k="warn">{s.tr('pending', 'في الانتظار')}</Pill></div>)}</div>}
    </div>
  );
}

export function EpisodeView({ id }: { id?: string }) {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const e = s.db.episodes.find((x) => x.id === id);
  const [note, setNote] = useState('');
  const [sum, setSum] = useState('');
  const [closing, setClosing] = useState(false);
  if (!e) return <Empty>{s.tr('Episode not found.', 'الحلقة مش موجودة.')}</Empty>;
  // After the share ends the clinician keeps their own notes, but no longer gets the athlete's name.
  const a = s.db.athletes.find((x) => x.id === e.athleteId);
  const recs = visibleRecords(s.db, s.session, e.athleteId).filter((r) => r.episodeId === e.id);
  const notes = recs.filter((r) => r.type !== 'summary');
  const summaries = recs.filter((r) => r.type === 'summary');
  const mine = e.clinicianAccountId === m.accountId;
  const canWrite = !!canDo(s.db, s.session, e.athleteId, 'write_episode') && e.status === 'open';
  return (
    <div className="col">
      <Back to={labTeam(s.db, s.session) ? `/athlete/${e.athleteId}` : '/'} />
      <div className="row sb wrap"><div><div className="xs mu">{a ? `${aName(a, s.lang)} · ${a.code}` : noLongerShared(s)} · {e.label}</div><h1>{e.title}</h1></div><Pill k={e.status === 'open' ? 'ok' : undefined} dot>{e.status}</Pill></div>
      <div className="grid g2 st" style={{ alignItems: 'start' }}>
        <div className="col">
          <div className="card" style={{ padding: '4px 14px' }}>
            <h3 style={{ marginTop: 10 }}>{s.tr('Working notes and assessments', 'ملاحظات وتقييمات العمل')} <Pill k="warn">{s.tr('private', 'خاصة')}</Pill></h3>
            {notes.map((r) => <div key={r.id} className="li top"><span className="num" style={{ width: 30 }}>{r.label}</span><div className="grow"><div>{r.title} <span className="xs mu">v{r.version}</span></div><div className="sm mu">{r.text}</div>{r.values && <div className="xs">{r.values.map((v) => `${mLabel(v.metric, s.lang)} ${v.side ?? ''}: ${fmtVal(v.metric, v.value)} ${metric(v.metric).unit}`).join(' · ')}</div>}<div className="xs mu2">{fmtDate(r.date, s.lang)}</div></div></div>)}
            {!notes.length && <Empty>{s.tr('No notes.', 'مفيش ملاحظات.')}</Empty>}
          </div>
          <p className="xs mu" style={{ margin: 0 }}>{s.tr('The athlete does not see these. The clinician who wrote them and the Athlete 360° lab team do.', 'الرياضي مش بيشوف دي. الأخصائي اللي كتبها وفريق معمل Athlete 360° بيشوفوها.')}</p>
          {canWrite && <div className="card col"><label className="f">{s.tr('New private note', 'ملاحظة خاصة جديدة')}<textarea className="in" value={note} onChange={(ev) => setNote(ev.target.value)} /></label><button className="btn" disabled={!note} onClick={() => { s.addRecord({ athleteId: e.athleteId, type: 'clinical_note', title: s.tr('Session note', 'ملاحظة جلسة'), text: note, episodeId: e.id }); setNote(''); }}>{s.tr('Save note', 'احفظ الملاحظة')}</button></div>}
        </div>
        <div className="col">
          <div className="card">
            <h3>{s.tr('Summary for the athlete', 'ملخص للرياضي')}</h3>
            {summaries.map((r) => <div key={r.id} style={{ marginBottom: 10 }}><div className="row sb wrap"><b>{r.label} · {r.title}</b><Visibility r={r} /></div><p className="sm" style={{ marginBottom: 0 }}>{r.text}</p></div>)}
            {canWrite && <div className="col"><textarea className="in" placeholder={s.tr('Plain-language summary the athlete can share with a coach', 'ملخص بلغة بسيطة الرياضي يقدر يشاركه مع المدرب')} value={sum} onChange={(ev) => setSum(ev.target.value)} /><button className="btn pri" disabled={!sum} onClick={async () => { const r = await s.addRecord({ athleteId: e.athleteId, type: 'summary', title: s.tr('Return-to-training summary', 'ملخص العودة للتدريب'), text: sum, episodeId: e.id }); if (r) await s.publishRecord(r); setSum(''); s.say(s.tr('Summary released to the athlete. Your notes stay hidden from the athlete.', 'الملخص اتنشر للرياضي. ملاحظاتك مش بتظهر للرياضي.')); }}>{s.tr('Release summary', 'انشر الملخص')}</button></div>}
          </div>
          {mine && e.status === 'open' && <button className="btn" onClick={() => setClosing(true)}>{s.tr('Close episode', 'اقفل الحلقة')}</button>}
          <p className="xs mu">{s.tr('Closing an episode does not authorise anyone else. The athlete or the lab team decides who sees the summary.', 'قفل الحلقة مش بيدي صلاحية لحد تاني. الرياضي أو فريق المعمل هو اللي بيقرر مين يشوف الملخص.')}</p>
        </div>
      </div>
      <Modal open={closing} onClose={() => setClosing(false)} title={s.tr('Close this episode?', 'تقفل الحلقة دي؟')}>
        <p>{s.tr('You can also end your clinical access now. The athlete keeps the released summary and can share it with a coach.', 'تقدر كمان تنهي صلاحيتك العلاجية دلوقتي. الرياضي بيحتفظ بالملخص المنشور ويقدر يشاركه مع المدرب.')}</p>
        <div className="col"><button className="btn pri" onClick={() => { s.closeEpisode(e.id, true); setClosing(false); go('/'); }}>{s.tr('Close and end my access', 'اقفل وأنهي صلاحيتي')}</button><button className="btn" onClick={() => { s.closeEpisode(e.id, false); setClosing(false); }}>{s.tr('Close, keep access until it expires', 'اقفل، وسيب الصلاحية لحد ما تنتهي')}</button></div>
      </Modal>
    </div>
  );
}

export function InviteAthlete() {
  const s = useStore();
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  return (
    <div className="col" style={{ maxWidth: 560 }}>
      <h1>{s.tr('Invite an athlete', 'ادعي رياضي')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('We send a private, single-use link to the adult athlete or the guardian. They find their existing passport or create one, then approve your clinical access. A pending invitation shows you nothing.', 'بنبعت لينك خاص يستخدم مرة واحدة للرياضي البالغ أو ولي الأمر. بيلاقي جوازه أو يعمل واحد، وبعدين يوافق على صلاحيتك العلاجية. الدعوة اللي لسه مستنية مش بتوريك أي حاجة.')}</p>
      <label className="f">{s.tr('Mobile of the adult athlete or guardian', 'موبايل الرياضي البالغ أو ولي الأمر')}<input className="in" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+20 1xx xxx xxxx" /></label>
      <label className="f">{s.tr('Message', 'رسالة')}<textarea className="in" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button className="btn pri" disabled={phone.replace(/\D/g, '').length < 9} onClick={async () => { const inv = await s.invite({ purpose: 'claim_passport', contact: phone, note }); setSent(inv); setPhone(''); setNote(''); }}>{s.tr('Send private link', 'ابعت لينك خاص')}</button>
      {sent && <div className="banner sp">{s.tr('Invitation sent. Code for the preview:', 'الدعوة اتبعتت. الكود للتجربة:')} <b dir="ltr">{sent}</b></div>}
    </div>
  );
}

/* ---------------- Rehab reception: logistics only ---------------- */
export function RehabSchedule() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const eps = s.db.episodes.filter((e) => e.workspaceId === m.workspaceId && e.status === 'open');
  const base = new Date(); base.setUTCHours(8, 0, 0, 0);
  const appts = eps.flatMap((e, i) => [0, 2, 4].map((d) => ({ id: `${e.id}_${d}`, e, at: new Date(base.getTime() + (d + 1) * 864e5 + i * 3600e3).toISOString() })));
  const clinicians = s.db.memberships.filter((x) => x.workspaceId === m.workspaceId && x.role === 'clinician' && x.status === 'active');
  return (
    <div className="col">
      <h1>{s.tr('Appointments', 'المواعيد')}</h1>
      <div className="banner"><Icon n="lock" s={16} />{s.tr('Reception sees names, times and clinicians only. Clinical records are visible to the treating clinician and the Athlete 360° lab team.', 'الاستقبال بيشوف الأسماء والمواعيد والأخصائيين بس. السجلات العلاجية بيشوفها الأخصائي المعالج وفريق معمل Athlete 360°.')}</div>
      <div className="card" style={{ padding: 6 }}>
        <table className="tbl cards">
          <thead><tr><th>{s.tr('When', 'إمتى')}</th><th>{s.tr('Athlete', 'الرياضي')}</th><th>{s.tr('Clinician', 'الأخصائي')}</th><th></th></tr></thead>
          <tbody>{appts.map((x) => { const a = s.db.athletes.find((y) => y.id === x.e.athleteId)!; return <tr key={x.id}><td>{fmtDate(x.at, s.lang, false)} · {fmtTime(x.at, s.lang)}</td><td data-l={s.tr('Athlete', 'الرياضي')}>{aName(a, s.lang)}</td><td data-l={s.tr('Clinician', 'الأخصائي')}>{s.db.accounts.find((y) => y.id === x.e.clinicianAccountId)?.name}</td><td><Pill k="ok">{s.tr('confirmed', 'مؤكد')}</Pill></td></tr>; })}</tbody>
        </table>
      </div>
      <div className="card"><h3>{s.tr('Treating clinicians', 'الأخصائيين المعالجين')}</h3>{clinicians.map((c) => <div key={c.id} className="li"><Av name={s.db.accounts.find((y) => y.id === c.accountId)?.name ?? ''} /><div className="grow">{s.db.accounts.find((y) => y.id === c.accountId)?.name}<div className="xs mu">{s.tr(...ROLE_LABEL[c.role])}</div></div></div>)}</div>
    </div>
  );
}
