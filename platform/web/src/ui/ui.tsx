import { groupFor, change } from '../data/norms';
import type { Of } from '../data/compare';
import { useEffect, useState, type ReactNode } from 'react';
import { useStore, type Lang } from '../data/store';
import type { Athlete, PassportRecord } from '../data/types';
import { metric, SPORTS } from '../data/metrics';
import { nameOk } from '../data/text';
import { MARK_BOX, NAME_BOX } from './symbols';

/* ---------- routing (hash based, works on any static host) ---------- */
export function useRoute(): string[] {
  const get = () => (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
  const [r, setR] = useState(get);
  useEffect(() => {
    const on = () => { setR(get()); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}
export const go = (path: string) => { location.hash = '#' + path; };

/* ---------- formatting ---------- */
const loc = (l: Lang) => (l === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
export function fmtDate(d: string | undefined, l: Lang, withYear = true): string {
  if (!d) return '';
  const dt = new Date(d.length === 10 ? d + 'T12:00:00Z' : d);
  return dt.toLocaleDateString(loc(l), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'Africa/Cairo' });
}
export function fmtShort(d: string, l: Lang): string {
  const dt = new Date(d.length === 10 ? d + 'T12:00:00Z' : d);
  return l === 'ar' ? dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric', timeZone: 'Africa/Cairo' }) : fmtDate(d, l, false);
}
export function fmtTime(d: string, l: Lang): string {
  return new Date(d).toLocaleTimeString(loc(l), { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
}
export function fmtDay(d: string, l: Lang): string {
  return new Date(d).toLocaleDateString(loc(l), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
}
export function age(dob: string, on?: string): number {
  const b = new Date(dob), n = on ? new Date(on) : new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
}
export const ageGroup = (dob: string, on?: string) => { const a = age(dob, on); const g = groupFor(a).en; return a >= 18 ? g : `${g} · U${a + 1}`; };
export function aName(a: Athlete | undefined, l: Lang): string {
  if (!a) return '';
  return l === 'ar' && a.firstNameAr ? `${a.firstNameAr} ${a.lastNameAr ?? ''}`.trim() : `${a.firstName} ${a.lastName}`;
}
export const initials = (s: string) => s.replace(/^(Dr\.|Prof\.)\s*/, '').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const sport = (k: string, l: Lang) => (SPORTS[k] ? (l === 'ar' ? SPORTS[k].ar : SPORTS[k].en) : k);
export function fmtVal(key: string, v: number): string {
  const m = metric(key);
  return v.toFixed(m.decimals);
}
export const mLabel = (key: string, l: Lang) => (l === 'ar' ? metric(key).ar : metric(key).en);
/** Follows a test's name or unit when each side was tested: which side the number is from. */
export const sideOf = (of: Of | undefined, tr: (e: string, a: string) => string) =>
  of ? ` · ${of === 'both' ? tr('average of both sides', 'متوسط الجانبين') : of === 'L' ? tr('left', 'الأيسر') : tr('right', 'الأيمن')}` : '';

export function typeLabel(t: PassportRecord['type'], tr: (e: string, a: string) => string): string {
  const map: Record<PassportRecord['type'], [string, string]> = {
    test_result: ['Lab test', 'اختبار معملي'], report: ['Report', 'تقرير'], goal: ['Goal', 'هدف'],
    training_note: ['Training note', 'ملاحظة تدريب'], progress_update: ['Progress update', 'تحديث التقدم'],
    clinical_note: ['Clinical note', 'ملاحظة علاجية'], assessment: ['Clinical assessment', 'تقييم علاجي'], summary: ['Released summary', 'ملخص منشور'],
  };
  return tr(...map[t]);
}

/* ---------- logo ---------- */
/** Our name. Every place gives it the same width as before, whatever the shape of the drawing in symbols.ts. */
export function Logo({ h = 20 }: { h?: number }) {
  return (
    <svg viewBox={`0 0 ${NAME_BOX.join(' ')}`} height={+(h * 7.39 * NAME_BOX[1] / NAME_BOX[0]).toFixed(2)} aria-label="Athlete 360°" role="img" style={{ direction: 'ltr' }}>
      <use href="#a3wm" />
    </svg>
  );
}
export function Mono({ h = 28 }: { h?: number }) {
  return <svg viewBox={`0 0 ${MARK_BOX.join(' ')}`} height={h} aria-hidden="true"><use href="#a3mono" /></svg>;
}

/* ---------- icons (stroke) ---------- */
const P: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  pass: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  share: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21c0-4 3.6-7 8-7s8 3 8 7',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  cal: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3a4 4 0 0 1 0 8M22 21c0-3-2-5-4-6',
  team: 'M4 20V10l8-6 8 6v10M9 20v-6h6v6',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3',
  pulse: 'M3 12h4l2-6 4 12 2-6h6',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  check: 'M4 12l5 5L20 6',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  out: 'M15 4h4v16h-4M10 16l4-4-4-4M14 12H3',
  plus: 'M12 5v14M5 12h14',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5',
  swap: 'M7 7h13l-4-4M17 17H4l4 4',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  log: 'M4 6h16M4 12h16M4 18h10',
  school: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  x: 'M6 6l12 12M18 6L6 18',
  send: 'M12 15V3M8 7l4-4 4 4M6 11H4v10h16V11h-2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  flag: 'M5 21V4h13l-3 4 3 4H5',
  ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM6 6l12 12',
  mobile: 'M7 2h10v20H7zM11 18h2',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 7.5v.5',
  phone: 'M4 20l1.4-4A8.5 8.5 0 1 1 9 19.3zM9 9c0 3.5 2.5 6 6 6',
};
export function Icon({ n, s = 18 }: { n: keyof typeof P | string; s?: number }) {
  return (
    <svg className={n === 'arrow' || n === 'back' ? 'dirflip' : undefined} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[n] ?? P.doc} />
    </svg>
  );
}

/* ---------- small components ---------- */
export function Pill({ k, children, dot }: { k?: 'ok' | 'warn' | 'ac' | 'sp'; children: ReactNode; dot?: boolean }) {
  return <span className={`pill ${k ?? ''} ${dot ? 'dot' : ''}`}>{children}</span>;
}
export function Stat({ v, l, sub }: { v: ReactNode; l: ReactNode; sub?: ReactNode }) {
  return <div className="stat"><div className="v num">{v}</div><div className="l">{l}</div>{sub && <div className="xs mu" style={{ marginTop: 4 }}>{sub}</div>}</div>;
}
/** Shown under a name that cannot be used: other alphabets hold letters that look exactly like ours. */
export function NameHint({ names, lang }: { names: string[]; lang: Lang }) {
  return names.every((x) => !x.trim() || nameOk(x)) ? null : <div className="banner ac" role="alert">{lang === 'ar' ? 'اكتب الأسماء بحروف عربية أو إنجليزية بس.' : 'Write names in Arabic or English letters only.'}</div>;
}
export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }
export function Av({ name, lg, ac }: { name: string; lg?: boolean; ac?: boolean }) { return <div className={`av ${lg ? 'lg' : ''} ${ac ? 'ac' : ''}`}>{initials(name)}</div>; }
export function Back({ to }: { to: string }) {
  const { tr } = useStore();
  return <a className="btn ghost sm noprint" href={'#' + to} style={{ marginBottom: 10 }}><Icon n="back" s={16} />{tr('Back', 'رجوع')}</a>;
}
export function Modal({ open, onClose, title, children }: { open: boolean; onClose(): void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="modal-bg" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row sb" style={{ marginBottom: 12 }}><h2>{title}</h2><button className="btn ghost sm" onClick={onClose} aria-label="Close"><Icon n="x" s={16} /></button></div>
        {children}
      </div>
    </div>
  );
}
export function Spark({ values, better, k }: { values: number[]; better: 'higher' | 'lower'; k?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values), w = 120, h = 40, pad = 4;
  const pts = values.map((v, i) => [pad + (i * (w - 2 * pad)) / (values.length - 1), h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad)]);
  const a = values[values.length - 2], b = values[values.length - 1];
  const ch = k ? change(k, a, b) : (b === a ? 'unchanged' : (better === 'higher' ? b > a : b < a) ? 'improved' : 'declined');
  const col = ch === 'improved' ? 'var(--ok)' : ch === 'declined' ? 'var(--bad)' : 'var(--mu)';
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ direction: 'ltr' }} aria-hidden="true">
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
/** A change between two results. The arrow shows which way the number moved;
 *  the colour shows whether that is better (green) or worse (red) for this test,
 *  so a faster sprint time goes down and is green. Changes smaller than the test's
 *  typical error are grey: they are within measurement noise. */
export function Delta({ from, to, better, unit, k, word }: { from: number; to: number; better: 'higher' | 'lower'; unit: string; k?: string; word?: boolean }) {
  const { tr } = useStore();
  const d = to - from, size = Math.abs(d).toFixed(k ? metric(k).decimals : unit === 's' ? 2 : 1);
  if (!Number(size)) return <span className="xs delta eq">±0{word !== false && <span className="dw"> · {tr('no real change', 'بدون تغيير فعلي')}</span>}</span>;
  const ch = k ? change(k, from, to) : (better === 'higher' ? d > 0 : d < 0) ? 'improved' : 'declined';
  const cls = ch === 'improved' ? 'up' : ch === 'declined' ? 'down' : 'eq';
  const pct = from ? Math.abs((d / from) * 100) : 0;
  const w = ch === 'improved' ? tr('better', 'أفضل') : ch === 'declined' ? tr('worse', 'أسوأ') : tr('no real change', 'بدون تغيير فعلي');
  return <span className={`xs delta ${cls}`} title={w}><span style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{d > 0 ? '▲' : '▼'} {size} {unit} ({pct.toFixed(1)}%)</span>{word !== false && <span className="dw"> · {w}</span>}</span>;
}
export function SourceTag({ r }: { r: PassportRecord }) {
  const { tr } = useStore();
  if (r.source === 'lab') return <Pill k="ok">✓ {tr('Lab-verified', 'موثق من المعمل')}</Pill>;
  if (r.source === 'self') return <Pill>{tr('Self-reported', 'إدخال شخصي')}</Pill>;
  return <Pill k="sp">{tr('From a professional', 'من أخصائي')}</Pill>;
}
export function Visibility({ r }: { r: PassportRecord }) {
  const { tr } = useStore();
  return r.visibility === 'published' ? <Pill k="ok" dot>{tr('Published', 'منشور')}</Pill> : <Pill k="warn" dot>{tr('Private draft', 'مسودة خاصة')}</Pill>;
}
export function Steps({ n, at }: { n: number; at: number }) {
  return <div className="steps">{Array.from({ length: n }, (_, i) => <i key={i} className={i <= at ? 'on' : ''} />)}</div>;
}
