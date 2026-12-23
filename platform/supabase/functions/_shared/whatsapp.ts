// Builds the Twilio request for one automatic WhatsApp message. Templates are approved by WhatsApp,
// one per kind and language; the link to the platform is a fixed part of each template.
//   results:   {{1}} athlete's first name
//   moved:     {{1}} first name, {{2}} new day and time, {{3}} place
//   cancelled: {{1}} first name, {{2}} the day and time that was cancelled, {{3}} place
export type Kind = 'results' | 'moved' | 'cancelled';
export interface Target { id: string; kind: Kind; phone: string | null; locale: string | null; first_name: string; starts_at: string | null; place: string | null }
export type Templates = Record<`${Kind}_${'en' | 'ar'}`, string>;

export const when = (iso: string, lang: 'en' | 'ar') => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso));

export function message(t: Target, from: string, templates: Templates) {
  const phone = '+' + (t.phone ?? '').replace(/\D/g, '');
  if (phone.length < 9) throw new Error('No phone number');
  const lang = t.locale === 'ar' ? 'ar' : 'en';
  const vars: Record<string, string> = { '1': t.first_name };
  if (t.kind !== 'results') { vars['2'] = when(t.starts_at!, lang); vars['3'] = t.place ?? 'Athlete 360°'; }
  return new URLSearchParams({ To: 'whatsapp:' + phone, From: 'whatsapp:' + from, ContentSid: templates[`${t.kind}_${lang}`], ContentVariables: JSON.stringify(vars) });
}
