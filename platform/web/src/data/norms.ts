// What a result is compared with on the report's second page, and how much each test varies by itself.
//
// A standard is the middle half (25th to 75th percentile) of a published group of the same sex and age, and of the
// same sport where there is one. The report names the group beside each test. The numbers below are the published
// ones: percentiles where the study gives them, otherwise mean and standard deviation. PMC numbers open at
// https://pmc.ncbi.nlm.nih.gov/articles/<number>/. A standard only holds for a test done the way its study did it:
//   Sprints: timing gates, standing start half a metre behind the first gate, best run.
//   Jumps: hands on the hips, best jump. Knee strength: isokinetic at 60° a second, torque by body weight.
//   Sway: one leg, eyes open, 30 seconds, area of the ellipse on TecnoBody's ProKin.
//   Hip rotation: lying on the back, hip and knee bent to 90°. Ankle: knee bent, inclinometer.
// No study fits yet: 5-0-5 (standing or running start?), medicine ball (which ball and throw?), jump power
// (published values are worked out from jump height, not measured) and reaction (it depends on the task).
import { metric } from './metrics';
import type { Athlete, Sex } from './types';

export type GroupKey = 'spark' | 'surge' | 'prime' | 'titan' | 'legend';
export const GROUPS: { key: GroupKey; en: string; ar: string; from: number; to: number }[] = [
  { key: 'spark', en: 'Spark', ar: 'شرارة', from: 0, to: 12 },
  { key: 'surge', en: 'Surge', ar: 'انطلاقة', from: 13, to: 17 },
  { key: 'prime', en: 'Prime', ar: 'ذروة', from: 18, to: 39 },
  { key: 'titan', en: 'Titan', ar: 'عمالقة', from: 40, to: 54 },
  { key: 'legend', en: 'Legend', ar: 'أسطورة', from: 55, to: 200 },
];
export const groupFor = (age: number) => GROUPS.find((g) => age >= g.from && age <= g.to) ?? GROUPS[2];

/* ---------------- The published groups ---------------- */

/** Age in the middle of the group, 25th and 75th percentile. */
type Point = [age: number, low: number, high: number];
type Stat = [age: number, mean: number, sd: number];
const sd = (...rows: Stat[]): Point[] => rows.map(([age, m, s]) => [age, m - 0.674 * s, m + 0.674 * s]);
/** For the study that gives its sprints as speed, in metres a second. */
const speed = (metres: number, ...rows: Stat[]): Point[] => sd(...rows).map(([age, lo, hi]) => [age, metres / hi, metres / lo]);
/** Percentiles of one-year groups that follow each other. */
const years = (first: number, ...rows: [low: number, high: number][]): Point[] => rows.map(([lo, hi], i) => [first + 0.5 + i, lo, hi]);

/** Growing children get faster and jump higher. Where a small group says otherwise, it is averaged with the one before it,
 *  so nobody meets an easier standard a year later. */
function growing(points: Point[], up: 1 | -1): Point[] {
  const out: { p: Point; n: number }[] = [];
  for (const p of points) {
    let cur = { p, n: 1 };
    for (let was = out[out.length - 1]; was && (was.p[1] + was.p[2] - cur.p[1] - cur.p[2]) * up > 0; was = out[out.length - 1]) {
      out.pop();
      const n = was.n + cur.n, mix = (i: 0 | 1 | 2) => (was.p[i] * was.n + cur.p[i] * cur.n) / n;
      cur = { p: [mix(0), mix(1), mix(2)], n };
    }
    out.push(cur);
  }
  return out.map((x) => x.p);
}
const faster = (points: Point[]) => growing(points, -1), higher = (points: Point[]) => growing(points, 1);

/** Test, sex (null = both), the ages it is used for (from, up to), and its groups. Between two groups it is read off the line between them. */
type Curve = [key: string, sex: Sex | null, from: number, to: number, points: Point[]];
interface Group { en: string; ar: string; /** the Arabic name for women */ arF?: string; sports?: string[]; curves: Curve[] }

