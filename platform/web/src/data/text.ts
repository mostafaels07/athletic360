// Text that people type. Same rules as the database (supabase/migrations/20270101002000_plain_text.sql), which enforces them.
// Who someone is and what they may do is decided by ids and the confirmed phone number, never by a name.
// This is the only file of the app that changes upper and lower case, and only to search a list (web/checks/text.cjs).

const HIDDEN = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{E0000}-\u{E0FFF}]/gu;
/** Any text without hidden characters and without the ones that make it run backwards. */
export const tidy = (x: string) => x.normalize('NFC').replace(HIDDEN, '');

// The joiner of Persian and Urdu names stays between two letters that would otherwise be joined.
const JOINS = '\\u0626\\u0628\\u062A-\\u062E\\u0633-\\u063F\\u0641-\\u0647\\u0649\\u064A\\u0678-\\u0687\\u069A-\\u06BF\\u06C1\\u06C2\\u06CC\\u06CE\\u06D0\\u06D1';
const JOINER = new RegExp(`([${JOINS}]\\u200C(?=[\\u0620-\\u064A\\u0671-\\u06D3]))|\\u200C`, 'g');
/** A name as it is stored: plain letters, single spaces, nothing hidden. */
export const cleanName = (x: string) => tidy(x.replace(/[\t\n\r\u2028\u2029]/g, ' ').normalize('NFKC')).replace(/[\u061C\u0640\u200D-\u200F\uFE00-\uFE0F]/g, '').replace(JOINER, '$1').replace(/ +/g, ' ').trim();

const ALLOWED = /^[A-Za-z0-9 \u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u018F\u0259\u01A0\u01A1\u01AF\u01B0\u01CD-\u01DC\u01E6-\u01ED\u01F4\u01F5\u01F8-\u021B\u021E\u021F\u0226-\u0233\u02BB-\u02BF\u1E00-\u1EFF\u0300-\u0333\u0620-\u063F\u0641-\u0655\u0660-\u0669\u0670-\u06D3\u06D5\u06EE-\u06FC\u0750-\u077F\u200C'`\u2018\u2019\u201C\u201D".,&()/+#:;!?_@|\u00B0\u00B7\u2010-\u2015\u060C\u061B\u061F-]*$/;
const LETTER = /[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u021F\u1E00-\u1EFF\u0620-\u063F\u0641-\u064A\u0660-\u0669\u0671-\u06D3\u06F0-\u06F9\u0750-\u077F]/;
const PILED = /(^|[^A-Za-z\u00C0-\u024F\u1E00-\u1EFF])[\u0300-\u0333]|[\u0300-\u0333]{2}|[\u064B-\u0655\u0670]{3}/;
/** Latin or Arabic letters. Other alphabets hold letters that look exactly like ours. */
export const nameOk = (x: string, min = 1, max = 80) => { const n = cleanName(x); return n.length >= min && n.length <= max && ALLOWED.test(n) && LETTER.test(n) && !PILED.test(n); };

/** Arabic and Persian digits as 0 to 9. */
export const plainDigits = (x: string) => x.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
/** Egyptian mobile numbers to +20..., other countries need + or 00. Empty when it is not a number: never another number. */
export function normalisePhone(p: string): string {
  const d = plainDigits(p).replace(/[ \t\n\r()./\u00A0\u061C\u2009-\u2015\u202A-\u202F\u2060\u2066-\u2069\uFEFF-]/g, '');
  if (!/^\+?[0-9]+$/.test(d)) return '';
  const n = d.startsWith('+') ? d : d.startsWith('00') ? '+' + d.slice(2) : d.startsWith('20') ? '+' + d : '+20' + d.replace(/^0/, '');
  return /^\+[1-9][0-9]{7,14}$/.test(n) ? n : '';
}
/** A number that can get a message: an Egyptian one has to be a whole mobile number. */
export const canMessage = (n: string) => !!n && (!n.startsWith('+20') || /^\+201[0125][0-9]{8}$/.test(n));
export const samePhone = (a: string, b: string) => { const n = normalisePhone(a); return !!n && n === normalisePhone(b); };

/** For searching a list on the screen only: a person still picks who it is. */
export const forSearch = (x: string) => plainDigits(cleanName(x)).toLowerCase();
