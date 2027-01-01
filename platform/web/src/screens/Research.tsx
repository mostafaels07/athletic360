import { useState } from 'react';
import { useStore } from '../data/store';
import { activeMembership, studyOpen } from '../data/access';
import { metric } from '../data/metrics';
import { normalisePhone } from '../data/text';
import { Empty, Icon, Modal, Pill, Stat, aName, fmtDate, fmtShort, mLabel } from '../ui/ui';
import { StudyInfo } from './Study';

function useStudy() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const st = s.db.studies.find((x) => x.workspaceId === m.workspaceId)!;
  return { s, m, st, coordinator: m.role === 'coordinator' };
}

export function StudyHome() {
  const { s, st, coordinator } = useStudy();
  const en = s.db.enrollments.filter((e) => e.studyId === st.id);
  const active = en.filter((e) => e.status === 'enrolled');
  const obs = s.db.observations.filter((o) => en.some((e) => e.id === o.enrollmentId));
  const missing = obs.filter((o) => o.value === undefined).length;
  const uni = s.db.workspaces.find((w) => w.id === st.universityId);
  return (
    <div className="col">
      <div><div className="xs mu">{uni?.name} · {s.tr('Protocol', 'البروتوكول')} v{st.protocolVersion}</div><h1>{st.title}</h1></div>
      <div className="card"><div className="xs mu">{s.tr('Question', 'سؤال البحث')}</div><p style={{ margin: '4px 0 0' }}>{st.question}</p></div>
      <div className="grid g4">
        <Stat v={`${active.length}/${st.targetSample}`} l={s.tr('Enrolled / target', 'المسجلين / المستهدف')} />
        <Stat v={st.visits} l={s.tr('Visits per participant', 'زيارات لكل مشارك')} />
        <Stat v={obs.length - missing} l={s.tr('Values collected', 'قيم اتجمعت')} />
        <Stat v={missing} l={s.tr('Missing values', 'قيم ناقصة')} />
      </div>
      <div className="card">
        <dl className="kv">
          <dt>{s.tr('Status', 'الحالة')}</dt><dd><Pill k="ok" dot>{st.status}</Pill></dd>
          <dt>{s.tr('Approval period', 'فترة الموافقة')}</dt><dd>{fmtDate(st.approvalFrom, s.lang)} → {fmtDate(st.approvalTo, s.lang)}</dd>
          <dt>{s.tr('Approved variables', 'المتغيرات المعتمدة')}</dt><dd>{st.variables.map((v) => mLabel(v, s.lang)).join(', ')}</dd>
        </dl>
      </div>
      <StudyInfo st={st} edit={coordinator} />
      <div className="banner"><Icon n="lock" s={16} />{s.tr('This workspace holds coded study data only. Researchers cannot look up live passports or see who a participant code belongs to.', 'مساحة العمل دي فيها بيانات دراسة مُرمزة بس. الباحثين مش بيقدروا يدوروا في الجوازات أو يعرفوا كود المشارك ده لمين.')}</div>
    </div>
  );
}

