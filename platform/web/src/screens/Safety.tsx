import { useState } from 'react';
import { useStore } from '../data/store';
import type { ContentReport } from '../data/types';
import { Av, Icon, Modal, fmtDate } from '../ui/ui';

// Report and block (Apple guideline 1.2, Google's policy on user-generated content).
type Reason = ContentReport['reason'];
const REASON: Record<Reason, [string, string]> = {
  wrong: ['It is wrong, or about someone else', 'غلط، أو عن حد تاني'],
  offensive: ['It is insulting or makes me uncomfortable', 'فيه إهانة أو مضايقة'],
  spam: ['I do not know this person, or it is unwanted', 'مش عارف الشخص ده، أو رسالة مزعجة'],
  other: ['Something else', 'حاجة تانية'],
};

/** On everything another person sent or wrote. Blocking is offered next to it, except for lab results. */
export function ReportProblem({ type, id, from, block = true }: { type: ContentReport['targetType']; id: string; from: string; block?: boolean }) {
  const s = useStore();
  const [step, setStep] = useState<'' | 'ask' | 'sent'>('');
  const [reason, setReason] = useState<Reason | ''>('');
  const [note, setNote] = useState('');
  if (from === s.session?.accountId) return null;
  const name = s.db.accounts.find((a) => a.id === from)?.name;
  const close = () => { setStep(''); setReason(''); setNote(''); };
  const send = async () => { if (await s.reportContent(type, id, reason as Reason, note)) setStep('sent'); };
  const stop = async () => { if (await s.setBlock(from, true)) { close(); s.say(s.tr('Blocked. They are not told. You can undo it in Account.', 'اتحظر، ومش هيتبلغ. تقدر ترجع فيها من صفحة الحساب.')); } };
  return (
    <>
      <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setStep('ask')}><Icon n="flag" s={14} />{s.tr('Report a problem', 'بلّغ عن مشكلة')}</button>
      <Modal open={!!step} onClose={close} title={s.tr('Report a problem', 'بلّغ عن مشكلة')}>
        <div className="col" data-report-problem>
          {step === 'ask' ? <>
            <p className="sm mu" style={{ margin: 0 }}>{s.tr('Athlete 360° reads it and decides. The person is not told who reported it.', 'Athlete 360° هيقرا البلاغ ويقرر. الشخص مش هيعرف مين بلّغ.')}</p>
            {(Object.keys(REASON) as Reason[]).map((k) => <label key={k} className={`chk ${reason === k ? 'on' : ''}`}><input type="radio" name="reason" checked={reason === k} onChange={() => setReason(k)} />{s.tr(...REASON[k])}</label>)}
            <label className="f">{s.tr('Anything to add? (optional)', 'حاجة تحب تضيفها؟ (اختياري)')}<textarea className="in" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <button className="btn pri" disabled={!reason} onClick={() => void send()}>{s.tr('Send report', 'ابعت البلاغ')}</button>
          </> : <p style={{ margin: 0 }}>{s.tr('Sent. We tell you here in the app when it has been checked.', 'اتبعت. هنبلغك هنا في التطبيق لما نراجعه.')}</p>}
          {block && name && from !== 'acc_deleted' && <>
            <div className="hr" style={{ margin: 0 }} />
            <p className="sm mu" style={{ margin: 0 }}>{s.tr(`If you block ${name}, they lose what you shared and can no longer send you anything.`, `لو حظرت ${name}، هيفقد اللي شاركته معاه ومش هيقدر يبعتلك حاجة تاني.`)}</p>
            <button className="btn danger" onClick={() => void stop()}><Icon n="ban" s={16} />{s.tr(`Block ${name}`, `احظر ${name}`)}</button>
          </>}
        </div>
      </Modal>
    </>
  );
}

/** Account: the people this person blocked. */
export function BlockedPeople() {
  const s = useStore();
  const list = s.db.accountBlocks.filter((b) => b.accountId === s.session!.accountId);
  if (!list.length) return null;
  return (
    <div className="card" style={{ padding: '4px 14px' }} data-blocked>
      <h3 style={{ marginTop: 10 }}>{s.tr('Blocked people', 'ناس حظرتهم')}</h3>
      {list.map((b) => { const name = s.db.accounts.find((a) => a.id === b.blockedAccountId)?.name ?? ''; return (
        <div key={b.id} className="li"><Av name={name} /><div className="grow">{name}<div className="xs mu">{fmtDate(b.createdAt, s.lang)}</div></div><button className="btn sm" onClick={() => void s.setBlock(b.blockedAccountId, false)}>{s.tr('Unblock', 'فك الحظر')}</button></div>
      ); })}
    </div>
  );
}

/** Team page, head office only: what people reported and nobody has decided on yet. */
export function OpenReports() {
  const s = useStore();
  const [drop, setDrop] = useState<string | null>(null);
  const open = s.db.contentReports.filter((r) => !r.closedAt).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  if (!open.length) return null;
  const name = (id: string) => s.db.accounts.find((a) => a.id === id)?.name ?? '';
  return (
    <div className="card hi" data-reports>
      <h3>{s.tr('Reports waiting for you', 'بلاغات مستنياك')} <span className="num mu">{open.length}</span></h3>
      {open.map((r) => (
        <div key={r.id} className="li"><div className="grow col" style={{ gap: 8 }}>
          <div className="sm">{s.tr('Written by', 'كتبه')} <b>{name(r.reportedAccountId)}</b> · {s.tr('reported by', 'بلّغ عنه')} <b>{name(r.reporterAccountId)}</b> · <span className="mu">{fmtDate(r.createdAt, s.lang)}</span></div>
          <div className="banner" style={{ whiteSpace: 'pre-line' }}>{r.content}</div>
          <div className="sm mu">{s.tr(...REASON[r.reason])}{r.note ? `: “${r.note}”` : ''}</div>
          <div className="row wrap"><button className="btn sm" onClick={() => { s.closeReport(r.id, false); s.say(s.tr('It stays. The person who reported it is told.', 'هيفضل. واللي بلّغ هيتبلغ.')); }}>{s.tr('Leave it', 'سيبه')}</button><button className="btn sm danger" onClick={() => setDrop(r.id)}>{s.tr('Take it down', 'شيله خالص')}</button></div>
        </div></div>
      ))}
      <Modal open={!!drop} onClose={() => setDrop(null)} title={s.tr('Take it down?', 'تشيله خالص؟')}>
        <p>{s.tr('It is deleted for everyone and cannot come back. The person who wrote it and the person who reported it are told.', 'هيتمسح عند الكل ومش هيرجع. واللي كتبه واللي بلّغ عنه هيتبلغوا.')}</p>
        <div className="row"><button className="btn ghost" onClick={() => setDrop(null)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" onClick={() => { s.closeReport(drop!, true); setDrop(null); }}>{s.tr('Take it down', 'شيله خالص')}</button></div>
      </Modal>
    </div>
  );
}
