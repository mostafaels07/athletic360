// Understands a device's export: finds the table in the file, recognises the columns (English or Italian, as
// TecnoBody's software writes them) with their units, sides and dates, and makes rows for public.import_results().
// What it is not sure of, it says; it never guesses a person. Pure functions, tested in import_test.ts.
import { plainText, type Table } from './table.ts';

export type Side = 'L' | 'R';
export type Order = 'DMY' | 'MDY';
export interface Row { code: string; date: string; metric: string; value: number; side?: Side; device?: string }
export interface Skipped { line: number; column: string; text: string; reason: 'code' | 'date' | 'number' | 'range' | 'mass' }

/** How a test is saved. Outside lo..hi it is a wrong unit or a typing mistake. Of several trials on one day the best
 *  counts, as in the published standards, or the average where one trial says little. */
interface Spec { unit: string; lo: number; hi: number; keep: 'max' | 'min' | 'mean'; from?: Record<string, number>; perKg?: string }
const time = (lo: number, hi: number): Spec => ({ unit: 's', lo, hi, keep: 'min', from: { ms: 0.001 } });
const length = (lo: number, hi: number): Spec => ({ unit: 'cm', lo, hi, keep: 'max', from: { m: 100, mm: 0.1 } });
export const SPEC: Record<string, Spec> = {
  sprint10: time(1.2, 5), sprint20: time(2.2, 9), cod505: time(1.6, 6),
  cmj: length(3, 90), sj: length(3, 90), height: length(80, 230),
  peakPower: { unit: 'W/kg', lo: 5, hi: 110, keep: 'max', perKg: 'W' },
  mbThrow: { unit: 'm', lo: 0.5, hi: 30, keep: 'max', from: { cm: 0.01 } },
  reaction: { unit: 'ms', lo: 100, hi: 5000, keep: 'mean', from: { s: 1000 } },
  sway: { unit: 'mm²', lo: 20, hi: 30_000, keep: 'mean', from: { 'cm²': 100 } },
  kneeExt: { unit: 'Nm/kg', lo: 0.1, hi: 6, keep: 'max', perKg: 'Nm' },
  hipRom: { unit: '°', lo: 1, hi: 90, keep: 'max' },
  ankleRom: { unit: '°', lo: 1, hi: 70, keep: 'max' },
  pah: { unit: '%', lo: 50, hi: 101, keep: 'max' },
};
/** Whether a column in this unit can be saved as this test. */
export const fits = (metric: string, unit?: string): boolean => { const s = SPEC[metric]; return !unit || unit === s.unit || unit === s.perKg || !!s.from?.[unit]; };

/* ---------------- Names and units ---------------- */

/** Why a column is not taken by itself: a value we do not store, or one the tester has to decide about. */
export type Note = 'other' | 'which_jump' | 'one_leg' | 'eyes_closed' | 'speed' | 'isometric' | 'force' | 'wall';
export interface Found { kind: 'ignore' | 'code' | 'date' | 'birth' | 'device' | 'mass' | 'person' | 'metric' | 'known'; metric?: string; side?: Side; unit?: string; note?: Note }

const UNITS: Record<string, string> = Object.fromEntries(Object.entries({
  'Nm/kg': 'nm/kg nmkg nmkg-1 nm/kgbw', Nm: 'nm newtonmeter newtonmeters newtonmetri', 'N/kg': 'n/kg nkg nkg-1', N: 'n newton', 'W/kg': 'w/kg wkg wkg-1 watt/kg', W: 'w watt watts',
  'mm²': 'mm2 mmq sqmm', 'cm²': 'cm2 cmq sqcm', mm: 'mm millimeters millimetri', cm: 'cm centimeters centimetri', m: 'm mt meters metres metri', ms: 'ms msec msecs milliseconds millisecondi',
  s: 's sec secs seconds secondi', '°': '° º deg degrees gradi', '%': '%', kg: 'kg kgs', J: 'j joule', '°/s': '°/s º/s deg/s deg/sec gradi/s', 'm/s': 'm/s mm/s cm/s km/h ms-1 mms-1 cms-1 m/s2',
}).flatMap(([unit, names]) => names.split(' ').map((n) => [n, unit])));
const unitOf = (x: string): string | undefined => UNITS[x.toLowerCase().replace(/[\s._·*^•∙⋅]/g, '').replace(/²/g, '2').replace(/⁻¹/g, '-1').replace(/−/g, '-')];

