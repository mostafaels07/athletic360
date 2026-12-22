// Age groups and reference bands for the report's second page.
// The bands are ILLUSTRATIVE until Athletic 360° builds its own Egyptian norms from real
// test data; the report says so on the page. Each band is [edge of "below", edge of "above"]
// in the metric's unit, written worse -> better.
import { metric } from './metrics';

export type GroupKey = 'spark' | 'surge' | 'prime' | 'titan' | 'legend';
export const GROUPS: { key: GroupKey; en: string; ar: string; from: number; to: number }[] = [
  { key: 'spark', en: 'Spark', ar: 'شرارة', from: 0, to: 12 },
  { key: 'surge', en: 'Surge', ar: 'انطلاقة', from: 13, to: 17 },
  { key: 'prime', en: 'Prime', ar: 'ذروة', from: 18, to: 39 },
  { key: 'titan', en: 'Titan', ar: 'عمالقة', from: 40, to: 54 },
  { key: 'legend', en: 'Legend', ar: 'أسطورة', from: 55, to: 200 },
];
export const groupFor = (age: number) => GROUPS.find((g) => age >= g.from && age <= g.to) ?? GROUPS[2];

type Band = [number, number];
const B = (spark: Band, surge: Band, prime: Band, titan: Band, legend: Band) => ({ spark, surge, prime, titan, legend });
export const REF: Record<string, Record<GroupKey, Band>> = {
  sprint10: B([2.25, 2.05], [2.05, 1.85], [1.95, 1.75], [2.15, 1.9], [2.5, 2.15]),
  sprint20: B([4.2, 3.8], [3.75, 3.35], [3.45, 3.05], [3.8, 3.35], [4.4, 3.8]),
  cod505: B([3.15, 2.85], [2.85, 2.55], [2.65, 2.35], [2.9, 2.55], [3.4, 2.9]),
  cmj: B([18, 26], [24, 34], [28, 42], [22, 34], [14, 24]),
  sj: B([16, 24], [22, 31], [26, 39], [20, 31], [12, 22]),
  peakPower: B([30, 40], [38, 50], [42, 58], [34, 46], [24, 36]),
  mbThrow: B([3.5, 5], [5, 7.5], [6.5, 9.5], [5.5, 8], [4, 6]),
  reaction: B([520, 440], [460, 390], [420, 350], [450, 380], [520, 430]),
  sway: B([480, 340], [400, 280], [360, 240], [400, 280], [480, 340]),
  kneeExt: B([1.6, 2.2], [2.0, 2.7], [2.3, 3.2], [2.0, 2.8], [1.6, 2.3]),
  hipRom: B([30, 45], [30, 45], [30, 45], [28, 42], [25, 40]),
  ankleRom: B([35, 45], [35, 45], [35, 45], [32, 42], [30, 40]),
};

// Smallest change treated as real (typical error of the test); smaller changes read "unchanged".
export const TE: Record<string, number> = {
  sprint10: 0.03, sprint20: 0.04, cod505: 0.04, cmj: 1.0, sj: 1.0, peakPower: 1.5, mbThrow: 0.2,
  reaction: 12, sway: 25, kneeExt: 0.08, hipRom: 2, ankleRom: 2, height: 0.3, pah: 0.3,
};

/** 0..100 position: the "below" edge maps to 30, the "above" edge to 70. */
export function index(key: string, g: GroupKey, v: number): number | null {
  const r = REF[key]?.[g];
  if (!r) return null;
  const t = (v - r[0]) / (r[1] - r[0]);
  return Math.max(0, Math.min(100, 30 + t * 40));
}
export type Standing = 'below' | 'at' | 'above';
export const standing = (i: number): Standing => (i < 30 ? 'below' : i > 70 ? 'above' : 'at');

export type Change = 'improved' | 'unchanged' | 'declined';
export function change(key: string, from: number, to: number): Change {
  const d = to - from;
  if (Math.abs(d) < (TE[key] ?? 0)) return 'unchanged';
  const up = metric(key).better === 'higher' ? d > 0 : d < 0;
  return up ? 'improved' : 'declined';
}

export const QUALITIES: { key: string; en: string; ar: string; metrics: string[] }[] = [
  { key: 'speed', en: 'Speed', ar: 'السرعة', metrics: ['sprint10', 'sprint20'] },
  { key: 'agility', en: 'Agility', ar: 'الرشاقة', metrics: ['cod505'] },
  { key: 'power', en: 'Power', ar: 'القدرة', metrics: ['cmj', 'sj', 'peakPower', 'mbThrow'] },
  { key: 'strength', en: 'Strength', ar: 'القوة', metrics: ['kneeExt'] },
  { key: 'balance', en: 'Balance', ar: 'التوازن', metrics: ['sway'] },
  { key: 'mobility', en: 'Mobility', ar: 'المرونة', metrics: ['hipRom', 'ankleRom'] },
  { key: 'reaction', en: 'Reaction', ar: 'الاستجابة', metrics: ['reaction'] },
];
