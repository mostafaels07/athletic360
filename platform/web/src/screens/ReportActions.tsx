// Share and Save for a report. The PDF is made on this device (src/pdf/makePdf.ts);
// the person doesn't need to open the report first.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { activeMembership, controls } from '../data/access';
import { useStore } from '../data/store';
import type { Athlete } from '../data/types';
import { download, makePdf } from '../pdf/makePdf';
import { Icon, aName } from '../ui/ui';
import { ReportPages, useReport } from './Common';

export function ReportActions({ a, test, small, save }: { a: Athlete; test?: string; small?: boolean; save?: boolean }) {
  const s = useStore();
  const m = activeMembership(s.db, s.session);
  const { last } = useReport(a, test);
  // The report is drawn into an element that is never on the page; its contents become the PDF.
  const [host] = useState(() => document.createElement('div'));
  const ready = useRef<File | null>(null);
  const refused = useRef(false);
  const [busy, setBusy] = useState<'' | 'share' | 'save'>('');

  // Only the athlete or guardian passes a report on. The lab doesn't need to: publishing tells the owner.
  const canShare = !!m && (m.role === 'athlete' || m.role === 'guardian') && controls(s.db, m.accountId, a.id);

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
  }, [s.db, s.lang, s.session, a.id, test, canShare]);

  if (!last || !canShare) return null;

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
  const run = async (k: 'share' | 'save', fn: (f: File) => unknown) => {
    if (busy) return;
    if (ready.current) { void fn(ready.current); return; } // straight from the tap, no waiting
    setBusy(k);
    let f: File;
    try { f = await build(); } catch { setBusy(''); return failed(); }
    try { await fn(f); } finally { setBusy(''); }
  };
  const cls = `btn${small ? ' sm' : ''}`, ic = small ? 14 : 16;
  const making = s.tr('Making PDF…', 'بيتعمل…');
  return (
    <div className="row wrap" data-report-actions={a.id}>
      {createPortal(<ReportPages a={a} test={test} />, host)}
      <button className={`${cls} pri`} disabled={busy === 'share'} onClick={() => run('share', share)}><Icon n="send" s={ic} />{busy === 'share' ? making : s.tr('Share PDF', 'شارك PDF')}</button>
      {save && <button className={cls} disabled={busy === 'save'} onClick={() => run('save', saveFile)}><Icon n="doc" s={ic} />{busy === 'save' ? making : s.tr('Save PDF', 'احفظ PDF')}</button>}
    </div>
  );
}
