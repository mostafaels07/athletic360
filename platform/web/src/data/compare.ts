import { METRICS } from './metrics';
import { change, type Change } from './norms';
import type { PassportRecord } from './types';

export type Pt = { label: string; date: string; value: number };
export type Row = { k: string; pts: Pt[]; first: Pt; prev: Pt | null; cur: Pt; ch: Change | null };

/** One comparison for the whole report, so page 1 and page 2 always agree.
 *  For each test in the latest session: latest = that result, previous = the most recent
 *  earlier result of the same test, verdict = change() (typical-error rule). */
export function compareRows(tests: PassportRecord[]): Row[] {
  const sorted = [...tests].sort((x, y) => (x.date < y.date ? -1 : 1));
  const last = sorted[sorted.length - 1];
  if (!last) return [];
  return METRICS.filter((m) => last.values?.some((v) => v.metric === m.key && !v.side)).map((m) => {
    const pts = sorted.flatMap((t) => { const v = t.values?.find((x) => x.metric === m.key && !x.side); return v ? [{ label: t.label ?? '', date: t.date, value: v.value }] : []; });
    const cur = pts[pts.length - 1], prev = pts.length > 1 ? pts[pts.length - 2] : null;
    return { k: m.key, pts, first: pts[0], prev, cur, ch: prev ? change(m.key, prev.value, cur.value) : null };
  });
}