// 45 studies, 8,008 players under 18: PMC12397999. It gives means only; the spread is worked out from the intervals of
// its single studies: mostly 0.10 s over 10 m and 0.18 s over 20 m.
const TENNIS: Curve[] = [
  ['sprint10', 'M', 10, 18, faster(sd([10.5, 2.13, 0.11], [11.5, 2.03, 0.1], [12.5, 1.97, 0.1], [13.5, 1.97, 0.1], [14.5, 1.86, 0.1], [15.5, 1.9, 0.1], [16.5, 1.82, 0.1], [17.5, 1.77, 0.09]))],
  ['sprint10', 'F', 9, 18, faster(sd([9.5, 2.29, 0.13], [10.5, 2.18, 0.1], [11.5, 2.03, 0.1], [12.5, 2.03, 0.1], [13.5, 2.02, 0.1], [14.5, 1.97, 0.1], [16.5, 1.95, 0.1], [17.5, 1.96, 0.093]))],
  ['sprint20', 'M', 7, 18, faster(sd([7.5, 4.32, 0.39], [8.5, 4.14, 0.32], [10.5, 3.77, 0.18], [11.5, 3.61, 0.18], [12.5, 3.52, 0.18], [13.5, 3.48, 0.18], [14.5, 3.24, 0.19], [15.5, 3.3, 0.18], [16.5, 3.11, 0.18], [17.5, 3.09, 0.115]))],
  ['sprint20', 'F', 7, 18, faster(sd([7.5, 4.42, 0.24], [8.5, 4.19, 0.22], [9.5, 4.04, 0.2], [10.5, 3.76, 0.18], [11.5, 3.63, 0.18], [12.5, 3.57, 0.18], [13.5, 3.66, 0.18], [14.5, 3.44, 0.18], [16.5, 3.51, 0.18], [17.5, 3.38, 0.19]))],
];
const RACKET = ['squash', 'tennis', 'padel'];

