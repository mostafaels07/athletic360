// Turns a device export (CSV/TSV, or rows already read from an Excel sheet) into result rows
// for public.import_results(). Pure functions: no network, easy to test (import_test.ts).

export interface Mapping {
  code_column: string;          // column holding the athlete code, e.g. "athlete_id"
  date_column: string;
  date_format: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'DD.MM.YYYY';
  device_column?: string;
  device?: string;              // used when the file has no device column
  columns: Record<string, { metric: string; side?: 'L' | 'R'; scale?: number }>;
}
export interface Row { code: string; date: string; metric: string; value: number; side?: 'L' | 'R'; device?: string }
export interface Skipped { line: number; column?: string; reason: string }

const CODE = /^A360-\d{4,}$/;

/** CSV/TSV with quotes, a byte-order mark, comma, semicolon or tab separators, and decimal commas when ";" separates. */
export function parseDelimited(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell.trim()); out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); out.push(row); }
  const rows = out.filter((r) => r.some((x) => x !== ''));
  if (sep === ';') return rows.map((r) => r.map((x) => (/^-?\d+,\d+$/.test(x) ? x.replace(',', '.') : x)));
  return rows;
}

export function toIsoDate(v: string, fmt: Mapping['date_format']): string | null {
  const s = v.trim().slice(0, 10);
  let y: string, m: string, d: string;
  if (fmt === 'YYYY-MM-DD') { const x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (!x) return null; [, y, m, d] = x; }
  else { const x = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/); if (!x) return null; if (fmt === 'MM/DD/YYYY') [, m, d, y] = x; else [, d, m, y] = x; }
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(iso + 'T00:00:00Z');
  return isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Applies a saved column mapping. Bad cells are skipped with a reason; nothing is guessed. */
export function mapRows(table: string[][], map: Mapping, knownMetrics: string[]): { rows: Row[]; skipped: Skipped[] } {
  const [head = [], ...body] = table;
  const idx = (name?: string) => (name ? head.findIndex((h) => h.trim().toLowerCase() === name.trim().toLowerCase()) : -1);
  const ci = idx(map.code_column), di = idx(map.date_column), vi = idx(map.device_column);
  const skipped: Skipped[] = [];
  if (ci < 0) return { rows: [], skipped: [{ line: 1, column: map.code_column, reason: 'Athlete code column not found' }] };
  if (di < 0) return { rows: [], skipped: [{ line: 1, column: map.date_column, reason: 'Date column not found' }] };
  const cols = Object.entries(map.columns).map(([name, spec]) => ({ name, spec, i: idx(name) }));
  cols.filter((c) => c.i < 0).forEach((c) => skipped.push({ line: 1, column: c.name, reason: 'Column not in this file' }));
  cols.filter((c) => !knownMetrics.includes(c.spec.metric)).forEach((c) => skipped.push({ line: 1, column: c.name, reason: `Unknown metric ${c.spec.metric}` }));
  const rows: Row[] = [];
  body.forEach((r, n) => {
    const line = n + 2;
    const code = (r[ci] ?? '').trim().toUpperCase();
    if (!CODE.test(code)) { skipped.push({ line, column: map.code_column, reason: `Not an athlete code: "${r[ci] ?? ''}"` }); return; }
    const date = toIsoDate(r[di] ?? '', map.date_format);
    if (!date) { skipped.push({ line, column: map.date_column, reason: `Unreadable date "${r[di] ?? ''}"` }); return; }
    if (date < '1990-01-01' || Date.parse(date) > Date.now() + 864e5) { skipped.push({ line, column: map.date_column, reason: `Impossible date "${r[di]}"` }); return; }
    const device = (vi >= 0 ? r[vi] : '') || map.device || undefined;
    cols.forEach(({ name, spec, i }) => {
      if (i < 0 || !knownMetrics.includes(spec.metric)) return;
      const raw = (r[i] ?? '').trim();
      if (raw === '' || raw === '-') return;            // not measured
      const v = Number(raw);
      if (!Number.isFinite(v)) { skipped.push({ line, column: name, reason: `Not a number: "${raw}"` }); return; }
      const value = Math.round(v * (spec.scale ?? 1) * 1000) / 1000;
      if (value < 0 || value >= 100_000) { skipped.push({ line, column: name, reason: `Impossible value: "${raw}"` }); return; }
      rows.push({ code, date, metric: spec.metric, value, side: spec.side, device });
    });
  });
  return { rows, skipped };
}
