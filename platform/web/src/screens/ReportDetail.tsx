// Page 2 of the assessment report: charts and graphs, in the style of the sample
import type { CSSProperties } from 'react';
// performance reports (radar profile, standard bars, trends, growth, left/right).
import type { Athlete, PassportRecord } from '../data/types';
import { METRICS, metric } from '../data/metrics';
import { useStore } from '../data/store';
import { aName, fmtDate, fmtShort, Logo } from '../ui/ui';
import { QUALITIES, groupFor, index, standing, change, REF, type Change, type GroupKey, type Standing } from '../data/norms';

const RED = '#e5372a', AMB = '#f2a516', GRN = '#1fa463', INK = '#2b8fd6', GREY = '#8a8f99';
// Colour rule: green = better, red = worse, grey = within measurement error.
// Neutral data (profile shape, growth, left side) uses blue so red always means worse.
import { compareRows, type Pt } from '../data/compare';

const ageOn = (dob: string, date: string) => {
  const b = new Date(dob), d = new Date(date);
  let n = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) n--;
  return n;
};

function fmt(k: string, v: number) { return v.toFixed(metric(k).decimals); }

function Radar({ axes, cur, prev, size = 250 }: { axes: string[]; cur: number[]; prev: (number | null)[]; size?: number }) {
  const c = size / 2, R = size / 2 - 38, n = axes.length;
  const pt = (i: number, v: number) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [c + Math.cos(a) * R * v / 100, c + Math.sin(a) * R * v / 100]; };
  const poly = (vals: number[]) => vals.map((v, i) => pt(i, v).map((x) => x.toFixed(1)).join(',')).join(' ');
  const hasPrev = prev.every((x) => x != null);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="rp-radar" role="img" aria-label="Performance profile">
      {[25, 50, 75, 100].map((r) => <polygon key={r} points={poly(axes.map(() => r))} fill="none" stroke="currentColor" strokeOpacity={r === 50 ? 0.35 : 0.15} strokeDasharray={r === 50 ? '3 3' : undefined} />)}
      {axes.map((_, i) => { const [x, y] = pt(i, 100); return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="currentColor" strokeOpacity=".15" />; })}
      {hasPrev && <polygon points={poly(prev as number[])} fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth="1.5" strokeDasharray="4 3" />}
      <polygon points={poly(cur)} fill={INK} fillOpacity=".16" stroke={INK} strokeWidth="2.2" />
      {cur.map((v, i) => { const [x, y] = pt(i, v); return <circle key={i} cx={x} cy={y} r="3" fill={INK} />; })}
      {axes.map((t, i) => { const [x, y] = pt(i, 122); return <text key={t} x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="currentColor">{t}</text>; })}
    </svg>
  );
}

function Spark({ pts: every, k }: { pts: Pt[]; k: string }) {
  const pts = every.slice(-12); // more dots than this run into each other
  const W = 80, H = 18;
  if (pts.length < 2) return <svg width={W} height={H} />;
  const vs = pts.map((p) => p.value), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const better = metric(k).better === 'higher';
  const xy = pts.map((p, i) => [4 + (i * (W - 8)) / (pts.length - 1), better ? H - 4 - ((p.value - lo) / span) * (H - 8) : 4 + ((p.value - lo) / span) * (H - 8)]);
  const last = xy[xy.length - 1];
  const dot = CH[change(k, pts[pts.length - 2].value, pts[pts.length - 1].value)].c;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={xy.map((p) => p.join(',')).join(' ')} fill="none" stroke="currentColor" strokeOpacity=".5" strokeWidth="1.4" />
      {xy.slice(0, -1).map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="1.8" fill="currentColor" fillOpacity=".5" />)}
      <circle cx={last[0]} cy={last[1]} r="3" fill={dot} />
    </svg>
  );
}

function StdBar({ i, prev }: { i: number; prev: number | null }) {
  const W = 120, H = 14;
  const x = (v: number) => (v / 100) * W;
  return (
    <svg width={W} height={H + 4} viewBox={`0 0 ${W} ${H + 4}`} aria-hidden="true" className="rp-std">
      <rect x="0" y="4" width={x(30)} height="6" rx="3" fill={RED} fillOpacity=".35" />
      <rect x={x(30)} y="4" width={x(40)} height="6" fill={AMB} fillOpacity=".45" />
      <rect x={x(70)} y="4" width={x(30)} height="6" rx="3" fill={GRN} fillOpacity=".4" />
      {prev != null && <rect x={x(prev) - 1} y="1" width="2" height="12" fill="currentColor" fillOpacity=".4" />}
      <rect x={x(i) - 2} y="0" width="4" height="14" rx="2" fill="currentColor" />
    </svg>
  );
}