/** A sport's own groups come first, then the ones for everybody. */
const PUBLISHED: Group[] = [
  { en: 'Tennis players', ar: 'لاعبو تنس', arF: 'لاعبات تنس', sports: RACKET, curves: TENNIS },
  // No adult study says where its players start, so the oldest juniors stand in for adults, by name.
  { en: 'Tennis under 18', ar: 'لاعبو تنس تحت 18', arF: 'لاعبات تنس تحت 18', sports: RACKET, curves: TENNIS.map(([key, sex, , , points]) => [key, sex, 18, 30, points]) },
  // Boys of 7 to 14: PMC9139353 (313 players). 14 to 17: PMC8775578 (111).
  { en: 'Young footballers', ar: 'ناشئو كرة قدم', sports: ['football'], curves: [
    ['sprint10', 'M', 7, 18, faster(sd([7.5, 2.52, 0.23], [8.5, 2.51, 0.21], [9.5, 2.39, 0.22], [10.5, 2.3, 0.19], [11.5, 2.23, 0.11], [12.5, 2.18, 0.12], [13.5, 2.14, 0.12], [14.5, 2.14, 0.11], [15.5, 2.04, 0.11], [16.5, 2.04, 0.09], [17.5, 1.81, 0.14]))],
    ['sprint20', 'M', 7, 18, faster(sd([7.5, 4.22, 0.23], [8.5, 4.01, 0.2], [9.5, 4.02, 0.26], [10.5, 3.75, 0.38], [11.5, 3.51, 0.41], [12.5, 3.72, 0.39], [13.5, 3.54, 0.34], [14.5, 3.57, 0.16], [15.5, 3.38, 0.16], [16.5, 3.32, 0.14], [17.5, 3.07, 0.2]))],
  ] },
  // The under-20 and first teams of one professional club in Brazil: PMC12490297 (101 players).
  { en: 'Pro footballers', ar: 'محترفو كرة قدم', arF: 'محترفات كرة قدم', sports: ['football'], curves: [
    ['sprint10', 'M', 18, 30, speed(10, [18.7, 5.67, 0.26], [24.3, 5.66, 0.21])],
    ['sprint10', 'F', 17, 30, speed(10, [17.9, 5.06, 0.2], [25.9, 4.96, 0.26])],
    ['sprint20', 'M', 18, 30, speed(20, [18.7, 6.7, 0.22], [24.3, 6.63, 0.23])],
    ['sprint20', 'F', 17, 30, speed(20, [17.9, 5.93, 0.33], [25.9, 5.85, 0.28])],
    ['cmj', 'M', 18, 30, sd([18.7, 43.7, 5], [24.3, 48.8, 4.4])],
    ['cmj', 'F', 17, 30, sd([17.9, 29.7, 3.6], [25.9, 34.1, 4.1])],
    ['sj', 'M', 18, 30, sd([18.7, 40.8, 4.8], [24.3, 39.3, 4.8])],
    ['sj', 'F', 17, 30, sd([17.9, 30.2, 4.3], [25.9, 31.2, 3.9])],
  ] },
  // Under 13, 15, 17 and 20: PMC11593227 (469 players).
  { en: 'Basketball, Tunisia', ar: 'كرة سلة، تونس', sports: ['basketball'], curves: [
    ['sprint10', 'M', 11, 20, faster(sd([12, 2.15, 0.3], [14, 2.06, 0.23], [16, 2.02, 0.21], [18.5, 1.89, 0.23]))],
    ['sprint10', 'F', 11, 20, faster(sd([12, 2.66, 0.43], [14, 2.59, 0.44], [16, 2.26, 0.15], [18.5, 2.26, 0.15]))],
    ['sprint20', 'M', 11, 20, faster(sd([12, 3.86, 0.43], [14, 3.65, 0.4], [16, 3.45, 0.23], [18.5, 3.3, 0.19]))],
    ['sprint20', 'F', 11, 20, faster(sd([12, 4.31, 0.41], [16, 3.89, 0.25], [18.5, 3.77, 0.22]))],
    ['cmj', 'M', 11, 20, higher(sd([12, 22.37, 5.48], [14, 26.12, 6.34], [16, 29.31, 5.07], [18.5, 33.87, 6.08]))],
    ['cmj', 'F', 11, 20, higher(sd([12, 19.73, 4.15], [14, 20.68, 4.15], [16, 21.46, 4.66], [18.5, 22.62, 3.77]))],
    ['sj', 'M', 11, 20, higher(sd([12, 21.03, 5.26], [14, 24.85, 6.17], [16, 28.98, 4.66], [18.5, 32.25, 5.76]))],
    ['sj', 'F', 11, 20, higher(sd([12, 19.69, 3.86], [14, 19.76, 4.14], [16, 20.04, 3.85], [18.5, 21.42, 3.34]))],
  ] },
  // Football and floorball players up to 20, and adults from population studies: PMC13280190 (30,217 people).
  { en: 'Players, Finland', ar: 'لاعبون، فنلندا', arF: 'لاعبات، فنلندا', curves: [
    ['cmj', 'M', 9, 20, higher(sd([9.8, 22.1, 3.4], [13.1, 27.3, 5.3], [16.7, 35.3, 4.7]))],
    ['cmj', 'F', 9, 20, higher(sd([9.7, 21.5, 4.1], [13.2, 24.5, 4], [16.4, 26.9, 4]))],
  ] },
  { en: 'Adults, Finland', ar: 'بالغون، فنلندا', arF: 'بالغات، فنلندا', curves: [
    ['cmj', 'M', 20, 50, sd([23.2, 34.6, 10.3], [28.1, 34.9, 8.5], [33.1, 32.4, 7.8], [38, 30.3, 5.9], [43.2, 28.6, 5.3], [47.5, 27.2, 5.7])],
    ['cmj', 'F', 20, 70, sd([23.2, 27.9, 8.8], [28.3, 23.5, 6.4], [33.2, 22.8, 7], [38.3, 21.8, 6], [42.9, 19.5, 5.3], [49.5, 19.8, 4.6], [53, 18.7, 3.9], [57.2, 16.2, 3.5], [63, 13.3, 3.2], [67.6, 15, 3.9])],
  ] },
  // Percentiles of 2,473 pupils: https://doi.org/10.3389/fspor.2026.1825451
  { en: 'Pupils, Mexico', ar: 'طلاب، المكسيك', arF: 'طالبات، المكسيك', curves: [
    ['sj', 'M', 8, 18, higher(years(8, [13.8, 19.45], [14.2, 18.82], [15.85, 20.3], [13.8, 20.1], [15.85, 21.2], [16.12, 23.9], [19.8, 28], [22.05, 29.2], [22.15, 30.02]))],
    ['sj', 'F', 8, 18, higher(years(8, [11.3, 17.1], [12.4, 17.1], [14.22, 19.4], [14.7, 19.3], [15.1, 20.6], [13.2, 20.7], [16.15, 22.6], [14.3, 21.6], [14.85, 21]))],
    ['sprint20', 'M', 8, 18, faster(years(8, [4.27, 4.81], [3.91, 4.59], [3.71, 4.07], [3.78, 4.35], [3.6, 4.16], [3.24, 3.85], [3.06, 3.45], [3.02, 3.44], [3.08, 3.41]))],
    ['sprint20', 'F', 8, 18, faster(years(8, [4.49, 4.99], [4.46, 5.03], [3.97, 4.67], [3.76, 4.31], [3.75, 4.43], [3.7, 4.38], [3.43, 3.85], [3.69, 4.18], [3.5, 3.97]))],
  ] },
  // The healthy leg of 321 athletes: PMC13537920. The spread is worked out from the 95% interval of each mean.
  { en: 'Athletes, USA', ar: 'رياضيون، أمريكا', arF: 'رياضيات، أمريكا', curves: [
    ['kneeExt', 'M', 15, 40, [[17.5, 2.41, 3.03], [25, 2.38, 3.2], [35, 2.27, 2.81]]],
    ['kneeExt', 'F', 15, 50, [[17.5, 2.06, 2.64], [25, 1.88, 2.54], [35, 1.77, 2.29], [45, 1.61, 2.39]]],
  ] },
  // 66 people of 18 to 25: PMC12595749.
  { en: 'Healthy adults', ar: 'بالغون أصحاء', curves: [['sway', null, 16, 40, sd([21.7, 620, 354])]] },
  // 501 children: PMC12044830. 172 uninjured players of one baseball organisation: PMC4703912.
  { en: 'Children, Denmark', ar: 'أطفال، الدنمارك', curves: [['hipRom', null, 6, 18, sd([7.6, 47, 11], [11.6, 41, 12], [15.5, 36, 12])]] },
  { en: 'Pro baseball, USA', ar: 'محترفو بيسبول، أمريكا', curves: [['hipRom', 'M', 18, 40, sd([24, 35.6, 11.4])]] },
  // 72 footballers of 8 to 19: PMC6357869. 139 futsal players: PMC8236511.
  { en: 'Young footballers', ar: 'ناشئو كرة قدم', curves: [['ankleRom', null, 8, 18, sd([13.5, 35.6, 4.3])]] },
  { en: 'Futsal players', ar: 'لاعبو كرة صالات', arF: 'لاعبات كرة صالات', curves: [['ankleRom', 'M', 18, 40, sd([22.5, 35.7, 5.6])], ['ankleRom', 'F', 18, 40, sd([22.5, 36, 5.6])]] },
];

