import { METRICS } from './metrics';
import { change, type Change } from './norms';
import type { PassportRecord } from './types';

export type Pt = { label: string; date: string; value: number };
/** Where a number comes from when each side was tested: the average of both sides, or the only side there is. */
export type Of = 'both' | 'L' | 'R';
export type Row = { k: string; of?: Of; pts: Pt[]; first: Pt; prev: Pt | null; cur: Pt; ch: Change | null };

const day = (r: PassportRecord) => r.date.slice(0, 10);
/** Oldest first; two sessions on one day keep the order of their labels (T9 before T10). */
export const byDate = (x: PassportRecord, y: PassportRecord) => (day(x) === day(y) ? x.label.localeCompare(y.label, 'en', { numeric: true }) : x.date < y.date ? -1 : 1);

/** One visit a day, oldest first. Each device gives a file of its own, so a day can hold several sessions;
 *  where two of them have the same test, the later one counts. */
export function visits(tests: PassportRecord[]): PassportRecord[] {
  const out: PassportRecord[] = [];
  for (const t of [...tests].sort(byDate)) {
    const was = out[out.length - 1], values = t.values ?? [];
    if (!was || day(was) !== day(t)) out.push(t);
    else out[out.length - 1] = { ...t, values: [...(was.values ?? []).filter((o) => !values.some((v) => v.metric === o.metric && v.side === o.side)), ...values] };
  }
  return out;
}

const value = (t: PassportRecord, key: string, side?: 'L' | 'R') => t.values?.find((v) => v.metric === key && (v.side ?? undefined) === side)?.value;

/** One number for a test on one visit: the result itself, or the average of left and right, or the only side there is. */
function reading(t: PassportRecord, key: string): { value: number; of?: Of } | null {
  const all = value(t, key), l = value(t, key, 'L'), r = value(t, key, 'R');
  if (all != null) return { value: all };
  if (l != null && r != null) return { value: Math.round((l + r) * 500) / 1000, of: 'both' };
  return l != null ? { value: l, of: 'L' } : r != null ? { value: r, of: 'R' } : null;
}

/** The results of one test over the visits, up to the newest. One side is only ever compared with the same side. */
export function series(all: PassportRecord[], key: string): { of?: Of; pts: Pt[] } {
  const read = all.map((t) => reading(t, key)), of = [...read].reverse().find(Boolean)?.of;
  const pts = all.flatMap((t, i) => {
    const v = of === 'L' || of === 'R' ? value(t, key, of) : read[i]?.of === 'L' || read[i]?.of === 'R' ? undefined : read[i]?.value;
    return v == null ? [] : [{ label: t.label, date: t.date, value: v }];
  });
  return { of, pts };
}

/** One comparison for the whole report, so page 1 and page 2 always agree.
 *  For each test in the latest visit: latest = that result, previous = the most recent
 *  earlier result of the same test, verdict = change() (typical-error rule). */
export function compareRows(tests: PassportRecord[]): Row[] {
  const all = visits(tests), latest = all[all.length - 1];
  return METRICS.filter((m) => latest?.values?.some((v) => v.metric === m.key)).map((m) => {
    const { of, pts } = series(all, m.key), cur = pts[pts.length - 1], prev = pts[pts.length - 2] ?? null;
    return { k: m.key, of, pts, first: pts[0], prev, cur, ch: prev ? change(m.key, prev.value, cur.value) : null };
  });
}