const CH: Record<Change, { en: string; ar: string; c: string }> = {
  improved: { en: 'Improved', ar: 'تحسن', c: GRN },
  unchanged: { en: 'Unchanged', ar: 'ثابت', c: GREY },
  declined: { en: 'Declined', ar: 'تراجع', c: RED },
};
const ST = { below: { en: 'Below standard', ar: 'أقل من المعيار', c: RED }, at: { en: 'At standard', ar: 'عند المعيار', c: AMB }, above: { en: 'Above standard', ar: 'فوق المعيار', c: GRN } };

function GrowthCurve({ pts, tr }: { pts: Pt[]; tr: (e: string, a: string) => string }) {
  // Growth speed across the growth spurt, by percent of predicted adult height.
  // Bands used in bio-banding: under 85% before the spurt, 85-96% in it, over 96% after it.
  const W = 300, H = 120, x = (p: number) => 14 + ((p - 78) / (100 - 78)) * (W - 28), peak = 90.5;
  const y = (p: number) => H - 22 - Math.exp(-((p - peak) ** 2) / (2 * 3.2 ** 2)) * (H - 44);
  const path = Array.from({ length: 45 }, (_, i) => 78 + (i * 22) / 44).map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="rp-growth" role="img" aria-label="Growth spurt curve">
      <rect x={x(85)} y="8" width={x(96) - x(85)} height={H - 30} fill={INK} fillOpacity=".08" />
      <path d={path} fill="none" stroke={INK} strokeWidth="2" />
      <line x1="14" x2={W - 14} y1={H - 22} y2={H - 22} stroke="currentColor" strokeOpacity=".3" />
      {pts.map((p, i) => <circle key={i} cx={x(p.value)} cy={y(p.value)} r={i === pts.length - 1 ? 5 : 3.2} fill={i === pts.length - 1 ? INK : 'none'} stroke={INK} strokeWidth="1.5" />)}
      <text x={x(last.value)} y={y(last.value) - 10} textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor">{last.value.toFixed(1)}%</text>
      <text x={x(80.5)} y={H - 7} fontSize="10" fill="currentColor" fillOpacity=".7" textAnchor="middle">{tr('Before', 'قبل')}</text>
      <text x={x(90.5)} y={H - 7} fontSize="10" fill="currentColor" fillOpacity=".7" textAnchor="middle">{tr('The growth spurt', 'طفرة النمو')}</text>
      <text x={x(98.2)} y={H - 7} fontSize="10" fill="currentColor" fillOpacity=".7" textAnchor="middle">{tr('After', 'بعد')}</text>
    </svg>
  );
}

