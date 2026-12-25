import type { Role, WorkspaceKind } from './data/types';

export type NavItem = { to: string; icon: string; en: string; ar: string; sEn?: string; sAr?: string };

export function navFor(kind: WorkspaceKind, role: Role): NavItem[] {
  const acc: NavItem = { to: '/account', icon: 'user', en: 'Account', ar: 'الحساب' };
  if (role === 'athlete' || role === 'guardian')
    return [
      { to: '/', icon: 'home', en: 'Home', ar: 'الرئيسية' },
      { to: '/passport', icon: 'pass', en: 'Passport', ar: 'الجواز' },
      { to: '/access', icon: 'shield', en: 'Who has access', ar: 'مين يشوف', sEn: 'Access', sAr: 'الصلاحيات' },
      { to: '/book', icon: 'cal', en: 'Book', ar: 'احجز' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  if (kind === 'lab') {
    const checkin = { to: '/', icon: 'check', en: 'Check-in', ar: 'تسجيل الحضور', sAr: 'الحضور' };
    const schedule = { to: '/schedule', icon: 'cal', en: 'Schedule', ar: 'المواعيد' };
    const days = { to: '/days', icon: 'users', en: 'Testing days', ar: 'أيام القياس' };
    const results = [
      { to: '/import', icon: 'upload', en: 'Import results', ar: 'استيراد النتائج', sEn: 'Import', sAr: 'استيراد' },
      { to: '/results', icon: 'pass', en: 'Publish', ar: 'النشر' },
    ];
    const people = { to: '/people', icon: 'user', en: 'Athletes and people', ar: 'الرياضيين والناس', sEn: 'People', sAr: 'الناس' };
    if (role === 'reception') return [checkin, people, schedule, days, acc];
    if (role === 'lab_admin') return [checkin, people, schedule, results[1], { to: '/team', icon: 'team', en: 'Lab team', ar: 'فريق المعمل', sEn: 'Team', sAr: 'الفريق' }, results[0], days, acc];
    return [checkin, people, ...results, schedule, days, acc];
  }
  if (role === 'reception')
    return [
      { to: '/', icon: 'cal', en: 'Schedule', ar: 'المواعيد' },
      { to: '/staff', icon: 'users', en: 'Clinicians', ar: 'الأخصائيين' },
      acc,
    ];
  if (role === 'clinician')
    return [
      { to: '/', icon: 'pulse', en: 'Patients', ar: 'المرضى' },
      { to: '/invite', icon: 'plus', en: 'Invite athlete', ar: 'دعوة رياضي' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  if (kind === 'study')
    return [
      { to: '/', icon: 'flask', en: 'Study', ar: 'الدراسة' },
      { to: '/participants', icon: 'users', en: 'Participants', ar: 'المشاركين' },
      { to: '/data', icon: 'chart', en: 'Data', ar: 'البيانات' },
      { to: '/export', icon: 'upload', en: 'Export', ar: 'التصدير' },
      acc,
    ];
  if (kind === 'university')
    return [
      { to: '/', icon: 'school', en: 'Portfolio', ar: 'المشروعات' },
      { to: '/approvals', icon: 'check', en: 'Approvals', ar: 'الموافقات' },
      { to: '/equipment', icon: 'cal', en: 'Equipment', ar: 'الأجهزة' },
      { to: '/staff', icon: 'users', en: 'Staff', ar: 'الفريق' },
      acc,
    ];
  if (role === 'coach')
    return [
      { to: '/', icon: 'users', en: 'Roster', ar: 'اللاعبين' },
      { to: '/requests', icon: 'share', en: 'Requests', ar: 'الطلبات' },
      { to: '/inbox', icon: 'inbox', en: 'Inbox', ar: 'الوارد' },
      acc,
    ];
  // club, academy, school administration
  return [
    { to: '/', icon: 'chart', en: 'Overview', ar: 'نظرة عامة' },
    { to: '/teams', icon: 'team', en: kind === 'school' ? 'Classes' : 'Squads', ar: kind === 'school' ? 'الفصول' : 'الفرق' },
    { to: '/invites', icon: 'inbox', en: 'Invitations', ar: 'الدعوات', sEn: 'Invites' },
    { to: '/days', icon: 'cal', en: 'Testing days', ar: 'أيام القياس' },
    { to: '/staff', icon: 'users', en: 'Staff', ar: 'الفريق' },
    acc,
  ];
}

/** The bar at the bottom of a phone holds six. The rest is listed on the Account page. */
export function tabsFor(nav: NavItem[]): { bar: NavItem[]; more: NavItem[] } {
  return nav.length > 6 ? { bar: [...nav.slice(0, 5), nav[nav.length - 1]], more: nav.slice(5, -1) } : { bar: nav, more: [] };
}
