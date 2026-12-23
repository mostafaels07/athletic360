// Builds the Twilio request for one WhatsApp message that carries the report PDF.
// The template (approved by WhatsApp, one per language) has two variables:
//   {{1}} the athlete's first name, {{2}} the file part of the link, after
//   https://<project>.supabase.co/storage/v1/object/sign/
export interface Target { phone: string; locale: string; first_name: string }

export const linkPart = (signedUrl: string) => {
  const mark = '/object/sign/';
  const i = signedUrl.indexOf(mark);
  if (i < 0) throw new Error('Unexpected storage link');
  return signedUrl.slice(i + mark.length);
};

export function message(t: Target, signedUrl: string, cfg: { from: string; templateEn: string; templateAr: string }) {
  const phone = '+' + t.phone.replace(/\D/g, '');
  if (phone.length < 9) throw new Error('Bad phone number');
  return new URLSearchParams({
    To: 'whatsapp:' + phone,
    From: 'whatsapp:' + cfg.from,
    ContentSid: t.locale === 'ar' ? cfg.templateAr : cfg.templateEn,
    ContentVariables: JSON.stringify({ '1': t.first_name, '2': linkPart(signedUrl) }),
  });
}

export const isPdf = (b: Uint8Array) => b.length > 1000 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-';