/** The unit written in a name, and the name without it: "CMJ [cm]", "Knee_ext_L_Nm_kg". Not the "m" of "Sprint 10 m". */
function takeUnit(label: string): { name: string; unit?: string } {
  for (const m of label.matchAll(/[([{]([^()[\]{}]+)[)\]}]/g)) { const unit = unitOf(m[1]); if (unit && unit !== '°/s') return { name: label.replace(m[0], ' '), unit }; }
  const words = label.trim().split(/[\s_,;]+/);
  for (const n of [3, 2, 1]) {
    if (words.length <= n) continue;
    const unit = unitOf(words.slice(-n).join(''));
    if (unit && unit !== '°/s' && !/\d$/.test(words[words.length - n - 1])) return { name: words.slice(0, -n).join(' '), unit };
  }
  return { name: label };
}

const LEFT = /^(l|lt|left|sx|sn|sinistr[aoe])$/, RIGHT = /^(r|rt|right|dx|destr[aoe])$/;
const sideIn = (words: string[]): Side | 'both' | undefined => { const l = words.some((w) => LEFT.test(w)), r = words.some((w) => RIGHT.test(w)); return l && r ? 'both' : l ? 'L' : r ? 'R' : undefined; };
const plain = (x: string) => x.replace(/([a-z]{2})([A-Z][a-z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_\s]+/g, ' ').trim();

/** What a column is, from its name alone. */
export function nameOf(label: string): Found {
  let { name, unit } = takeUnit(label.replace(/[\s_]+(trial|prova|rep|test|#)?[\s_#]*\d{1,2}$/i, '')); // "CMJ height cm 2" is a second try
  if (!unit) ({ name, unit } = takeUnit(label));
  const t = plain(name), side = sideIn(t.split(/[^a-z0-9]+/));
  const is = (r: RegExp) => r.test(t);
  if (is(/birth|nascita|\bdob\b/)) return { kind: 'birth' };
  if (is(/\b(date|data|giorno|datum|fecha)\b/)) return { kind: 'date' };
  if (is(/^((last|first|full|family|patient|athlete) ?)?name$|^surname$|^(cognome|nome)\b|^(patient|paziente|athlete|atleta|nominativo|subject|soggetto|utente|cliente?)$/)) return { kind: 'person' };
  if (is(/^id$|\bid\b.*(athlete|atleta|patient|paziente)|(athlete|atleta|patient|paziente).*\bid\b|\bcod(e|ice)\b|\ba ?360\b/)) return { kind: 'code' };
  if (is(/\b(device|system|dispositivo|macchina|apparecchio|strumento)\b/)) return { kind: 'device' };
  if (is(/^(body ?)?(mass|weight)$|^(massa|peso)( corpore[oa])?$|^b[mw]$/) && (!unit || unit === 'kg')) return { kind: 'mass', unit };
  if (side === 'both') return { kind: 'known', note: 'other', unit };
  const m = measure(t, unit, !!side, is);
  return m ? { kind: m.metric ? 'metric' : 'known', ...m, unit, side } : { kind: 'ignore', unit };
}

type Measure = { metric: string } | { note: Note } | null;
function measure(t: string, unit: string | undefined, sided: boolean, is: (r: RegExp) => boolean): Measure & { metric?: string } | null {
  const other = { note: 'other' as const }, takes = (metric: string) => (fits(metric, unit) ? { metric } : other);
  const compares = is(/asymm|asimm|symm|simmetr|diff|deficit|ratio|rapporto|\bh ?[/:] ?q\b|[▲δ]/);
  // Jumps. The D-Wall gives height, power, force, times and work of one jump, without saying which jump it was.
  const jump = is(/\bcmj|counter ?move|contromov/) ? 'cmj' : is(/\bsj\b|squat ?jump|salto.*squat/) ? 'sj' : '';
  const power = unit === 'W' || unit === 'W/kg' || is(/power|potenza/), high = is(/height|altezza|elevazione/);
  if (compares && (jump || power)) return other;
  if (power) {
    if (jump === 'sj' || is(/mean|average|avg|medi[ao]|knee|ginocchio|quadri/)) return other;
    return jump || is(/jump|salto/) ? takes('peakPower') : is(/peak|max|picco|massim|\brel/) ? { note: 'which_jump' } : other;
  }
  if (jump) return is(/force|forza|flight|volo|contact|contatto|time|tempo|speed|veloc|work|lavoro|impuls|accel|depth|\brsi/) && !high ? other : takes(jump);
  if (is(/jump|salto/) ? high || (!!SPEC.cmj.from?.[unit ?? ''] || unit === 'cm') : is(/max\w* (height|altezza)|altezza max/)) return { note: 'which_jump' };
  // Runs, turns, throws, reaction.
  if (!is(/walk|cammin|gait|passo|\b10 ?m? ?(-|to|a) ?20\b/)) {
    if (is(/\b10 ?(m|mt|meters?|metres?|metri)\b|sprint ?10\b/)) return takes('sprint10');
    if (is(/\b20 ?(m|mt|meters?|metres?|metri)\b|sprint ?20\b/)) return takes('sprint20');
  }
  if (is(/\b5 ?-? ?0 ?-? ?5\b|change of direction|\bcod\b|cambio di direzione/)) return compares ? other : takes('cod505');
  if (is(/med(icine)? ?ball|\bmbt?\b|palla medica|ball throw/)) return takes('mbThrow');
  if (is(/reaction|reazione|\brt\b/)) return takes('reaction');
  // Balance. Only the area on one leg with open eyes is stored.
  if (is(/ellips|elliss|elips|\besa\b|\b(area|superficie|surface)\b/) || (is(/sway|balance|equilibrio/) && /²/.test(unit ?? ''))) {
    if (compares || is(/romberg|index|indice|foam|dynamic|dinamic|unstable|instabil|double|two|bipod|both|bilat|contact|contatto|speed|veloc/) || (unit && !/²/.test(unit))) return other;
    if (is(/clos|chius|\b(ec|ce|oc)\b/)) return { note: 'eyes_closed' };
    return sided || is(/single|one|mono|unipod|unilat|\bsl\b|dominant/) ? takes('sway') : { note: 'one_leg' };
  }
  // Strength of the front of the thigh, as torque at 60 degrees a second.
  if (is(/quadri[cp]|\bquad\b|((knee|ginocchio|torque|coppia).*|^)\b(exten|estens|ext\b|est\b).*/) && !is(/flex|fless|hamstr|ischio|shoulder|spalla|\bhip\b|\banca\b|ankle|caviglia|elbow|gomito|trunk|tronco/)) {
    if (compares || unit === '°' || is(/work|lavoro|fatig|time|tempo|angle|angolo|average|avg|mean|medi[ao]|\brom\b|girth|circonf/)) return other;
    const speed = t.match(/\b(\d{2,3}) ?(°|º|deg|gradi)/)?.[1];
    if (speed && speed !== '60') return { note: 'speed' };
    if (is(/isom|eccen/)) return { note: 'isometric' };
    return unit && /^(N|N\/kg|kg)$/.test(unit) ? { note: 'force' } : takes('kneeExt');
  }
  if (is(/\b(hip|anca)\b/) && is(/\bir\b|\bint\w*.*rot|rot\w*.*\bint|intrarot/)) return compares ? other : takes('hipRom');
  if (is(/dorsi|\bdf\b/) && !is(/moment|torque|coppia|gait/)) return unit === 'cm' ? { note: 'wall' } : compares ? other : takes('ankleRom');
  if (is(/knee ?(to|-) ?wall/)) return { note: 'wall' };
  if (is(/^(body |standing )?(height|stature|statura|altezza)$/)) return takes('height');
  if (is(/\bpah\b|adult height/)) return takes('pah');
  return compares || is(/perimet|path|lengt|lunghez|speed|veloc|\bstd\b|\bsd\b|\bdev|cop|cdp|stabil|\b(tsi|osi|apsi|mlsi|ate|los)\b|trac|limit|romberg|trunk|tronco|flight|volo|contact|contatt|force|forza|work|lavoro|impuls|accel|cadenc|cadenza|step|passo|stride|stance|swing|distan|durat|torque|coppia|angle|angolo|\brom\b|sway|balance|equilibrio|load|carico|score|punteggio|strength|bmi|\bfat\b|grass|distrib|sprint|split|\b(fb|ml|ap)sd\b|\bhip\b|\banca\b|ankle|caviglia|knee|ginocchio|shoulder|spalla|flex|fless|\b\d+ ?m\b/) ? other : null;
}

/* ---------------- Numbers, dates, Athlete IDs ---------------- */

/** "1.234,5", "33,4", "58 kg". `comma`: this file writes decimals with a comma. */
export function toNumber(raw: string, comma: boolean): number | null {
  const m = raw.replace(/[\s']/g, '').replace(/^[−–]/, '-').match(/^([+-]?\d[\d.,]*)([^\d.,].*)?$/);
  if (!m || (m[2] && !unitOf(m[2]))) return null;
  let x = m[1];
  const last = Math.max(x.lastIndexOf(','), x.lastIndexOf('.'));
  if (last >= 0) {
    const mark = x[last], both = x.includes(',') && x.includes('.'), many = x.split(mark).length > 2;
    const thousands = many || (!both && /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(x) && (mark === ',') !== comma);
    x = thousands ? x.replace(/[.,]/g, '') : x.slice(0, last).replace(/[.,]/g, '') + '.' + x.slice(last + 1);
  }
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
/** Decimals with a comma, unless some cell can only be a decimal point ("33.4"). */
const usesComma = (cells: string[]) => cells.some((c) => /^[+-]?(\d+,\d{1,2}|0,\d+|\d{1,3}(\.\d{3})+,\d+)$/.test(c)) || !cells.some((c) => /^[+-]?(\d+\.\d{1,2}|0\.\d+|\d{1,3}(,\d{3})+\.\d+)$/.test(c)) && cells.some((c) => /^\d+,\d+$/.test(c));

const MONTHS = ['jan|gen', 'feb', 'mar', 'apr', 'may|mag', 'jun|giu', 'jul|lug', 'aug|ago', 'sep|set', 'oct|ott', 'nov', 'dec|dic'];
const month = (x: string) => MONTHS.findIndex((m) => new RegExp(`^(${m})`, 'i').test(x)) + 1;
/** A date with or without a time after it, as YYYY-MM-DD. */
export function toDate(raw: string, order: Order): string | null {
  const s = raw.trim(); let y = 0, m = 0, d = 0, x: RegExpMatchArray | null;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/)) || (x = s.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/))) [y, m, d] = order === 'DMY' ? [+x[3], +x[2], +x[1]] : [+x[3], +x[1], +x[2]];
  else if ((x = s.match(/^(\d{1,2})[-/. ]([a-z]{3,})\.?[-/. ](\d{4}|\d{2})(?!\d)/i))) [y, m, d] = [+x[3], month(x[2]), +x[1]];
  else if ((x = s.match(/^([a-z]{3,})\.? (\d{1,2}),? (\d{4})/i))) [y, m, d] = [+x[3], month(x[1]), +x[2]];
  else if (/^[34]\d{4}(\.\d+)?$/.test(s)) return new Date((Math.floor(+s) - 25569) * 864e5).toISOString().slice(0, 10); // Excel's day number
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
/** Which number is the day. `sure` when some date can only be read one way. */
export function dateOrder(cells: string[]): { order: Order; sure: boolean } {
  const pairs = cells.map((c) => c.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/)).filter((x) => !!x);
  if (pairs.some((x) => +x[1] > 12)) return { order: 'DMY', sure: true };
  if (pairs.some((x) => +x[2] > 12)) return { order: 'MDY', sure: true };
  return { order: 'DMY', sure: !pairs.some((x) => x[1] !== x[2]) };
}

/** The Athlete ID written anywhere in a text, such as "Farid A360-0125" in the surname field of the device. */
/** Plain letters and digits only, and nothing of any alphabet stuck to it: half an ID would be someone else's. */
export const codeIn = (x: string): string | null => { const m = plainText(x).match(/(?<![\p{L}\p{N}])[Aa][\s_-]?360[\s_-]?([0-9]{4,})(?![\p{L}\p{N}])/u); return m && `A360-${m[1]}`; };

/* ---------------- Finding the table ---------------- */

export interface Sheet { head: string[]; body: Table; columns: Found[] }
const INFO = ['code', 'date', 'device', 'mass', 'person'];
const isMeasure = (f: Found) => f.kind === 'metric' || f.kind === 'known';
const weigh = (all: Found[]) => all.reduce((n, f) => n + (f.kind === 'metric' ? (f.side ? 4 : 3) : f.kind === 'known' ? (f.side ? 2 : 1) : 0), 0);
const hasNumber = (x?: string) => !!x && toNumber(x, false) != null;

/** "Name; value" pairs in the lines above a table or around a list: date, weight, Athlete ID. */
function infoIn(rows: Table): [string, string][] {
  const out: [string, string][] = [];
  for (const row of rows) {
    const cells = row.flatMap((c) => { const m = c.match(/^([^:\d]{2,40}):\s*(.+)$/); return m ? [m[1], m[2]] : [c]; }).filter(Boolean);
    cells.forEach((c, i) => { if (INFO.includes(nameOf(c).kind) && cells[i + 1] && !INFO.includes(nameOf(cells[i + 1]).kind)) out.push([c, cells[i + 1]]); else { const code = codeIn(c); if (code) out.push(['Athlete ID', code]); } });
  }
  return out;
}

/** A line of names over a line of names: "Knee extension 60°/s" over "Left [Nm]", "Right [Nm]". */
function joined(above: string[], row: string[]): string[] {
  let group = '';
  return Array.from({ length: Math.max(above.length, row.length) }, (_, j) => { if (above[j]) group = above[j]; return [group, row[j]].filter(Boolean).join(' '); });
}

/** Loose results into a table: a line per key (person, date), a column per name. A name seen again is another trial. */
function pivot(keyHead: string[], items: { key: string[]; name: string; value: string }[]): Table {
  const names: string[] = [], lines = new Map<string, { key: string[]; cells: Map<string, string> }>();
  for (const { key, name, value } of items) {
    const line = lines.get(key.join('\n')) ?? { key, cells: new Map<string, string>() }; lines.set(key.join('\n'), line);
    let col = name; for (let n = 2; line.cells.has(col); n++) col = `${name} #${n}`;
    if (!names.includes(col)) names.push(col);
    line.cells.set(col, value);
  }
  return [[...keyHead, ...names], ...[...lines.values()].map((l) => [...l.key, ...names.map((h) => l.cells.get(h) ?? '')])];
}

const VALUE = /^(value|valore|result|risultato)$/i, NOT_VALUE = /^(unit|u\.? ?m|norm|ref|range|rif|diff|asi?ym|asim|deficit|delta|%|▲|Δ)/i;
/** A line in a list that holds a result. The height is a detail about the person there, typed in long ago. */
const isResult = (name: string) => { const f = nameOf(name); return isMeasure(f) && f.metric !== 'height'; };
/** One name per line with the values beside it, as in a printed report: "Ellipse area; left; right", or a column per date. */
function fromList(table: Table): Table {
  let titles: string[] = [], section = '';
  const items = table.flatMap(([name = '', ...cells]) => {
    const { kind, metric } = nameOf(name), rest = cells.filter(Boolean);
    if (!rest.length || (!name && rest.length === 1)) { section = name || rest[0]; return []; }
    if (kind !== 'mass' && (metric === 'height' || kind === 'birth' || INFO.includes(kind))) return [];
    if (rest.some((c) => sideIn(plain(c).split(' ')) || toDate(c, 'DMY') || VALUE.test(c))) { titles = cells; if (isResult(name)) section = name; return []; }
    const full = kind === 'mass' ? name : [`${section} ${name}`.trim(), name].find(isResult), unit = rest.find(unitOf);
    if (!full) return [];
    return cells.flatMap((value, k) => {
      const title = titles[k] ?? '', dated = !!toDate(title, 'DMY');
      if (!hasNumber(value) || NOT_VALUE.test(title)) return [];
      return [{ key: [dated ? title : ''], name: [full, dated || kind === 'mass' || VALUE.test(title) ? '' : title, unit && `(${unit})`].filter(Boolean).join(' '), value }];
    });
  });
  const dated = items.some((x) => x.key[0]);
  return pivot(dated ? ['Date'] : [], items.map((x) => (dated ? x : { ...x, key: [] })));
}

/** One result per line: "ID; date; test; side; value; unit". */
function fromLong([head, ...body]: Table): Table {
  const value = head.findIndex((h) => VALUE.test(h));
  const test = head.findIndex((_, j) => j !== value && body.filter((r) => isMeasure(nameOf(r[j] ?? ''))).length * 2 > body.length);
  if (test < 0) return [[]];
  const more = head.flatMap((h, j) => (/^(side|leg|limb|lato|gamba|arto|unit|unita|um|u\.m\.)$/.test(plain(h)) ? [j] : []));
  const key = head.flatMap((_, j) => (j === value || j === test || more.includes(j) ? [] : [j]));
  return pivot(key.map((j) => head[j]), body.map((r) => ({ key: key.map((j) => r[j] ?? ''), value: r[value] ?? '',
    name: [r[test], ...more.map((j) => r[j] && (unitOf(r[j]) ? `(${r[j]})` : r[j]))].filter(Boolean).join(' ') })));
}

/** Finds the table in the file, puts the lines above it to use, and names every column. */
export function readSheet(table: Table): Sheet {
  let at = -1, head: string[] = [], best = 0;
  for (let i = 0; i < Math.min(table.length - 1, 60); i++) {
    for (const h of [table[i], ...(i ? [joined(table[i - 1], table[i])] : [])]) {
      const found = h.map(nameOf), score = weigh(found);
      if (score > best && table.slice(i + 1, i + 5).some((r) => found.some((f, j) => isMeasure(f) && hasNumber(r[j])))) { best = score; at = i; head = h; }
    }
  }
  let body = table.slice(at + 1), above = table.slice(0, Math.max(at, 0));
  if (at < 0) [head, ...body] = table;
  else if (body[0].every((c) => !c || unitOf(c))) { head = head.map((h, j) => (body[0][j] ? `${h} (${body[0][j]})` : h)); body = body.slice(1); }
  const long = table.findIndex((r) => r.some((c) => VALUE.test(c)));
  const others: [Table, Table][] = [[fromList(table), table.filter((r) => !isResult(r[0] ?? ''))], ...(long >= 0 ? [[fromLong(table.slice(long)), table.slice(0, long)] as [Table, Table]] : [])];
  for (const [t, rest] of others) if (weigh(t[0].map(nameOf)) > best) { best = weigh(t[0].map(nameOf)); [head, ...body] = t; above = rest; }
  const info = infoIn(above);

  const columns = head.map(nameOf);
  const cells = (j: number) => body.map((r) => r[j] ?? '').filter(Boolean);
  // A date column holds dates and an ID column holds IDs, whatever they are called ("data" is Italian for date).
  columns.forEach((f, j) => {
    if (f.kind === 'date' && cells(j).filter((c) => toDate(c, 'DMY') || toDate(c, 'MDY')).length * 2 < cells(j).length) columns[j] = { kind: 'ignore' };
  });
  if (!columns.some((f) => f.kind === 'date')) {
    const dates = columns.findIndex((f, j) => f.kind === 'ignore' && cells(j).length > 0 && cells(j).every((c) => /\D/.test(c) && (toDate(c, 'DMY') || toDate(c, 'MDY'))));
    if (dates >= 0) columns[dates] = { kind: 'date' };
  }
  const withIds = head.findIndex((_, j) => cells(j).some(codeIn));
  if (withIds >= 0) columns.forEach((f, j) => { if (j === withIds) columns[j] = { kind: 'code' }; else if (f.kind === 'code') columns[j] = { kind: 'ignore' }; });
  const once = (kind: string) => { const all = columns.flatMap((f, j) => (f.kind === kind ? [j] : [])); const keep = all.find((j) => /test|prova|esame|session|exam/i.test(head[j])) ?? all[0]; all.forEach((j) => { if (j !== keep) columns[j] = { kind: 'ignore' }; }); };
  ['code', 'date', 'device', 'mass'].forEach(once);
  info.forEach(([name, value]) => {
    const f = nameOf(name);
    if (f.kind !== 'person' && columns.some((c) => c.kind === f.kind)) return;
    head.push(name); columns.push(f); body.forEach((r) => { while (r.length < head.length - 1) r.push(''); r[head.length - 1] = value; });
  });
  // "Peak torque [Nm]" beside "Peak torque [Nm/kg]": the one that needs no body weight wins.
  columns.forEach((f, j) => {
    const perKg = { Nm: 'Nm/kg', W: 'W/kg' }[f.unit ?? ''];
    if (perKg && (f.metric || f.note === 'which_jump') && columns.some((o) => o.metric === f.metric && o.note === f.note && o.side === f.side && o.unit === perKg)) columns[j] = { ...f, kind: 'known', metric: undefined, note: 'other' };
  });
  return { head, body, columns };
}

/** The whole file as one table. An Excel file can hold a sheet per test or per person: their lines go under each other. */
export function readFile(tables: Table[]): Sheet {
  const sheets = tables.map(readSheet), known = sheets.filter((s) => s.columns.some(isMeasure));
  if (known.length < 2) return known[0] ?? sheets[0];
  const all: Sheet = { head: [], body: [], columns: [] };
  for (const s of known) {
    const used = new Set<number>();
    const place = s.head.map((h, j) => {
      const f = s.columns[j], same = (o: Found, i: number) => !used.has(i) && (INFO.includes(f.kind) && f.kind !== 'person' ? o.kind === f.kind : all.head[i] === h);
      let i = all.columns.findIndex(same);
      if (i < 0) { i = all.head.push(h) - 1; all.columns.push(f); }
      used.add(i); return i;
    });
    s.body.forEach((r) => { const line: string[] = []; r.forEach((c, j) => { if (j < place.length) line[place[j]] = c; }); all.body.push(line); });
  }
  all.body = all.body.map((r) => all.head.map((_, j) => r[j] ?? ''));
  return all;
}

/** What a tester chose for columns, by their name in the file: a test ("cmj", "sway L"), "date", "person" or "ignore". */
export type Choices = Record<string, string>;
export function choose(sheet: Sheet, choices: Choices): Sheet {
  const chosen = sheet.head.map((h) => (typeof choices[h] === 'string' ? choices[h] : ''));
  return { ...sheet, columns: sheet.columns.map((f, j): Found => {
    const [to, side] = chosen[j].split(' ');
    if (Object.keys(SPEC).includes(to)) return fits(to, f.unit) ? { kind: 'metric', metric: to, side: side as Side | undefined, unit: f.unit } : f;
    if (to === 'date' || to === 'person' || to === 'ignore') return { kind: to, unit: f.unit };
    return f.kind === 'date' && chosen.includes('date') ? { kind: 'ignore' } : f;
  }) };
}

/* ---------------- Rows ---------------- */

export interface Options { order?: Order; date?: string; code?: string | null; people?: Record<string, string> }
export interface Result {
  rows: Row[]; skipped: Skipped[];
  people: string[];            // people in the file without an Athlete ID: '' when the file names nobody
  needsDate: boolean;
  order: Order; sureOrder: boolean;
  units: (string | undefined)[]; // per column: the unit it was read in, when the file does not say and it is not the usual one
  trials: number;              // further trials of the same test on the same day, joined into one value
}

export function toRows({ head, body, columns }: Sheet, opt: Options = {}): Result {
  const at = (kind: string) => columns.findIndex((f) => f.kind === kind);
  const ci = at('code'), di = at('date'), vi = at('device'), wi = at('mass');
  const names = columns.flatMap((f, j) => (f.kind === 'person' ? [j] : []));
  const comma = usesComma(body.flat());
  const auto = dateOrder(di < 0 ? [] : body.map((r) => r[di] ?? ''));
  const order = opt.order ?? auto.order;
  const mass = (r: string[]) => { const n = wi < 0 ? null : toNumber(r[wi] ?? '', comma); return n && n > 10 && n < 250 ? n : null; };
  const inside = (metric: string, n: number) => n >= SPEC[metric].lo && n <= SPEC[metric].hi;
  /** Into the saved unit; null when it needs a body weight the file does not have. */
  const convert = (metric: string, n: number, unit: string, r: string[]): number | null => {
    const s = SPEC[metric];
    if (unit === s.perKg) { const kg = mass(r); return kg && n / kg; }
    return n * (s.from?.[unit] ?? 1);
  };
  // No unit in the name: the usual one, unless only another one gives possible values (0.33 for a jump is metres).
  const units = columns.map((f, j) => {
    if (!f.metric || f.unit) return undefined;
    const s = SPEC[f.metric], all = body.flatMap((r) => { const n = toNumber(r[j] ?? '', comma); return n ? [{ n, r }] : []; });
    const share = (u: string) => all.filter(({ n, r }) => { const v = convert(f.metric!, n, u, r); return v != null && inside(f.metric!, v); }).length;
    return share(s.unit) * 2 >= all.length ? undefined : [...Object.keys(s.from ?? {}), ...(s.perKg ? [s.perKg] : [])].find((u) => share(u) === all.length);
  });

  const skipped: Skipped[] = [], people = new Set<string>(); let needsDate = false;
  const best = new Map<string, { row: Row; all: number[] }>();
  body.forEach((r, n) => {
    const skip = (j: number, reason: Skipped['reason']) => skipped.push({ line: n + 1, column: head[j] ?? '', text: r[j] ?? '', reason });
    if (!columns.some((f, j) => f.metric && r[j])) return;
    let code = ci >= 0 ? codeIn(r[ci] ?? '') : opt.code ?? null;
    if (!code && ci >= 0 && r[ci]) { skip(ci, 'code'); return; }
    if (!code) { const who = names.map((j) => r[j] ?? '').filter(Boolean).join(' '); people.add(who); code = opt.people?.[who] ?? null; }
    const date = di >= 0 ? toDate(r[di] ?? '', order) : opt.date ?? null;
    if (di < 0 && !date) needsDate = true;
    if (di >= 0 && (!date || date < '1990-01-01' || Date.parse(date) > Date.now() + 864e5)) { skip(di, 'date'); return; }
    if (!code || !date) return;
    const device = (vi >= 0 && r[vi]) || undefined;
    columns.forEach((f, j) => {
      const raw = r[j] ?? '';
      if (!f.metric || /^(-+|n\/?a|nan|null)?$/i.test(raw)) return;
      const x = toNumber(raw, comma);
      if (x == null) { skip(j, 'number'); return; }
      if (x === 0) return; // devices write 0 for a test that was not done
      const s = SPEC[f.metric], v = convert(f.metric, x, f.unit ?? units[j] ?? s.unit, r);
      if (v == null) { skip(j, 'mass'); return; }
      if (!inside(f.metric, v)) { skip(j, 'range'); return; }
      const key = [code, date, f.metric, f.side].join('|'), have = best.get(key);
      if (have) have.all.push(v); else best.set(key, { all: [v], row: { code, date, metric: f.metric, value: v, side: f.side, device } });
    });
  });
  const rows = [...best.values()].map(({ row, all }) => {
    const { keep } = SPEC[row.metric];
    const v = keep === 'mean' ? all.reduce((a, b) => a + b, 0) / all.length : Math[keep](...all);
    return { ...row, value: Math.round(v * 1000) / 1000 };
  });
  return { rows, skipped, people: [...people], needsDate, order, sureOrder: auto.sure, units, trials: [...best.values()].reduce((n, x) => n + x.all.length - 1, 0) };
}
