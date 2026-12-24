import { setting } from './backend';

/** Pages of the public website that both app stores want inside the app. */
export type SitePage = 'privacy' | 'terms' | 'faq' | 'delete-account';
export const siteLink = (page: SitePage, lang: 'en' | 'ar') =>
  `${setting('siteUrl') || 'https://mostafaels07.github.io/athletic360/'}${lang === 'ar' ? 'ar/' : ''}${page}/`;
