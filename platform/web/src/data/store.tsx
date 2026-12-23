import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { seed } from './seed';
import type { AccessGrant, AuditEvent, Booking, DB, GrantAction, Invitation, PassportRecord, Team, Athlete, StudyObservation } from './types';
import { activeMembership, controls, canRead, canDo, reportRecipients, type Session, today } from './access';

// Preview store: keeps everything in this browser (localStorage). Go 2 swaps these
// actions for calls to the real back end with the same names and arguments.

const DB_KEY = 'a360-platform-db-v3';
const SES_KEY = 'a360-platform-session-v1';
const LANG_KEY = 'a360-platform-lang';

export type Lang = 'en' | 'ar';

const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
/** Next short label for an athlete, e.g. T10 after T9. Labels never repeat. */
const nextLabel = (d: DB, athleteId: string, prefix: string) =>
  `${prefix}${Math.max(0, ...d.records.filter((r) => r.athleteId === athleteId && r.label.startsWith(prefix)).map((r) => parseInt(r.label.slice(prefix.length), 10) || 0)) + 1}`;
const day = (offsetDays = 0) => new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);

function load<T>(k: string, fallback: () => T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback();
  } catch {
    return fallback();
  }
}

function save(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable: the preview still works for this visit */ }
}

export interface ImportRow { code: string; date: string; metric: string; value: number; side?: 'L' | 'R'; device?: string }

export interface Store {
  /** demo = sample data in this browser; live = the real database (Supabase). */
  mode: 'demo' | 'live';
  /** live mode: text a sign-in code to this phone. */
  sendCode(phone: string): Promise<boolean>;
  /** live mode: check the code. Returns whether the person still needs to create an account. */
  verifyCode(phone: string, code: string): Promise<'signed_in' | 'needs_account' | 'wrong_code'>;
  busy: boolean;
  db: DB;
  session: Session | null;
  lang: Lang;
  setLang(l: Lang): void;
  tr(en: string, ar: string): string;
  toast: string | null;
  say(msg: string): void;
  // identity
  signIn(accountId: string): void;
  signOut(): void;
  createAccount(input: { name: string; phone: string; kind: 'self' | 'guardian' }): void;
  switchMembership(membershipId: string): void;
  setActiveAthlete(athleteId: string): void;
  createPassport(input: { firstName: string; lastName: string; dob: string; sex: 'F' | 'M'; sport: string; relationship: 'self' | 'guardian' }): Promise<Athlete | null>;
  // grants and invitations
  approveRequest(grantId: string, opts: { itemIds: string[]; expiry: string; actions: GrantAction[] }): void;
  declineRequest(grantId: string): void;
  offerGrant(input: { athleteId: string; recipientAccountId: string; recipientWorkspaceId: string; role: AccessGrant['role']; itemIds: string[]; actions: GrantAction[]; expiry: string; purpose: string }): Promise<string | null>;
  acceptOffer(grantId: string): void;
  revokeGrant(grantId: string): void;
  requestAccess(input: { athleteId: string; types: PassportRecord['type'][]; actions: GrantAction[]; purpose: string; weeks: number; note: string }): void;
  invite(input: { purpose: Invitation['purpose']; contact: string; note: string; athleteId?: string }): Promise<string | null>;
  respondAffiliation(invitationId: string, accept: boolean, shareSummary: boolean): void;
  // bookings
  book(input: { athleteId: string; slotId: string; packageId: string; safetyCheckDone: boolean }): Promise<string | null>;
  cancelBooking(bookingId: string): void;
  checkIn(bookingId: string): void;
  // records
  addRecord(input: Partial<PassportRecord> & { athleteId: string; type: PassportRecord['type']; title: string }): Promise<string | null>;
  publishRecord(recordId: string): void;
  closeEpisode(episodeId: string, endGrant: boolean): void;
  openEpisode(athleteId: string, title: string): void;
  importResults(rows: ImportRow[], fileName: string): Promise<{ created: number; unmatched: string[] }>;
  // institutions
  addTeam(input: Omit<Team, 'id' | 'workspaceId'>): void;
  moveAthlete(athleteId: string, toTeamId: string): void;
  endStaff(membershipId: string): void;
  setTestingDayParticipants(dayId: string, ids: string[]): void;
  // research
  recordObservation(o: Omit<StudyObservation, 'id'>): void;
  requestExport(studyId: string): void;
  withdrawParticipant(enrollmentId: string): void;
  setStudyStatus(studyId: string, status: 'approved' | 'closed' | 'under_review'): void;
  // consents, notifications
  setConsent(athleteId: string, purpose: 'testing' | 'data_processing' | 'research_contact' | 'marketing' | 'photos', on: boolean): void;
  markRead(): void;
  /** Send the report PDF to the person who owns it (the athlete, or the parent of a child). Nobody picks a
   *  contact and staff never see the number. Demo mode sends nothing outside the app. */
  sendReport(input: { athleteId: string; pdf: File }): Promise<{ ok: boolean; simulated?: boolean }>;
  log(e: Omit<AuditEvent, 'id' | 'at' | 'actorAccountId' | 'workspaceId' | 'outcome'> & { outcome?: 'ok' | 'denied' }): void;
  reset(): void;
  // convenience
  read(r: PassportRecord): ReturnType<typeof canRead>;
}

