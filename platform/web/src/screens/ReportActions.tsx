// Share, Send and Save for a report. The PDF is made on this device (src/pdf/makePdf.ts);
// the person doesn't need to open the report first.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { activeMembership, controls, isMinor } from '../data/access';
import { useStore } from '../data/store';
import type { Athlete } from '../data/types';
import { download, makePdf } from '../pdf/makePdf';
import { Icon, aName } from '../ui/ui';
import { ReportPages, useReport } from './Common';

export function ReportActions({ a, small, save, only }: { a: Athlete; small?: boolean; save?: boolean; only?: 'share' | 'send' }) {
  const s = useStore();
  const m = activeMembership(s.db, s.session);
  const { last } = useReport(a);
  // The report is drawn into an element that is never on the page; its contents become the PDF.
  const [host] = useState(() => document.createElement('div'));
  const ready = useRef<File | null>(null);
  const refused = useRef(false);
  const [busy, setBusy] = useState<'' | 'share' | 'send' | 'save'>('');
  const [sent, setSent] = useState(false);

  const mine = !!m && (m.role === 'athlete' || m.role === 'guardian') && controls(s.db, m.accountId, a.id);
  const lab = m?.role === 'tester' || m?.role === 'lab_admin';
  // Staff can only send a report to its owner. Passing it to anyone else stays the owner's choice.
  const canShare = mine && only !== 'send', canSend = (mine || lab) && only !== 'share';

  const build = () => makePdf({
    cards: Array.from(host.children).map((c) => new XMLSerializer().serializeToString(c)),
    dir: s.lang === 'ar' ? 'rtl' : 'ltr', lang: s.lang,
    title: `${aName(a, s.lang)} · ${s.tr('Assessment report', 'تقرير التقييم')} ${last?.label ?? ''}`,
    fileName: `${a.code}-report-${last?.label}-${s.lang}.pdf`,
  });

  // Phones only open the share menu right after a tap, so the file is made ahead of the tap.
  useEffect(() => {
    if (!last || !canShare) return;
    let on = true;
    ready.current = null;
    const t = setTimeout(() => { build().then((f) => { if (on) ready.current = f; }).catch(() => undefined); }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [s.db, s.lang, s.session, a.id, canShare]);
  useEffect(() => setSent(false), [a.id, last?.id]);

  if (!last || (!canShare && !canSend)) return null;

  const log = (reason: string) => s.log({ action: 'download', targetType: 'report', targetId: last.id, athleteId: a.id, reason });
  const failed = () => s.say(s.tr('The PDF could not be made. Please try again.', 'الـ PDF ماتعملش. جرب تاني.'));
  const saveFile = (f: File) => { download(f); log('PDF saved'); s.say(s.tr('PDF saved to your downloads.', 'الـ PDF اتحفظ في التنزيلات.')); };

  const share = async (f: File) => {
    if (!navigator.canShare?.({ files: [f] })) return saveFile(f);
    try {
      await navigator.share({ files: [f], title: f.name });
      refused.current = false;
      log('PDF shared');
    } catch (e) {
      const n = (e as Error).name;
      if (n === 'AbortError') return;                 // the person closed the share menu
      if (n === 'NotAllowedError' && !refused.current) { // too long since the tap: the next tap has the file ready
        refused.current = true;
        ready.current = f;
        return s.say(s.tr('The PDF is ready. Tap Share again.', 'الـ PDF جاهز. دوس مشاركة تاني.'));
      }
      saveFile(f);
    }
  };
  const run = async (k: 'share' | 'send' | 'save', fn: (f: File) => unknown) => {
    if (busy) return;
    if (ready.current && k !== 'send') { void fn(ready.current); return; } // straight from the tap, no waiting
    setBusy(k);
    let f: File;
    try { f = await build(); } catch { setBusy(''); return failed(); }
    try { await fn(f); } finally { setBusy(''); }
  };
  const send = async (f: File) => {
    const r = await s.sendReport({ athleteId: a.id, pdf: f });
    if (!r.ok) return s.say(s.tr('Not sent. Please try again.', 'ماتبعتش. جرب تاني.'));
    setSent(true);
    s.say(r.simulated ? s.tr('Preview only: no WhatsApp message was sent.', 'تجربة بس: مفيش رسالة واتساب اتبعتت.') : s.tr('Sent on WhatsApp.', 'اتبعت على واتساب.'));
  };

  const cls = `btn${small ? ' sm' : ''}`, ic = small ? 14 : 16;
  const first = s.lang === 'ar' && a.firstNameAr ? a.firstNameAr : a.firstName;
  const sendLabel = mine ? s.tr('Send to my WhatsApp', 'ابعته على واتسابي')
    : isMinor(a) ? s.tr(`Send to ${first}’s parent`, `ابعته لولي أمر ${first}`) : s.tr(`Send to ${first}`, `ابعته لـ ${first}`);
  const making = s.tr('Making PDF…', 'بيتعمل…');
  return (
    <div className="row wrap" data-report-actions={a.id}>
      {createPortal(<ReportPages a={a} />, host)}
      {canShare && <button className={`${cls} pri`} disabled={busy === 'share'} onClick={() => run('share', share)}><Icon n="send" s={ic} />{busy === 'share' ? making : s.tr('Share PDF', 'شارك PDF')}</button>}
      {canSend && <button className={`${cls}${lab ? ' pri' : ''}`} disabled={!!busy || sent} onClick={() => run('send', send)}><Icon n={sent ? 'check' : 'phone'} s={ic} />{busy === 'send' ? s.tr('Sending…', 'بيتبعت…') : sent ? (s.mode === 'demo' ? s.tr('Sent (simulated)', 'اتبعت (تجربة)') : s.tr('Sent', 'اتبعت')) : sendLabel}</button>}
      {save && canShare && <button className={cls} disabled={busy === 'save'} onClick={() => run('save', saveFile)}><Icon n="doc" s={ic} />{busy === 'save' ? making : s.tr('Save PDF', 'احفظ PDF')}</button>}
    </div>
  );
}