export function ReportDetail({ a, tests, old, sides }: { a: Athlete; old: boolean; tests: PassportRecord[]; sides: PassportRecord[] }) {
  const s = useStore();
  const tr = s.tr;
  const L = (o: { en: string; ar: string }) => (s.lang === 'ar' ? o.ar : o.en);
  const last = tests[tests.length - 1];
  const yrs = ageOn(a.dob, last.date);
  const grp = groupFor(yrs), g = grp.key as GroupKey;
  const series = (k: string): Pt[] => tests.flatMap((t) => { const v = t.values?.find((x) => x.metric === k && !x.side); return v ? [{ label: t.label, date: t.date, value: v.value }] : []; });
  // Same rows, previous values and verdicts as page 1 (see data/compare.ts).
  const info = compareRows(tests).map((r) => {
    const has = !!REF[r.k];
    const i = has ? index(r.k, g, r.cur.value) : null, pi = has && r.prev ? index(r.k, g, r.prev.value) : null;
    return { ...r, pr: r.prev, i, pi, st: i == null ? null : standing(i) };
  });
  const normed = info.filter((x) => x.i != null) as (typeof info[number] & { i: number; st: Standing })[];
  const counts = { improved: 0, unchanged: 0, declined: 0 } as Record<Change, number>;
  info.forEach((x) => { if (x.ch) counts[x.ch]++; });
  const quals = QUALITIES.map((q) => {
    const ms = normed.filter((x) => q.metrics.includes(x.k));
    if (!ms.length) return null;
    const avg = (arr: (number | null)[]): number | null => (arr.some((v) => v == null) ? null : (arr as number[]).reduce((p, v) => p + v, 0) / arr.length);
    return { q, cur: avg(ms.map((m) => m.i))!, prev: avg(ms.map((m) => m.pi)) };
  }).filter(Boolean) as { q: typeof QUALITIES[number]; cur: number; prev: number | null }[];
  const focus = [...normed].sort((x, y) => (x.ch === 'declined' ? -50 : 0) + x.i - ((y.ch === 'declined' ? -50 : 0) + y.i)).slice(0, 3);
  const pah = series('pah');
  const lr = METRICS.map((m) => {
    const src = sides.filter((r) => r.values?.some((v) => v.metric === m.key && v.side)).sort((x, y) => (x.date < y.date ? -1 : 1)).pop();
    const l = src?.values?.find((v) => v.metric === m.key && v.side === 'L'), r = src?.values?.find((v) => v.metric === m.key && v.side === 'R');
    return l && r ? { k: m.key, l: l.value, r: r.value, date: src!.date } : null;
  }).filter(Boolean) as { k: string; l: number; r: number; date: string }[];
  const lrBlock = <>
          <div className="rp-k">{tr('Left and right', 'اليمين واليسار')}</div>
          <h3 className="rp-h">{tr('Side to side', 'المقارنة بين الجانبين')}</h3>
          {lr.map((x) => { const tot = x.l + x.r, lp = (x.l / tot) * 100, gap = Math.abs(x.l - x.r) / Math.max(x.l, x.r) * 100; return (
            <div key={x.k} className="rp-lr">
              <div className="row sb xs"><b>{L(metric(x.k))}</b><span style={{ color: gap > 10 ? RED : undefined }}>{tr('Gap', 'الفرق')} {gap.toFixed(0)}%</span></div>
              <svg className="rp-lrsvg" style={{ direction: 'ltr' }} direction="ltr" viewBox="0 0 300 20" width="100%" height="20" aria-hidden="true"><rect x="0" y="0" width="300" height="20" rx="5" fill="#8a8f99" fillOpacity=".3" /><rect x="0" y="0" width={lp * 3} height="20" rx="5" fill={INK} /><line x1="150" x2="150" y1="0" y2="20" stroke="currentColor" strokeWidth="2" /><text x="6" y="14" fontSize="11" fontWeight="700" fill="#fff">L {fmt(x.k, x.l)}</text><text x="294" y="14" fontSize="11" fontWeight="700" textAnchor="end" fill="currentColor">R {fmt(x.k, x.r)}</text></svg>
            </div>); })}
          <p className="xs mu rp-p">{tr('Line = even split. Gaps over 10% are worth a closer look.', 'الخط = التساوي. الفرق فوق 10% يستحق المتابعة.')}</p>
        </>;
  const prevLabel = info.find((x) => x.pr)?.pr?.label;

  return (
    <div className="card rp2" style={{ padding: 24 }}>
      <div className="row sb wrap rp-head">
        <Logo h={16} />
        <div className="xs mu">{tr('Performance in detail', 'الأداء بالتفصيل')} · {aName(a, s.lang)} · {a.code} · {fmtDate(last.date, s.lang)}</div>
      </div>
      <div className="rp-grid">
        <section>
          <div className="rp-k">{tr('Profile', 'الملف')}</div>
          <h3 className="rp-h">{tr('Performance profile', 'ملف الأداء')}</h3>
          <p className="xs mu rp-p">{tr(`Each quality scored 0 to 100 against the ${grp.en} group (age ${grp.from === 0 ? 'up to 12' : grp.to > 100 ? grp.from + '+' : grp.from + '–' + grp.to}). 50 is the middle of the standard.`, `كل صفة من 0 إلى 100 مقارنة بفئة ${grp.ar}. الـ50 هي منتصف المعيار.`)}</p>
          {quals.length >= 3 ? <Radar axes={quals.map((x) => L(x.q))} cur={quals.map((x) => x.cur)} prev={quals.map((x) => x.prev)} /> : <p className="sm mu">{tr('Needs at least three qualities tested.', 'يحتاج ثلاث صفات مقاسة على الأقل.')}</p>}
          <div className="rp-legend xs"><span><i style={{ background: INK }} />{last.label} {fmtShort(last.date, s.lang)}</span>{prevLabel && <span><i className="dash" />{tr('Previous test', 'القياس السابق')}</span>}</div>
        </section>
        <section>
          <div className="rp-k">{tr('Since last test', 'منذ آخر قياس')}</div>
          <h3 className="rp-h">{tr('What changed', 'ما الذي تغير')}</h3>
          <div className="rp-counts">
            {(['improved', 'unchanged', 'declined'] as Change[]).map((c) => <div key={c} style={{ borderTopColor: CH[c].c }}><b className="num">{counts[c]}</b><span>{L(CH[c])}</span></div>)}
          </div>
          <p className="xs mu rp-p">{tr('A change counts only when it is larger than the test’s typical error. Anything smaller reads as unchanged.', 'التغيير يُحسب فقط لو أكبر من خطأ القياس المعتاد للاختبار. أي تغيير أصغر يُقرأ ثابت.')}</p>
          <div className="rp-k" style={{ marginTop: 14 }}>{tr('Group', 'الفئة')}</div>
          <div className="rp-group"><b>{L(grp)}</b><span className="xs mu">{tr(`${yrs} years on test day`, `${yrs} سنة يوم القياس`)}</span></div>
          <div className="rp-k" style={{ marginTop: 14 }}>{tr('Work on next', 'العمل التالي')}</div>
          <ol className="rp-focus">{focus.map((f) => <li key={f.k}><b>{L(metric(f.k))}</b> <span className="xs mu">{L(ST[f.st])}{f.ch === 'declined' ? ' · ' + tr('declined', 'تراجع') : ''}</span></li>)}</ol>
          {lr.length > 0 && pah.length === 0 && <div style={{ marginTop: 12 }}>{lrBlock}</div>}
        </section>
      </div>

      <div className="rp-k" style={{ marginTop: 18 }}>{tr('Every test', 'كل الاختبارات')}</div>
      <h3 className="rp-h">{tr('Against the standard, and over time', 'مقارنة بالمعيار وعبر الوقت')}</h3>
      <table className="tbl rp-tbl stack" style={{ '--n': 3 } as CSSProperties}>
        <thead><tr><th>{tr('Test', 'الاختبار')}</th><th>{tr('Previous', 'السابق')}</th><th>{old ? tr('This test', 'القياس ده') : tr('Latest', 'الأحدث')}</th><th>{tr('Trend', 'الاتجاه')}</th><th>{tr('Standard', 'المعيار')}</th><th>{tr('Since last', 'منذ آخر قياس')}</th></tr></thead>
        <tbody>{info.map((x) => (
          <tr key={x.k} data-k={x.k} data-ch={x.ch ?? ''} data-prev={x.pr ? x.pr.value : ''} data-cur={x.cur.value}>
            <td>{L(metric(x.k))} <span className="xs mu">{metric(x.k).unit}</span></td>
            <td className="num mu">{x.pr ? fmt(x.k, x.pr.value) : '—'}</td>
            <td className="num"><b>{fmt(x.k, x.cur.value)}</b></td>
            <td><Spark pts={x.pts} k={x.k} /></td>
            <td>{x.i != null && x.st ? <div className="rp-stdc"><StdBar i={x.i} prev={x.pi} /><span className="xs" style={{ color: ST[x.st].c }}>{L(ST[x.st])}</span></div> : <span className="xs mu">{tr('No standard', 'بدون معيار')}</span>}</td>
            <td>{x.ch ? <span className="rp-tag" style={{ color: CH[x.ch].c, borderColor: CH[x.ch].c }}>{L(CH[x.ch])}</span> : <span className="xs mu">{tr('First test', 'أول قياس')}</span>}</td>
          </tr>
        ))}</tbody>
      </table>

      {pah.length > 0 && <div className="rp-grid" style={{ marginTop: 18 }}>
        {pah.length > 0 && <section>
          <div className="rp-k">{tr('Growth', 'النمو')}</div>
          <h3 className="rp-h">{tr('Where in the growth spurt', 'الموقع من طفرة النمو')}</h3>
          <GrowthCurve pts={pah} tr={tr} />
          <p className="xs mu rp-p">{tr(`${pah[pah.length - 1].value.toFixed(1)}% of predicted adult height. Dots are each test; the shaded band (85–96%) is the spurt, when speed and power can dip while the body grows.`, `${pah[pah.length - 1].value.toFixed(1)}% من الطول المتوقع عند البلوغ. كل نقطة قياس، والمنطقة المظللة (85–96%) هي الطفرة، وفيها قد تقل السرعة والقدرة مؤقتاً أثناء النمو.`)}</p>
        </section>}
        {lr.length > 0 && pah.length > 0 && <section>{lrBlock}</section>}
      </div>}

      <div className="hr" />
      <p className="xs mu" style={{ margin: 0 }}>{tr('Standards are illustrative age-group bands until Athlete 360° publishes norms from Egyptian athletes. Not a diagnosis.', 'المعايير نطاقات توضيحية لكل فئة حتى تنشر Athlete 360° معايير من رياضيين مصريين. ليس تشخيصاً.')}</p>
    </div>
  );
}
