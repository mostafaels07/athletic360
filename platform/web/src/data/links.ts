import { setting } from './backend';
import { normalisePhone } from './text';
import { ROLE_LABEL } from './access';
import type { Role } from './types';

/** Pages of the public website that both app stores want inside the app. */
export type SitePage = 'privacy' | 'terms' | 'faq' | 'delete-account';
export const siteLink = (page: SitePage, lang: 'en' | 'ar') =>
  `${setting('siteUrl') || 'https://mostafaels07.github.io/athletic360/'}${lang === 'ar' ? 'ar/' : ''}${page}/`;

/** The address of an invitation: this same page, then #/join/<code>. The part after # never reaches a web server. */
export const joinLink = (code: string) => `${location.origin === 'null' ? 'file://' : location.origin}${location.pathname}#/join/${code}`;
/** The code in something a person pastes: a whole link, or the code alone. */
export const joinCode = (typed: string) => typed.trim().split('/').pop()!.replace(/[^\w]/g, '');
/** Opens WhatsApp with the message written: to one number, or to a chat or group the sender picks. The sender taps Send. */
export const whatsappLink = (text: string, phone = '') => `https://wa.me/${phone && normalisePhone(phone).slice(1)}?text=${encodeURIComponent(text)}`;

export interface Inviting { org: string; team?: string; clinician?: string; role?: Role; name?: string; note?: string }
/** The message as it is written for the sender, who can change it before sending. */
export function inviteMessage(i: Inviting, lang: 'en' | 'ar', group: boolean): string {
  const ar = lang === 'ar', org = i.team ? `${i.org} (${i.team})` : i.org;
  const lines = group
    ? ar ? ['أهلاً بيكم 👋', `${org} بتدعوكم تسجلوا على Athlete 360°.`, 'افتح اللينك، ادخل برقم موبايلك، واملا بيانات اللاعب. لو اللاعب أقل من 18 سنة، ولي الأمر هو اللي بيسجل.']
      : ['Hello everyone 👋', `${org} invites you to join on Athlete 360°.`, 'Open the link, sign in with your mobile number and fill in the athlete’s details. For athletes under 18, a parent or guardian does this.']
    : [ar ? `أهلاً${i.name ? ` ${i.name}` : ''} 👋` : `Hello${i.name ? ` ${i.name}` : ''} 👋`,
      i.role === 'admin' ? (ar ? `${org} بقى ليها صفحة على Athlete 360°، وإنت المسؤول عنها. افتح اللينك واكتب رقمك والكود، وبعدها شارك الصفحة مع ناسك.` : `${org} now has its own page on Athlete 360°, and you run it. Open the link, enter your number and the code, then share the page with your people.`)
        : i.role ? (ar ? `${org} عايزينك في فريقهم على Athlete 360° (${ROLE_LABEL[i.role][1]}).` : `${org} wants you on its team on Athlete 360° (${ROLE_LABEL[i.role][0]}).`)
        : i.clinician ? (ar ? `${i.clinician} من ${org} بيدعوك تفتح ملف علاجك على Athlete 360°.` : `${i.clinician} from ${org} invites you to open your treatment file on Athlete 360°.`)
        : (ar ? `${org} بتدعوك تنضم على Athlete 360°.` : `${org} invites you to join on Athlete 360°.`),
      i.note, ar ? 'اللينك ده ليك إنت بس، وبيشتغل برقم الموبايل ده.' : 'This link is only for you and works with this mobile number.'];
  return lines.filter(Boolean).join('\n');
}
