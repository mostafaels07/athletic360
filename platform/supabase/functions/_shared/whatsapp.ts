// Builds the Twilio request for the "your results are ready" WhatsApp message.
// The template (approved by WhatsApp, one per language) has one variable, {{1}} = the athlete's
// first name. The link to the platform is a fixed part of the template.
export interface Target { id: string; phone: string | null; locale: string | null; first_name: string }

export function message(t: Target, cfg: { from: string; templateEn: string; templateAr: string }) {
  const phone = '+' + (t.phone ?? '').replace(/\D/g, '');
  if (phone.length < 9) throw new Error('No phone number');
  return new URLSearchParams({
    To: 'whatsapp:' + phone,
    From: 'whatsapp:' + cfg.from,
    ContentSid: t.locale === 'ar' ? cfg.templateAr : cfg.templateEn,
    ContentVariables: JSON.stringify({ '1': t.first_name }),
  });
}