export const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(() => load(DB_KEY, seed));
  const [session, setSession] = useState<Session | null>(() => load<Session | null>(SES_KEY, () => null));
  const [lang, setLangState] = useState<Lang>(() => load<Lang>(LANG_KEY, () => 'en'));
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { save(DB_KEY, JSON.stringify(db)); }, [db]);
  useEffect(() => { save(SES_KEY, JSON.stringify(session)); }, [session]);
  useEffect(() => {
    save(LANG_KEY, JSON.stringify(lang));
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const tr = useCallback((en: string, ar: string) => (lang === 'ar' ? ar : en), [lang]);

  const store = useMemo<Store>(() => {
    const mutate = (fn: (d: DB) => void) => setDb((prev) => { const d = structuredClone(prev); fn(d); return d; });
    const m = () => activeMembership(db, session);
    const audit = (d: DB, e: Omit<AuditEvent, 'id' | 'at' | 'actorAccountId' | 'workspaceId' | 'outcome'> & { outcome?: 'ok' | 'denied' }) => {
      d.audit.unshift({ id: uid('au'), at: today(), actorAccountId: session?.accountId ?? 'anonymous', workspaceId: m()?.workspaceId, outcome: 'ok', ...e });
    };
    const notify = (d: DB, accountId: string, text: string, textAr: string, link?: string) =>
      d.notifications.unshift({ id: uid('n'), accountId, at: today(), text, textAr, read: false, link });
    const name = (accountId: string) => db.accounts.find((a) => a.id === accountId)?.name ?? '';
    const athleteName = (id: string) => { const a = db.athletes.find((x) => x.id === id); return a ? `${a.firstName} ${a.lastName}` : ''; };

    return {
      mode: 'demo' as const, busy: false, db, session, lang, tr, toast,
      sendCode: async () => true,
      verifyCode: async () => 'signed_in' as const,
      setLang: setLangState,
      say: setToast,
      signIn(accountId) {
        const first = db.memberships.find((x) => x.accountId === accountId && x.status === 'active');
        if (!first) return;
        const kids = db.authorities.filter((a) => a.controllerAccountId === accountId && a.verifiedAt && !a.revokedAt);
        setSession({ accountId, membershipId: first.id, activeAthleteId: kids[0]?.athleteId });
        mutate((d) => audit(d, { action: 'sign_in', targetType: 'account', targetId: accountId }));
        location.hash = '#/';
      },
      signOut() { setSession(null); location.hash = '#/'; },
      createAccount(input) {
        const accId = uid('acc'), wsId = uid('ws'), memId = uid('m');
        mutate((d) => {
          d.accounts.push({ id: accId, name: input.name, phone: input.phone, locale: lang, verifiedAt: day() });
          d.workspaces.push({ id: wsId, kind: 'personal', name: input.name });
          d.memberships.push({ id: memId, accountId: accId, workspaceId: wsId, role: input.kind === 'self' ? 'athlete' : 'guardian', status: 'active', start: day() });
          d.audit.unshift({ id: uid('au'), at: today(), actorAccountId: accId, action: 'create', targetType: 'account', targetId: accId, outcome: 'ok' });
        });
        setSession({ accountId: accId, membershipId: memId });
        location.hash = '#/onboard';
      },
      switchMembership(membershipId) {
        // On switch, clear the previous view and recheck the person and role.
        if (!session) return;
        const mm = db.memberships.find((x) => x.id === membershipId && x.accountId === session.accountId && x.status === 'active');
        if (!mm) return;
        setSession({ ...session, membershipId });
        location.hash = '#/';
      },
      setActiveAthlete(athleteId) {
        if (!session || !controls(db, session.accountId, athleteId)) return;
        setSession({ ...session, activeAthleteId: athleteId });
        location.hash = '#/';
      },
      createPassport(input) {
        const n = db.seq;
        const a: Athlete = { id: uid('ath'), code: `A360-${String(n).padStart(4, '0')}`, firstName: input.firstName, lastName: input.lastName, dob: input.dob, sex: input.sex, sports: [input.sport], createdAt: day() };
        mutate((d) => {
          d.seq = n + 1;
          d.athletes.push(a);
          d.authorities.push({ id: uid('au'), athleteId: a.id, controllerAccountId: session!.accountId, relationship: input.relationship, verifiedAt: day() });
          d.consents.push({ id: uid('c'), subjectAthleteId: a.id, givenBy: session!.accountId, purpose: 'data_processing', version: '1.0', grantedAt: day() });
          audit(d, { action: 'create', targetType: 'athlete', targetId: a.id, athleteId: a.id });
        });
        setSession((s) => (s ? { ...s, activeAthleteId: a.id } : s));
        return Promise.resolve(a);
      },
      approveRequest(grantId, opts) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || !controls(d, session!.accountId, g.athleteId)) return;
          Object.assign(g, { status: 'active', itemIds: opts.itemIds, expiry: opts.expiry, actions: opts.actions.filter((a) => a !== 'read_new_tests' || opts.actions.includes('read_new_tests')), approvedBy: session!.accountId, start: day() });
          d.invitations.filter((i) => i.grantId === grantId && i.status === 'pending').forEach((i) => { i.status = 'accepted'; i.usedAt = today(); });
          notify(d, g.recipientAccountId, `${athleteName(g.athleteId)} approved your request (${opts.itemIds.length} items until ${opts.expiry}).`, `${athleteName(g.athleteId)} وافق على طلبك (${opts.itemIds.length} عناصر حتى ${opts.expiry}).`);
          audit(d, { action: 'approve', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      declineRequest(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || !controls(d, session!.accountId, g.athleteId)) return;
          g.status = 'declined';
          d.invitations.filter((i) => i.grantId === grantId).forEach((i) => { i.status = 'declined'; i.usedAt = today(); });
          notify(d, g.recipientAccountId, `${athleteName(g.athleteId)} declined your request.`, `${athleteName(g.athleteId)} رفض طلبك.`);
          audit(d, { action: 'decline', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      offerGrant(input) {
        const g: AccessGrant = { id: uid('g'), ...input, start: day(), approvedBy: session!.accountId, status: 'pending', onwardSharing: false };
        mutate((d) => {
          if (!controls(d, session!.accountId, input.athleteId)) return;
          d.grants.push(g);
          const acc = d.accounts.find((a) => a.id === input.recipientAccountId)!;
          d.invitations.push({ id: uid('inv'), purpose: 'grant_offer', fromAccountId: session!.accountId, fromWorkspaceId: m()!.workspaceId, recipientContact: acc.phone, recipientAccountId: acc.id, athleteId: input.athleteId, grantId: g.id, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' });
          notify(d, acc.id, `${athleteName(input.athleteId)} wants to share ${input.itemIds.length} items with you.`, `${athleteName(input.athleteId)} عايز يشاركك ${input.itemIds.length} عناصر.`);
          audit(d, { action: 'invite', targetType: 'grant', targetId: g.id, athleteId: input.athleteId, reason: 'Offer sent; pending until the recipient accepts' });
        });
        return Promise.resolve(g.id);
      },
      acceptOffer(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || g.recipientAccountId !== session!.accountId) return;
          g.status = 'active';
          d.invitations.filter((i) => i.grantId === grantId).forEach((i) => { i.status = 'accepted'; i.usedAt = today(); });
          d.authorities.filter((a) => a.athleteId === g.athleteId).forEach((a) => notify(d, a.controllerAccountId, `${name(g.recipientAccountId)} accepted your shared items.`, `${name(g.recipientAccountId)} قبل العناصر اللي شاركتها.`));
          audit(d, { action: 'accept', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      revokeGrant(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || !controls(d, session!.accountId, g.athleteId)) return;
          g.status = 'revoked'; g.revokedAt = today();
          d.invitations.filter((i) => i.grantId === grantId && i.status === 'pending').forEach((i) => { i.status = 'revoked'; });
          notify(d, g.recipientAccountId, `Access to ${athleteName(g.athleteId)}'s passport has ended.`, `انتهت صلاحية الوصول لجواز ${athleteName(g.athleteId)}.`);
          audit(d, { action: 'revoke', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      requestAccess(input) {
        const mm = m();
        if (!mm) return;
        mutate((d) => {
          const g: AccessGrant = { id: uid('g'), athleteId: input.athleteId, recipientAccountId: mm.accountId, recipientWorkspaceId: mm.workspaceId, role: mm.role, purpose: input.purpose, itemIds: [], requestedTypes: input.types, actions: input.actions, start: day(), expiry: day(input.weeks * 7), status: 'pending', onwardSharing: false };
          d.grants.push(g);
          d.authorities.filter((a) => a.athleteId === input.athleteId && a.verifiedAt && !a.revokedAt).forEach((a) => {
            const acc = d.accounts.find((x) => x.id === a.controllerAccountId)!;
            d.invitations.push({ id: uid('inv'), purpose: 'access_request', fromAccountId: mm.accountId, fromWorkspaceId: mm.workspaceId, recipientContact: acc.phone, recipientAccountId: acc.id, athleteId: input.athleteId, grantId: g.id, note: input.note, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' });
            notify(d, acc.id, `${name(mm.accountId)} asked for access to your passport.`, `${name(mm.accountId)} طلب صلاحية على جوازك.`, '/inbox');
          });
          audit(d, { action: 'invite', targetType: 'grant', targetId: g.id, athleteId: input.athleteId, reason: 'Access request' });
        });
      },
      invite(input) {
        const mm = m()!;
        const inv: Invitation = { id: uid('inv'), purpose: input.purpose, fromAccountId: mm.accountId, fromWorkspaceId: mm.workspaceId, recipientContact: input.contact, athleteId: input.athleteId, note: input.note, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' };
        mutate((d) => { d.invitations.unshift(inv); audit(d, { action: 'invite', targetType: 'invitation', targetId: inv.id, reason: input.purpose }); });
        return Promise.resolve(inv.id);
      },
      respondAffiliation(invitationId, accept, shareSummary) {
        mutate((d) => {
          const inv = d.invitations.find((i) => i.id === invitationId);
          if (!inv || !inv.athleteId || !controls(d, session!.accountId, inv.athleteId)) return;
          inv.status = accept ? 'accepted' : 'declined'; inv.usedAt = today();
          d.affiliations.filter((a) => a.athleteId === inv.athleteId && a.workspaceId === inv.fromWorkspaceId && a.status === 'pending').forEach((a) => { a.status = accept ? 'accepted' : 'declined'; });
          const g = inv.grantId ? d.grants.find((x) => x.id === inv.grantId) : undefined;
          if (g) {
            if (accept && shareSummary) { g.status = 'active'; g.approvedBy = session!.accountId; g.actions = ['read', 'read_new_tests']; g.start = day(); }
            else g.status = 'declined';
          }
          if (accept) { const td = d.testingDays.find((t) => t.workspaceId === inv.fromWorkspaceId && t.status === 'planned'); if (td && !td.participants.includes(inv.athleteId)) td.participants.push(inv.athleteId); }
          notify(d, inv.fromAccountId, `${athleteName(inv.athleteId)}: invitation ${accept ? 'accepted' : 'declined'}.`, `${athleteName(inv.athleteId)}: الدعوة ${accept ? 'اتقبلت' : 'اترفضت'}.`);
          audit(d, { action: accept ? 'accept' : 'decline', targetType: 'invitation', targetId: invitationId, athleteId: inv.athleteId });
        });
      },
      book(input) {
        const b: Booking = { id: uid('bk'), athleteId: input.athleteId, bookedBy: session!.accountId, slotId: input.slotId, packageId: input.packageId, status: 'confirmed', createdAt: day(), payment: 'pay_at_lab', safetyCheckDone: input.safetyCheckDone };
        mutate((d) => {
          const sl = d.slots.find((x) => x.id === input.slotId);
          if (!sl || sl.booked >= sl.capacity) return;
          sl.booked += 1;
          d.bookings.push(b);
          audit(d, { action: 'create', targetType: 'booking', targetId: b.id, athleteId: input.athleteId });
        });
        return Promise.resolve(b.id);
      },
      cancelBooking(bookingId) {
        mutate((d) => {
          const b = d.bookings.find((x) => x.id === bookingId);
          if (!b || b.status === 'cancelled') return;
          b.status = 'cancelled';
          const sl = d.slots.find((x) => x.id === b.slotId); if (sl) sl.booked = Math.max(0, sl.booked - 1);
          audit(d, { action: 'update', targetType: 'booking', targetId: bookingId, athleteId: b.athleteId, reason: 'Cancelled' });
        });
      },
      checkIn(bookingId) {
        mutate((d) => {
          const b = d.bookings.find((x) => x.id === bookingId); if (!b) return;
          b.status = 'checked_in';
          audit(d, { action: 'check_in', targetType: 'booking', targetId: bookingId, athleteId: b.athleteId });
        });
      },
      addRecord(input) {
        const mm = m();
        if (!mm || !session) return Promise.resolve(null);
        const isOwner = controls(db, session.accountId, input.athleteId) && (mm.role === 'athlete' || mm.role === 'guardian');
        const need: Partial<Record<PassportRecord['type'], GrantAction>> = { goal: 'write_goal', training_note: 'write_training_note', progress_update: 'write_training_note', clinical_note: 'write_episode', assessment: 'write_episode', summary: 'write_episode' };
        const action = need[input.type];
        const lab = mm.role === 'tester' && (input.type === 'test_result' || input.type === 'report');
        if (!lab && !(isOwner && input.type === 'goal') && !(action && canDo(db, session, input.athleteId, action))) {
          mutate((d) => audit(d, { action: 'deny', targetType: 'record', targetId: input.type, athleteId: input.athleteId, outcome: 'denied', reason: 'No grant for this action' }));
          setToast(tr('Not allowed: no active grant for this action.', 'غير مسموح: لا يوجد تصريح ساري لهذا الإجراء.'));
          return Promise.resolve(null);
        }
        const prefix: Record<string, string> = { test_result: 'T', report: 'R', goal: 'G', training_note: 'N', progress_update: 'U', clinical_note: 'N', assessment: 'A', summary: 'S' };
        const r: PassportRecord = {
          id: uid('r'), label: nextLabel(db, input.athleteId, prefix[input.type]), authorAccountId: mm.accountId, workspaceId: mm.workspaceId, version: 1,
          visibility: input.type === 'goal' || input.type === 'progress_update' ? 'published' : 'private', date: day(),
          source: isOwner ? 'self' : lab ? 'lab' : 'professional', ...input,
        } as PassportRecord;
        if (r.visibility === 'published') r.publishedAt = day();
        mutate((d) => {
          d.records.push(r);
          audit(d, { action: 'create', targetType: 'record', targetId: r.id, athleteId: r.athleteId });
          if (r.visibility === 'published' && !isOwner) d.authorities.filter((a) => a.athleteId === r.athleteId).forEach((a) => notify(d, a.controllerAccountId, `${name(mm.accountId)} added "${r.title}".`, `${name(mm.accountId)} أضاف "${r.title}".`, '/passport'));
        });
        return Promise.resolve(r.id);
      },
      publishRecord(recordId) {
        mutate((d) => {
          const r = d.records.find((x) => x.id === recordId);
          if (!r || r.authorAccountId !== session!.accountId) return;
          r.visibility = 'published'; r.publishedAt = day();
          d.authorities.filter((a) => a.athleteId === r.athleteId).forEach((a) => notify(d, a.controllerAccountId, `New on your passport: ${r.title}.`, `جديد في جوازك: ${r.title}.`, '/passport'));
          audit(d, { action: 'publish', targetType: 'record', targetId: recordId, athleteId: r.athleteId });
        });
      },
      openEpisode(athleteId, title) {
        const mm = m();
        if (!mm || !canDo(db, session, athleteId, 'write_episode')) { setToast(tr('A clinical grant is needed first.', 'محتاج تصريح علاجي الأول.')); return; }
        mutate((d) => {
          const n = d.episodes.filter((e) => e.athleteId === athleteId).length + 1;
          const ep = { id: uid('ep'), label: `E${n + 6}`, athleteId, workspaceId: mm.workspaceId, clinicianAccountId: mm.accountId, title, openedAt: day(), status: 'open' as const };
          d.episodes.push(ep);
          audit(d, { action: 'create', targetType: 'episode', targetId: ep.id, athleteId });
        });
      },
      closeEpisode(episodeId, endGrant) {
        mutate((d) => {
          const ep = d.episodes.find((e) => e.id === episodeId);
          if (!ep || ep.clinicianAccountId !== session!.accountId) return;
          ep.status = 'closed'; ep.closedAt = day();
          if (endGrant) d.grants.filter((g) => g.episodeId === episodeId && g.status === 'active').forEach((g) => { g.status = 'revoked'; g.revokedAt = today(); });
          audit(d, { action: 'update', targetType: 'episode', targetId: episodeId, athleteId: ep.athleteId, reason: endGrant ? 'Closed and clinical grant ended' : 'Closed' });
        });
      },
      importResults(rows, fileName) {
        const unmatched: string[] = [];
        const groups = new Map<string, ImportRow[]>();
        rows.forEach((r) => {
          const a = db.athletes.find((x) => x.code === r.code);
          if (!a) { if (!unmatched.includes(r.code)) unmatched.push(r.code); return; }
          const k = `${a.id}|${r.date}`;
          groups.set(k, [...(groups.get(k) ?? []), r]);
        });
        mutate((d) => {
          groups.forEach((rs, k) => {
            const [athleteId, date] = k.split('|');
            const a = d.athletes.find((x) => x.id === athleteId)!;
            d.records.push({ id: uid('r'), label: nextLabel(d, athleteId, 'T'), athleteId, type: 'test_result', title: 'Assessment', authorAccountId: session!.accountId, workspaceId: m()!.workspaceId, version: 1, visibility: 'private', date, sport: a.sports[0], values: rs.map((r) => ({ metric: r.metric, value: r.value, side: r.side })), source: 'lab', device: rs[0].device ?? 'TecnoBody' });
          });
          audit(d, { action: 'import', targetType: 'file', targetId: fileName, reason: `${rows.length} rows, ${groups.size} sessions, ${unmatched.length} unmatched` });
        });
        return Promise.resolve({ created: groups.size, unmatched });
      },
      addTeam(input) {
        mutate((d) => { d.teams.push({ id: uid('tm'), workspaceId: m()!.workspaceId, ...input }); audit(d, { action: 'create', targetType: 'team', targetId: input.name }); });
      },
      moveAthlete(athleteId, toTeamId) {
        mutate((d) => {
          const ws = m()!.workspaceId;
          const af = d.affiliations.find((a) => a.athleteId === athleteId && a.workspaceId === ws && a.status === 'accepted');
          if (!af) return;
          const fromCoach = d.teams.find((t) => t.id === af.teamId)?.coachAccountId;
          af.teamId = toTeamId;
          // Old team permissions end; the new coach must request their own.
          if (fromCoach) d.grants.filter((g) => g.athleteId === athleteId && g.recipientAccountId === fromCoach && g.recipientWorkspaceId === ws && g.status === 'active').forEach((g) => { g.status = 'revoked'; g.revokedAt = today(); });
          audit(d, { action: 'update', targetType: 'affiliation', targetId: af.id, athleteId, reason: 'Moved squad; old team grants ended' });
        });
      },
      endStaff(membershipId) {
        mutate((d) => {
          const mm = d.memberships.find((x) => x.id === membershipId); if (!mm) return;
          mm.status = 'ended'; mm.end = day();
          audit(d, { action: 'update', targetType: 'membership', targetId: membershipId, reason: 'Staff access ended' });
        });
      },
      setTestingDayParticipants(dayId, ids) {
        mutate((d) => { const t = d.testingDays.find((x) => x.id === dayId); if (t) t.participants = ids; });
      },
      recordObservation(o) {
        mutate((d) => {
          const ex = d.observations.find((x) => x.enrollmentId === o.enrollmentId && x.visit === o.visit && x.metric === o.metric);
          if (ex) ex.value = o.value; else d.observations.push({ id: uid('obs'), ...o });
        });
      },
      requestExport(studyId) {
        mutate((d) => audit(d, { action: 'export', targetType: 'study', targetId: studyId, reason: 'Coded dataset export requested; awaiting release review' }));
      },
      withdrawParticipant(enrollmentId) {
        mutate((d) => { const e = d.enrollments.find((x) => x.id === enrollmentId); if (e) e.status = 'withdrawn'; audit(d, { action: 'update', targetType: 'enrollment', targetId: enrollmentId, reason: 'Withdrawn; no new collection' }); });
      },
      setStudyStatus(studyId, status) {
        mutate((d) => { const s = d.studies.find((x) => x.id === studyId); if (s) s.status = status; audit(d, { action: 'update', targetType: 'study', targetId: studyId, reason: status }); });
      },
      setConsent(athleteId, purpose, on) {
        mutate((d) => {
          if (!controls(d, session!.accountId, athleteId)) return;
          const c = d.consents.find((x) => x.subjectAthleteId === athleteId && x.purpose === purpose);
          if (c) { if (on) { c.grantedAt = day(); delete c.withdrawnAt; } else c.withdrawnAt = day(); }
          else if (on) d.consents.push({ id: uid('c'), subjectAthleteId: athleteId, givenBy: session!.accountId, purpose, version: '1.0', grantedAt: day() });
          audit(d, { action: 'update', targetType: 'consent', targetId: purpose, athleteId, reason: on ? 'Given' : 'Withdrawn' });
        });
      },
      markRead() { mutate((d) => d.notifications.forEach((n) => { if (n.accountId === session?.accountId) n.read = true; })); },
      async sendReport({ athleteId }) {
        const to = reportRecipients(db, athleteId);
        if (!to.length) return { ok: false };
        mutate((d) => {
          to.filter((id) => id !== session?.accountId).forEach((id) => notify(d, id, `The lab sent ${athleteName(athleteId)}'s report PDF. (Preview: no WhatsApp message was sent.)`, `المعمل بعت تقرير ${athleteName(athleteId)} PDF. (تجربة: مفيش رسالة واتساب اتبعتت.)`, `/report/${athleteId}`));
          audit(d, { action: 'send', targetType: 'report', targetId: athleteId, athleteId, reason: 'Preview: simulated' });
        });
        return { ok: true, simulated: true };
      },
      log(e) { mutate((d) => audit(d, e)); },
      reset() { try { localStorage.removeItem(DB_KEY); } catch { /* ignore */ } setDb(seed()); setSession(null); location.hash = '#/'; },
      read: (r: PassportRecord) => canRead(db, session, r),
    };
  }, [db, session, lang, tr, toast]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}
