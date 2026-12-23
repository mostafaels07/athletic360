import { isPdf, linkPart, message } from './whatsapp.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const url = 'https://x.supabase.co/storage/v1/object/sign/reports/a/s/A360-0125-report-T9-ar.pdf?token=abc.def';
const cfg = { from: '+15550001111', templateEn: 'HXen', templateAr: 'HXar' };
Deno.test('the link part starts after the fixed address', () => eq(linkPart(url), 'reports/a/s/A360-0125-report-T9-ar.pdf?token=abc.def'));
Deno.test('an Arabic parent gets the Arabic template at a clean number', () => {
  const m = message({ phone: '+20 122 555 0131', locale: 'ar', first_name: 'Youssef' }, url, cfg);
  eq(m.get('To'), 'whatsapp:+201225550131'); eq(m.get('ContentSid'), 'HXar');
  eq(JSON.parse(m.get('ContentVariables')!), { '1': 'Youssef', '2': linkPart(url) });
});
Deno.test('only a PDF is accepted', () => { eq(isPdf(new TextEncoder().encode('%PDF-1.4' + ' '.repeat(2000))), true); eq(isPdf(new TextEncoder().encode('<html>' + ' '.repeat(2000))), false); });
