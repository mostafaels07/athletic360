import { message, type Target } from './whatsapp.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const T = { results_en: 'R-en', results_ar: 'R-ar', moved_en: 'M-en', moved_ar: 'M-ar', cancelled_en: 'C-en', cancelled_ar: 'C-ar' };
const base: Target = { id: 'x', kind: 'results', phone: '+20 122 555 0131', locale: 'ar', first_name: 'يوسف', starts_at: null, place: null };
Deno.test('an Arabic parent gets the Arabic results template at a clean number', () => {
  const m = message(base, '+15550001111', T);
  eq(m.get('To'), 'whatsapp:+201225550131'); eq(m.get('ContentSid'), 'R-ar'); eq(JSON.parse(m.get('ContentVariables')!), { '1': 'يوسف' });
});
Deno.test('a moved session gives the new Cairo time and place', () => {
  const m = message({ ...base, kind: 'moved', locale: 'en', first_name: 'Salma', starts_at: '2027-01-05T14:00:00Z', place: 'New Cairo' }, '+1', T);
  eq(m.get('ContentSid'), 'M-en'); const v = JSON.parse(m.get('ContentVariables')!); eq([v['1'], v['3']], ['Salma', 'New Cairo']); eq(/Tuesday.*5 January.*16:00/.test(v['2']), true);
});
Deno.test('no number: nothing is sent', () => { let e = ''; try { message({ ...base, phone: null }, '+1', T); } catch (x) { e = (x as Error).message; } eq(e, 'No phone number'); });
