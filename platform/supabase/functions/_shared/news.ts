// What a phone notification says. Sent by send-push; the preview in the web app shows the same words.
export type News = 'results' | 'booking' | 'access' | 'team';
/** The words on the lock screen: the kind of news, never a name or a result. */
const WORDS: Record<News, Record<'en' | 'ar', [string, string]>> = {
  results: { en: ['New in the passport', 'Open Athlete 360° to see it.'], ar: ['فيه جديد في الجواز', 'افتح Athlete 360° علشان تشوفه.'] },
  booking: { en: ['A change to your session', 'Open Athlete 360° for the details.'], ar: ['فيه تغيير في جلستك', 'افتح Athlete 360° علشان تشوف التفاصيل.'] },
  access: { en: ['Sharing and requests', 'Something is waiting for you in Athlete 360°.'], ar: ['المشاركة والطلبات', 'فيه حاجة مستنياك في Athlete 360°.'] },
  team: { en: ['News for your team', 'Open Athlete 360° to see it.'], ar: ['فيه جديد لفريقك', 'افتح Athlete 360° علشان تشوفه.'] },
};
/** Safari shows this format by itself; in other browsers web/public/sw.js reads the same fields.
 *  The address is different every time, so that an app that is already open loads what is new. */
export function news(t: { kind: News; lang: 'en' | 'ar'; link: string; unread: number }, app: string): string {
  const [title, body] = WORDS[t.kind][t.lang];
  return JSON.stringify({ web_push: 8030, notification: { title, body, navigate: `${app}?n=${Date.now().toString(36)}#${t.link}`, lang: t.lang, dir: t.lang === 'ar' ? 'rtl' : 'ltr', tag: t.kind, app_badge: String(t.unread) } });
}