export function Participants() {
  const { s, st, coordinator } = useStudy();
  const en = s.db.enrollments.filter((e) => e.studyId === st.id);
  const [reveal, setReveal] = useState(false);
  const [wd, setWd] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const who = (id: string) => { const l = s.db.identityLinks.find((x) => x.enrollmentId === id); const a = l && s.db.athletes.find((x) => x.id === l.athleteId); return a ? `${aName(a, s.lang)} · ${a.code}` : s.tr('External participant', 'مشارك من خارج المنصة'); };
  const st2: Record<string, 'ok' | 'warn' | 'ac' | undefined> = { enrolled: 'ok', invited: 'warn', withdrawn: 'ac' };
  return (
    <div className="col">
      <div className="row sb wrap"><h1>{s.tr('Participants', 'المشاركين')}</h1>{coordinator && <button className={`btn ${reveal ? 'pri' : ''}`} onClick={() => { if (!reveal) s.log({ action: 'view', targetType: 'identity_map', targetId: st.id, reason: 'Coordinator opened identity mapping' }); setReveal(!reveal); }}><Icon n="lock" s={16} />{reveal ? s.tr('Hide identities', 'اخفي الهويات') : s.tr('Show identities (logged)', 'اظهر الهويات (بيتسجل)')}</button>}</div>
      <div className="card" style={{ padding: 6 }}>
        <table className="tbl cards">
          <thead><tr><th>{s.tr('Code', 'الكود')}</th>{reveal && <th>{s.tr('Identity', 'الهوية')}</th>}<th>{s.tr('Consent', 'الموافقة')}</th><th>{s.tr('Status', 'الحالة')}</th><th></th></tr></thead>
          <tbody>{en.map((e) => <tr key={e.id}><td className="num" style={{ fontSize: 18 }}>{e.participantCode}</td>{reveal && <td data-l={s.tr('Identity', 'الهوية')} className="sm">{who(e.id)}</td>}<td data-l={s.tr('Consent', 'الموافقة')} className="sm">v{e.consentVersion}</td><td data-l={s.tr('Status', 'الحالة')}><Pill k={st2[e.status]} dot>{e.status}</Pill></td><td>{coordinator && e.status === 'enrolled' && <button className="btn sm ghost" onClick={() => setWd(e.id)}>{s.tr('Withdraw', 'انسحاب')}</button>}</td></tr>)}</tbody>
        </table>
      </div>
      {coordinator && (
        <div className="card col">
          <h3>{s.tr('Invite a participant privately', 'ادعي مشارك بشكل خاص')}</h3>
          {!studyOpen(st) && <div className="banner">{s.tr('Before you can invite people, write what they read before they join, and check the approval dates.', 'قبل ما تدعي حد، اكتب اللي هيقراه قبل ما يشارك، وراجع تواريخ الموافقة.')} <a href="#/">{s.tr('Open the study page', 'افتح صفحة الدراسة')}</a></div>}
          <label className="f">{s.tr('Mobile of the adult or guardian', 'موبايل الشخص البالغ أو ولي الأمر')}<input className="in" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <button className="btn pri" disabled={!normalisePhone(phone) || !studyOpen(st)} onClick={async () => { if (await s.invite({ purpose: 'study', contact: phone, note: st.title })) { setPhone(''); s.say(s.tr('Invitation sent. They read about the study and decide in their own account.', 'الدعوة اتبعتت. هيقروا عن الدراسة ويقرروا من حسابهم.')); } }}>{s.tr('Send invitation', 'ابعت الدعوة')}</button>
        </div>
      )}
      <Modal open={!!wd} onClose={() => setWd(null)} title={s.tr('Record a withdrawal?', 'تسجل انسحاب؟')}>
        <p>{s.tr('New collection stops at once. Data already collected follows the study’s approved withdrawal process.', 'جمع البيانات الجديدة بيقف فوراً. البيانات اللي اتجمعت بتمشي حسب إجراء الانسحاب المعتمد في الدراسة.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setWd(null)}>{s.tr('Cancel', 'إلغاء')}</button><button className="btn pri" onClick={() => { s.withdrawParticipant(wd!); setWd(null); }}>{s.tr('Record withdrawal', 'سجل الانسحاب')}</button></div>
      </Modal>
    </div>
  );
}

export function Data() {
  const { s, st } = useStudy();
  const en = s.db.enrollments.filter((e) => e.studyId === st.id && e.status !== 'invited');
  const [visit, setVisit] = useState(1);
  const [edit, setEdit] = useState<{ enr: string; metric: string } | null>(null);
  const [val, setVal] = useState('');
  const get = (enr: string, m: string) => s.db.observations.find((o) => o.enrollmentId === enr && o.visit === visit && o.metric === m);
  const total = en.length * st.variables.length;
  const filled = en.reduce((n, e) => n + st.variables.filter((v) => get(e.id, v)?.value !== undefined).length, 0);
  return (
    <div className="col">
      <div className="row sb wrap"><h1>{s.tr('Data collection', 'جمع البيانات')}</h1><div className="seg">{Array.from({ length: st.visits }, (_, i) => i + 1).map((v) => <button key={v} className={visit === v ? 'on' : ''} onClick={() => setVisit(v)}>{s.tr('Visit', 'زيارة')} {v}</button>)}</div></div>
      <div className="row"><div className="bar grow"><i style={{ width: `${total ? (filled / total) * 100 : 0}%` }} /></div><span className="xs mu">{filled}/{total} {s.tr('complete', 'مكتمل')}</span></div>
      <div className="card" style={{ padding: 6 }}>
        <table className="tbl cards">
          <thead><tr><th>{s.tr('Code', 'الكود')}</th>{st.variables.map((v) => <th key={v}>{mLabel(v, s.lang)}<div className="xs">{metric(v).unit}</div></th>)}</tr></thead>
          <tbody>{en.map((e) => (
            <tr key={e.id} style={{ opacity: e.status === 'withdrawn' ? 0.45 : 1 }}>
              <td className="num" style={{ fontSize: 16 }}>{e.participantCode}{e.status === 'withdrawn' && <div className="xs mu">{s.tr('withdrawn', 'انسحب')}</div>}</td>
              {st.variables.map((v) => { const o = get(e.id, v); const miss = o && o.value === undefined; return (
                <td key={v} data-l={`${mLabel(v, s.lang)} (${metric(v).unit})`}>
                  {e.status === 'withdrawn' ? <span className="mu2">—</span> : (
                    <button className="btn sm ghost" style={{ minWidth: 64, borderColor: miss ? 'rgba(255,194,75,.5)' : undefined, color: miss ? 'var(--warn)' : undefined }} onClick={() => { setEdit({ enr: e.id, metric: v }); setVal(o?.value?.toString() ?? ''); }}>
                      {o?.value !== undefined ? <span className="num">{o.value}</span> : miss ? s.tr('missing', 'ناقص') : '+'}
                    </button>
                  )}
                </td>
              ); })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="xs mu">{s.tr('Only approved variables can be collected. Missing values are flagged for follow-up.', 'المتغيرات المعتمدة بس هي اللي ممكن تتجمع. القيم الناقصة بتتعلم علشان تتابع.')}</p>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit ? `${s.db.enrollments.find((e) => e.id === edit.enr)?.participantCode} · ${mLabel(edit.metric, s.lang)}` : ''}>
        <div className="col">
          <input className="in num" style={{ fontSize: 22 }} inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} autoFocus />
          <div className="row"><button className="btn" onClick={() => { s.recordObservation({ enrollmentId: edit!.enr, visit, metric: edit!.metric, value: undefined }); setEdit(null); }}>{s.tr('Mark missing', 'علّم ناقص')}</button><button className="btn pri" disabled={val === '' || isNaN(+val)} onClick={() => { s.recordObservation({ enrollmentId: edit!.enr, visit, metric: edit!.metric, value: +val }); setEdit(null); }}>{s.tr('Save', 'حفظ')}</button></div>
        </div>
      </Modal>
    </div>
  );
}

export function Export() {
  const { s, st } = useStudy();
  const en = s.db.enrollments.filter((e) => e.studyId === st.id && e.status === 'enrolled');
  const rows = en.flatMap((e) => s.db.observations.filter((o) => o.enrollmentId === e.id && st.variables.includes(o.metric)).map((o) => `${e.participantCode},${o.visit},${o.metric},${o.value ?? ''}`));
  const csv = ['participant_code,visit,variable,value', ...rows.slice(0, 12), rows.length > 12 ? `… ${rows.length - 12} more rows` : ''].filter(Boolean).join('\n');
  const reqs = s.db.audit.filter((a) => a.action === 'export' && a.targetId === st.id);
  return (
    <div className="col">
      <h1>{s.tr('Export', 'التصدير')}</h1>
      <p className="mu" style={{ margin: 0 }}>{s.tr('Exports contain participant codes and approved variables only. Each release is reviewed by the university and logged.', 'التصدير فيه أكواد المشاركين والمتغيرات المعتمدة بس. كل إصدار بيتراجع من الجامعة وبيتسجل.')}</p>
      <div className="code">{csv}</div>
      <button className="btn pri" onClick={() => { s.requestExport(st.id); s.say(s.tr('Export requested. The university reviews it before release.', 'التصدير اتطلب. الجامعة هتراجعه قبل الإصدار.')); }}><Icon n="upload" s={16} />{s.tr('Request coded export', 'اطلب تصدير مُرمز')}</button>
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Release log', 'سجل الإصدارات')}</h3>
        {reqs.map((r) => <div key={r.id} className="li"><Icon n="log" /><div className="grow"><div className="sm">{r.reason}</div><div className="xs mu">{fmtDate(r.at, s.lang)} · {s.db.accounts.find((a) => a.id === r.actorAccountId)?.name}</div></div><Pill k="warn">{s.tr('in review', 'تحت المراجعة')}</Pill></div>)}
        {!reqs.length && <Empty>{s.tr('No exports yet.', 'مفيش تصدير لسه.')}</Empty>}
      </div>
    </div>
  );
}

/* ---------------- University ---------------- */
export function Portfolio() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const studies = s.db.studies.filter((x) => x.universityId === m.workspaceId);
  return (
    <div className="col">
      <h1>{s.tr('Project portfolio', 'محفظة المشروعات')}</h1>
      <div className="banner"><Icon n="lock" s={16} />{s.tr('University membership alone cannot open a study dataset. Researchers switch into an approved study role.', 'عضوية الجامعة لوحدها مش بتفتح بيانات دراسة. الباحث لازم يحوّل لدور معتمد في الدراسة.')}</div>
      {studies.map((st) => {
        const en = s.db.enrollments.filter((e) => e.studyId === st.id);
        const obs = s.db.observations.filter((o) => en.some((e) => e.id === o.enrollmentId));
        const miss = obs.filter((o) => o.value === undefined).length;
        return (
          <div key={st.id} className="card">
            <div className="row sb wrap"><h3 style={{ margin: 0 }}>{st.title}</h3><Pill k="ok" dot>{st.status}</Pill></div>
            <div className="grid g4" style={{ marginTop: 12 }}>
              <Stat v={en.filter((e) => e.status === 'enrolled').length} l={s.tr('Enrolled', 'مسجلين')} />
              <Stat v={en.filter((e) => e.status === 'withdrawn').length} l={s.tr('Withdrawn', 'منسحبين')} />
              <Stat v={obs.length ? `${Math.round(((obs.length - miss) / obs.length) * 100)}%` : '—'} l={s.tr('Data complete', 'اكتمال البيانات')} />
              <Stat v={fmtShort(st.approvalTo, s.lang)} l={s.tr('Approval ends', 'الموافقة تنتهي')} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Approvals() {
  const s = useStore();
  const m = activeMembership(s.db, s.session)!;
  const studies = s.db.studies.filter((x) => x.universityId === m.workspaceId);
  const exports = s.db.audit.filter((a) => a.action === 'export' && studies.some((st) => st.id === a.targetId));
  return (
    <div className="col">
      <h1>{s.tr('Approvals and releases', 'الموافقات والإصدارات')}</h1>
      {studies.map((st) => (
        <div key={st.id} className="card">
          <h3>{st.title}</h3>
          <dl className="kv"><dt>{s.tr('Protocol', 'البروتوكول')}</dt><dd>v{st.protocolVersion}</dd><dt>{s.tr('Approved', 'معتمد')}</dt><dd>{fmtDate(st.approvalFrom, s.lang)} → {fmtDate(st.approvalTo, s.lang)}</dd><dt>{s.tr('Permitted fields', 'الحقول المسموحة')}</dt><dd>{st.variables.map((v) => mLabel(v, s.lang)).join(', ')}</dd></dl>
          <div className="row wrap" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => s.setStudyStatus(st.id, 'closed')}>{s.tr('Close collection', 'اقفل جمع البيانات')}</button></div>
        </div>
      ))}
      <div className="card" style={{ padding: '4px 14px' }}>
        <h3 style={{ marginTop: 10 }}>{s.tr('Release requests', 'طلبات الإصدار')}</h3>
        {exports.map((x) => <div key={x.id} className="li"><Icon n="upload" /><div className="grow"><div className="sm">{s.db.accounts.find((a) => a.id === x.actorAccountId)?.name}: {x.reason}</div><div className="xs mu">{fmtDate(x.at, s.lang)}</div></div><button className="btn sm pri" onClick={() => { s.log({ action: 'approve', targetType: 'export', targetId: x.id, reason: 'Release approved and archived' }); s.say(s.tr('Release approved and archived.', 'الإصدار اتوافق عليه واتأرشف.')); }}>{s.tr('Approve release', 'وافق على الإصدار')}</button></div>)}
        {!exports.length && <Empty>{s.tr('No release requests.', 'مفيش طلبات إصدار.')}</Empty>}
      </div>
    </div>
  );
}

export function Equipment() {
  const s = useStore();
  const rows = [
    { d: 3, en: 'Force plate · lab session for study visit 2', ar: 'منصة القوة · جلسة معمل لزيارة الدراسة 2', h: '09:00–13:00' },
    { d: 10, en: 'Timing gates · field session', ar: 'بوابات التوقيت · جلسة ملعب', h: '15:00–18:00' },
    { d: 17, en: 'Balance platform · visit 2 make-up', ar: 'منصة التوازن · تعويض الزيارة 2', h: '10:00–12:00' },
  ];
  return (
    <div className="col">
      <h1>{s.tr('Equipment reservations', 'حجز الأجهزة')}</h1>
      <div className="card" style={{ padding: '4px 14px' }}>
        {rows.map((r, i) => { const at = new Date(Date.now() + r.d * 864e5).toISOString(); return <div key={i} className="li"><Icon n="cal" /><div className="grow"><div>{s.tr(r.en, r.ar)}</div><div className="xs mu">{fmtDate(at, s.lang)} · {r.h}</div></div><Pill k="ok">{s.tr('reserved', 'محجوز')}</Pill></div>; })}
      </div>
      <p className="xs mu">{s.tr('Lab time is reserved with Athlete 360° for each study visit.', 'وقت المعمل بيتحجز مع Athlete 360° لكل زيارة في الدراسة.')}</p>
    </div>
  );
}