/* ---------------- Reading a standard ---------------- */

/** The middle half of the group, and its name. */
export interface Standard { low: number; high: number; en: string; ar: string }

/** The standard for one test of this person on that day. Null when no published group fits. */
export function standardFor(key: string, a: Pick<Athlete, 'sex' | 'dob'>, sport: string | undefined, on: string): Standard | null {
  const age = (Date.parse(on.slice(0, 10)) - Date.parse(a.dob.slice(0, 10))) / 864e5 / 365.25;
  for (const g of [...PUBLISHED.filter((x) => x.sports?.includes(sport ?? '')), ...PUBLISHED.filter((x) => !x.sports)]) {
    const c = g.curves.find(([k, sex, from, to]) => k === key && (!sex || sex === a.sex) && age >= from && age < to);
    if (!c) continue;
    const pts = c[4], next = pts.findIndex((p) => p[0] >= age), q = pts[next < 0 ? pts.length - 1 : next], p = pts[next - 1] ?? q;
    const t = p === q ? 0 : (age - p[0]) / (q[0] - p[0]);
    return { low: p[1] + (q[1] - p[1]) * t, high: p[2] + (q[2] - p[2]) * t, en: g.en, ar: c[1] === 'F' && g.arF ? g.arF : g.ar };
  }
  return null;
}

/** 0..100: "below" ends at 30, "above" starts at 70, 50 is the middle of the standard. */
export function index(key: string, s: Standard, v: number): number {
  const t = (v - s.low) / (s.high - s.low);
  return Math.max(0, Math.min(100, 30 + 40 * (metric(key).better === 'higher' ? t : 1 - t)));
}
export type Standing = 'below' | 'at' | 'above';
export const standing = (i: number): Standing => (i < 30 ? 'below' : i > 70 ? 'above' : 'at');

/* ---------------- A real change or not ---------------- */

/** Typical error: how much a result differs when the same person repeats the test. A smaller change reads as "unchanged".
 *  10 and 20 m: PMC10880938. 5-0-5: PMC7240391. Jumps: PMC10611229, PMC13280190. Sway: PMC13253643. Knee: 5 to 10% of a
 *  result, PMC6092090. Hip: PMC8623895. Ankle: PMC9517817. Jump power, throw, reaction and height: our own estimate. */
export const TE: Record<string, number> = {
  sprint10: 0.05, sprint20: 0.07, cod505: 0.05, cmj: 1.1, sj: 1.1, peakPower: 1.5, mbThrow: 0.2,
  reaction: 12, sway: 150, kneeExt: 0.15, hipRom: 4, ankleRom: 2, height: 0.3, pah: 0.3,
};

export type Change = 'improved' | 'unchanged' | 'declined';
export function change(key: string, from: number, to: number): Change {
  const d = to - from;
  if (Math.abs(d) < (TE[key] ?? 0) - 1e-9) return 'unchanged';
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
