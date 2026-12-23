import { message } from './whatsapp.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const cfg = { from: '+15550001111', templateEn: 'HXen', templateAr: 'HXar' };
Deno.test('an Arabic parent gets the Arabic template at a clean number', () => {
  const m = message({ id: 'x', phone: '+20 122 555 0131', locale: 'ar', first_name: 'يوسف' }, cfg);
  eq(m.get('To'), 'whatsapp:+201225550131'); eq(m.get('ContentSid'), 'HXar'); eq(JSON.parse(m.get('ContentVariables')!), { '1': 'يوسف' });
});
Deno.test('an English athlete gets the English template', () => eq(message({ id: 'x', phone: '+201005550125', locale: 'en', first_name: 'Salma' }, cfg).get('ContentSid'), 'HXen'));
Deno.test('no number: nothing is sent', () => { let e = ''; try { message({ id: 'x', phone: null, locale: null, first_name: 'A' }, cfg); } catch (x) { e = (x as Error).message; } eq(e, 'No phone number'); });
