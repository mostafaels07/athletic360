import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { seed } from './seed';
import type { AccessGrant, AuditEvent, Booking, ContentReport, DB, GrantAction, Invitation, PassportRecord, PushKind, RecordValue, Role, ScheduleRule, Team, Athlete, StudyObservation, StudyText } from './types';
import { applyRule, bookingProblem, cairoToUtc, fillSlots, managesSchedule, overlaps, syncBlocked } from './schedule';
import { activeMembership, blockedByFamily, controls, canRead, canDo, labTeam, mayPublish, mayShare, mayStore, reportRecipients, sentTo, shown, studyOpen, studyTextOk, type Session, today, wantsStudies } from './access';
import { cleanName, normalisePhone, samePhone } from './text';
import { eraseAccount, planDeletion, type DeletionPlan } from './deletion';
import { demo, linkInfo, newAccount, newPassport, STAFF_ROLES, type Kit, type LinkInfo, type NewOrg, type NewPerson } from './invites';
import type { Brand } from './brand';
import { showDemoNews } from './push';

// Preview store: keeps everything in this browser (localStorage). Go 2 swaps these
// actions for calls to the real back end with the same names and arguments.

const DB_KEY = 'a360-platform-db-v7';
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
/** New drafts, drafts of the same day that got more values, values that were already stored, and IDs left out. */
export interface ImportResult { created: number; added: number; same: number; unmatched: string[] }

export interface Store {
  /** demo = sample data in this browser; live = the real database (Supabase). */
  mode: 'demo' | 'live';
  /** live mode: text a sign-in code to this phone. */
  sendCode(phone: string): Promise<boolean>;
  /** Checks the code. Returns whether the person still needs to create an account. */
  verifyCode(phone: string, code: string): Promise<'signed_in' | 'needs_account' | 'wrong_code'>;
  /** The number that was just confirmed with a code and has no account yet. */
  confirmed: string | null;
  /** live mode: reads again what somebody is waiting for on the page of an invitation. */
  refresh(): void;
  busy: boolean;
  /** live mode: the connection dropped. What was loaded before stays on the screen. */
  offline: boolean;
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
  /** What deleting this account would remove and keep. */
  deletionPlan(): Promise<DeletionPlan | null>;
  /** Deletes this account for good and signs out. */
  deleteAccount(): Promise<boolean>;
  createAccount(input: { name: string; phone: string; kind: 'self' | 'guardian' }): void;
  switchMembership(membershipId: string): void;
  /** Whose passport is open. Then to that page, or home. */
  setActiveAthlete(athleteId: string, page?: string): void;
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
  // invitation links (invites.ts). Sent by people from their own WhatsApp, never by the platform. Each is false or null when refused.
  /** Who made this link. Works signed out. 'error': could not ask. */
  linkInfo(code: string): Promise<LinkInfo | null | 'error'>;
  /** The open link of an organisation or one of its teams, new or with more time. */
  makeInviteLink(workspaceId: string, teamId: string | undefined, days: number): Promise<string | null>;
  stopInviteLink(linkId: string): Promise<boolean>;
  decideJoins(requestIds: string[], accept: boolean, teamId?: string): Promise<boolean>;
  /** A private link for one number, from a clinician or an organisation's office. */
  invitePerson(input: { name: string; contact: string; note: string }): Promise<string | null>;
  cancelInvitation(invitationId: string): Promise<boolean>;
  /** Switches to the person's own space, and makes one for somebody who only has a work role. */
  openOwnSpace(kind: 'self' | 'guardian'): Promise<boolean>;
  requestJoin(code: string, athleteIds: string[]): Promise<boolean>;
  withdrawJoin(requestId: string): Promise<boolean>;
  respondLink(invitationId: string, athleteIds: string[], accept: boolean): Promise<boolean>;
  /** From the page of an invitation: the account if there is none yet, the passport, and the request or the yes. All of it or nothing. */
  joinNew(code: string, person: NewPerson): Promise<boolean>;
  /** An organisation's own logo and colour. Its office changes them, and the lab team for all. */
  brandOf(workspaceId: string): Promise<Brand | null>;
  saveBrand(workspaceId: string, brand: Brand): Promise<boolean>;
  /** Lab team: a new academy, club, school or group, with a private link for its administrator. */
  addOrganisation(org: NewOrg): Promise<{ workspaceId: string; invitationId: string } | null>;
  /** A private link that gives one number a role in an organisation, and the answer to it. */
  inviteOrgStaff(input: { workspaceId: string; role: Role; name: string; contact: string }): Promise<string | null>;
  answerStaffLink(code: string, accept: boolean, name: string): Promise<boolean>;
  /** Preview only: the organisation says yes, so that one person can see the whole way. */
  previewYes(requestIds: string[]): void;
  /** The family leaves an organisation, or its office takes an athlete off the list. Its people lose their access. */
  endAffiliation(affiliationId: string): Promise<boolean>;
  // bookings
  book(input: { athleteId: string; slotId: string; packageId: string; safetyCheckDone: boolean }): Promise<string | null>;
  cancelBooking(bookingId: string): void;
  checkIn(bookingId: string): void;
  // schedule: only for head office and the people it put in charge of that location (see data/schedule.ts)
  saveScheduleRule(rule: ScheduleRule): Promise<boolean>;
  addSlot(input: { locationId: string; day: string; time: string; minutes: number; capacity: number }): Promise<boolean>;
  setSlotCapacity(slotId: string, capacity: number): void;
  blockTime(input: { locationId: string; start: string; end: string; reason?: string }): Promise<boolean>;
  unblockTime(blockId: string): void;
  /** Move or cancel someone's booking. They are told in the app and on WhatsApp. */
  moveBooking(bookingId: string, slotId: string): Promise<boolean>;
  // lab team: head office only
  setScheduleManager(accountId: string, locationId: string, on: boolean): void;
  addLocation(input: { name: string; nameAr: string; area: string; areaAr: string }): Promise<boolean>;
  inviteStaff(input: { contact: string; role: Role; locationIds: string[] }): Promise<boolean>;
  respondStaff(invitationId: string, accept: boolean): void;
  // records
  addRecord(input: Partial<PassportRecord> & { athleteId: string; type: PassportRecord['type']; title: string }): Promise<string | null>;
  /** Publishing a lab test also tells its owner on WhatsApp: the athlete, or the parent of a child. */
  publishRecord(recordId: string): Promise<MessageState>;
  closeEpisode(episodeId: string, endGrant: boolean): void;
  openEpisode(athleteId: string, title: string): void;
  /** null when nothing was saved. */
  importResults(rows: ImportRow[], fileName: string): Promise<ImportResult | null>;
  // institutions
  addTeam(input: Omit<Team, 'id' | 'workspaceId'>): void;
  moveAthlete(athleteId: string, toTeamId: string): void;
  endStaff(membershipId: string): void;
  setTestingDayParticipants(dayId: string, ids: string[]): void;
  requestTestingDay(note: string): Promise<boolean>;
  // report and block: head office reads the reports; a blocked person is not told
  reportContent(type: ContentReport['targetType'], id: string, reason: ContentReport['reason'], note: string): Promise<boolean>;
  closeReport(reportId: string, remove: boolean): void;
  setBlock(accountId: string, on: boolean): Promise<boolean>;
  // research
  /** What people read before they join, in one language. A changed text needs a new version. */
  saveStudyInfo(studyId: string, lang: Lang, text: StudyText, version: string): Promise<boolean>;
  respondStudy(invitationId: string, athleteId: string, accept: boolean): void;
  leaveStudy(enrollmentId: string): void;
  recordObservation(o: Omit<StudyObservation, 'id'>): void;
  requestExport(studyId: string): void;
  withdrawParticipant(enrollmentId: string): void;
  setStudyStatus(studyId: string, status: 'approved' | 'closed' | 'under_review'): void;
  // consents, notifications
  setConsent(athleteId: string, purpose: 'testing' | 'data_processing' | 'research_contact' | 'marketing' | 'photos', on: boolean): void;
  markRead(): void;
  /** Which kinds of news go to the phone (see push.ts). */
  setPushKind(kind: PushKind, on: boolean): void;
  log(e: Omit<AuditEvent, 'id' | 'at' | 'actorAccountId' | 'workspaceId' | 'outcome'> & { outcome?: 'ok' | 'denied' }): void;
  reset(): void;
  /** The lab holds only recent results; opening an athlete reads their older ones. */
  openAthlete(athleteId: string): void;
  // convenience
  read(r: PassportRecord): ReturnType<typeof canRead>;
}

/** The WhatsApp message after publishing: `simulated` in demo mode, `none` when there is nothing to tell. */
export type MessageState = 'simulated' | 'sent' | 'waiting' | 'none' | 'failed';

export const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(() => {
    const d = load(DB_KEY, seed);
    d.scheduleRules.forEach((r) => fillSlots(d, r.locationId)); // keep the coming weeks open
    return d;
  });
  const [session, setSession] = useState<Session | null>(() => load<Session | null>(SES_KEY, () => null));
  const [lang, setLangState] = useState<Lang>(() => load<Lang>(LANG_KEY, () => 'en'));
  const [toast, setToast] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);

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

  // What one sample person does also reaches the phone of another who turned notifications on in this browser.
  const told = useRef(new Set(db.notifications.map((n) => n.id)));
  useEffect(() => {
    for (const n of db.notifications) if (!told.current.has(n.id)) { told.current.add(n.id); void showDemoNews(n, db, lang); }
  }, [db, lang]);

  const view = useMemo(() => shown(db, session, lang), [db, session, lang]);
  const store = useMemo<Store>(() => {
    const mutate = (fn: (d: DB) => void) => setDb((prev) => { const d = structuredClone(prev); fn(d); return d; });
    const m = () => activeMembership(db, session);
    const audit = (d: DB, e: Omit<AuditEvent, 'id' | 'at' | 'actorAccountId' | 'workspaceId' | 'outcome'> & { outcome?: 'ok' | 'denied' }) => {
      d.audit.unshift({ id: uid('au'), at: today(), actorAccountId: session?.accountId ?? 'anonymous', workspaceId: m()?.workspaceId, outcome: 'ok', ...e });
    };
    const notify = (d: DB, accountId: string, text: string, textAr: string, link?: string, athleteId?: string) => {
      const from = session?.accountId;
      if (accountId === 'acc_deleted' || d.accountBlocks.some((b) => b.accountId === accountId && b.blockedAccountId === from)) return;
      d.notifications.unshift({ id: uid('n'), accountId, at: today(), text, textAr, read: false, link, fromAccountId: from, athleteId });
    };
    const tellFamily = (d: DB, athleteId: string, text: string, textAr: string) => {
      d.authorities.filter((a) => a.athleteId === athleteId && controls(d, a.controllerAccountId, athleteId)).forEach((a) => notify(d, a.controllerAccountId, text, textAr, '/access', athleteId));
    };
    const tellFamilyAccess = (d: DB, g: AccessGrant) => tellFamily(d, g.athleteId,
      `The Athlete 360° lab gave ${name(g.recipientAccountId)} access to ${athleteName(g.athleteId)}'s passport until ${g.expiry}. You can end it any time.`,
      `معمل Athlete 360° إدى ${name(g.recipientAccountId)} صلاحية على جواز ${athleteName(g.athleteId)} حتى ${g.expiry}. تقدر تنهيها في أي وقت.`);
    const headOffice = (d: DB) => [...new Set(d.memberships.filter((x) => x.role === 'lab_admin' && x.status === 'active').map((x) => x.accountId))];
    const mayRun = (locationId?: string) => {
      if (locationId && managesSchedule(db, session, locationId)) return true;
      setToast(tr('Only the person in charge of this location can change it.', 'المسؤول عن المكان ده بس هو اللي يقدر يغيره.'));
      return false;
    };
    const head = () => m()?.role === 'lab_admin';
    const slotText = (d: DB, slotId: string, l: 'en' | 'ar') => { const x = d.slots.find((y) => y.id === slotId); return x ? new Date(x.start).toLocaleString(l === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }) : ''; };
    const name = (accountId: string) => db.accounts.find((a) => a.id === accountId)?.name ?? '';
    const athleteName = (id: string) => { const a = db.athletes.find((x) => x.id === id); return a ? `${a.firstName} ${a.lastName}` : ''; };

    /** Runs one of the invitation actions on a copy, keeps the copy when it was allowed. */
    const run = async <T,>(fn: (d: DB, kit: Kit) => T): Promise<T> => {
      const kit: Kit = { session, notify, audit: (x, e) => audit(x, { actorAccountId: kit.session?.accountId, ...e } as Parameters<typeof audit>[1]) }, d = structuredClone(db), r = fn(d, kit);
      if (!r) { setToast(tr('Not allowed.', 'غير مسموح.')); return r; }
      setDb(d);
      if (kit.session !== session) { setSession(kit.session); setConfirmed(null); }
      return r;
    };

    return {
      mode: 'demo' as const, busy: false, offline: false, db: view, session, lang, tr, toast,
      confirmed, refresh() { /* nothing to read again */ },
      sendCode: async () => true,
      async verifyCode(phone, code) {
        if (!/^\d{6}$/.test(code)) return 'wrong_code';
        const acc = db.accounts.find((a) => samePhone(a.phone, phone));
        if (!acc) { setConfirmed(normalisePhone(phone)); return 'needs_account'; }
        this.signIn(acc.id);
        return 'signed_in';
      },
      setLang: setLangState,
      say: setToast,
      signIn(accountId) {
        const first = db.memberships.find((x) => x.accountId === accountId && x.status === 'active');
        if (!first) return;
        const kids = db.authorities.filter((a) => a.controllerAccountId === accountId && a.verifiedAt && !a.revokedAt);
        setSession({ accountId, membershipId: first.id, activeAthleteId: kids[0]?.athleteId });
        mutate((d) => audit(d, { action: 'sign_in', targetType: 'account', targetId: accountId }));
      },
      signOut() { setSession(null); location.hash = '#/'; },
      async deletionPlan() { return planDeletion(db, session!.accountId); },
      async deleteAccount() {
        const me = session!.accountId;
        if (planDeletion(db, me).headOffice) return false;
        mutate((d) => {
          eraseAccount(d, me, (...n) => notify(d, ...n));
          d.audit.unshift({ id: uid('au'), at: today(), actorAccountId: 'acc_deleted', action: 'delete', targetType: 'account', targetId: 'acc_deleted', outcome: 'ok' });
        });
        setSession(null);
        return true;
      },
      createAccount(input) {
        void run((d, kit) => newAccount(d, kit, { name: input.name, phone: input.phone, lang, role: input.kind === 'self' ? 'athlete' : 'guardian' }));
        if (!location.hash.startsWith('#/join/')) location.hash = '#/onboard';
      },
      switchMembership(membershipId) {
        // On switch, clear the previous view and recheck the person and role.
        if (!session) return;
        const mm = db.memberships.find((x) => x.id === membershipId && x.accountId === session.accountId && x.status === 'active');
        if (!mm) return;
        setSession({ ...session, membershipId });
        location.hash = '#/';
      },
      setActiveAthlete(athleteId, page = '/') {
        if (!session || !controls(db, session.accountId, athleteId)) return;
        setSession({ ...session, activeAthleteId: athleteId });
        location.hash = '#' + page;
      },
      createPassport(input) {
        return run((d, kit) => newPassport(d, kit, input));
      },
      approveRequest(grantId, opts) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || g.status !== 'pending' || !mayShare(d, session, g.athleteId) || (labTeam(d, session) && blockedByFamily(d, g.athleteId, g.recipientAccountId))) return;
          Object.assign(g, { status: 'active', itemIds: opts.itemIds, expiry: opts.expiry, actions: opts.actions.filter((a) => a !== 'read_new_tests' || opts.actions.includes('read_new_tests')), approvedBy: session!.accountId, start: day() });
          d.invitations.filter((i) => i.grantId === grantId && i.status === 'pending').forEach((i) => { i.status = 'accepted'; i.usedAt = today(); });
          notify(d, g.recipientAccountId, `${athleteName(g.athleteId)}: your request was approved (${opts.itemIds.length} items until ${opts.expiry}).`, `${athleteName(g.athleteId)}: طلبك اتوافق عليه (${opts.itemIds.length} عناصر حتى ${opts.expiry}).`);
          if (labTeam(d, session)) tellFamilyAccess(d, g);
          audit(d, { action: 'approve', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      declineRequest(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || g.status !== 'pending' || !mayShare(d, session, g.athleteId)) return;
          g.status = 'declined';
          d.invitations.filter((i) => i.grantId === grantId).forEach((i) => { i.status = 'declined'; i.usedAt = today(); });
          notify(d, g.recipientAccountId, `${athleteName(g.athleteId)}: your request was declined.`, `${athleteName(g.athleteId)}: طلبك اترفض.`);
          audit(d, { action: 'decline', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      offerGrant(input) {
        if (labTeam(db, session) && blockedByFamily(db, input.athleteId, input.recipientAccountId)) { setToast(tr('Not allowed: the athlete or guardian blocked this person', 'غير مسموح: الرياضي أو ولي الأمر عمل حظر للشخص ده')); return Promise.resolve(null); }
        const g: AccessGrant = { id: uid('g'), ...input, start: day(), approvedBy: session!.accountId, status: 'pending', onwardSharing: false };
        mutate((d) => {
          if (labTeam(d, session)) { // the lab team gives access at once, and the family is told
            if (blockedByFamily(d, g.athleteId, g.recipientAccountId)) return;
            g.status = 'active'; d.grants.push(g);
            notify(d, g.recipientAccountId, `The Athlete 360° lab gave you access to ${athleteName(g.athleteId)}'s passport until ${g.expiry}.`, `معمل Athlete 360° إداك صلاحية على جواز ${athleteName(g.athleteId)} حتى ${g.expiry}.`);
            tellFamilyAccess(d, g);
            audit(d, { action: 'approve', targetType: 'grant', targetId: g.id, athleteId: g.athleteId, reason: 'Given by the lab team' });
            return;
          }
          if (!controls(d, session!.accountId, input.athleteId)) return;
          d.grants.push(g);
          const acc = d.accounts.find((a) => a.id === input.recipientAccountId)!;
          d.invitations.push({ id: uid('inv'), purpose: 'grant_offer', fromAccountId: session!.accountId, fromWorkspaceId: m()!.workspaceId, recipientContact: '', recipientAccountId: acc.id, athleteId: input.athleteId, grantId: g.id, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' });
          notify(d, acc.id, `${athleteName(input.athleteId)} wants to share ${input.itemIds.length} items with you.`, `${athleteName(input.athleteId)} عايز يشاركك ${input.itemIds.length} عناصر.`);
          audit(d, { action: 'invite', targetType: 'grant', targetId: g.id, athleteId: input.athleteId, reason: 'Offer sent; pending until the recipient accepts' });
        });
        return Promise.resolve(g.id);
      },
      acceptOffer(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || g.recipientAccountId !== session!.accountId || g.status !== 'pending' || !g.approvedBy || !controls(d, g.approvedBy, g.athleteId)) return; // an offer from the owner, never one's own request
          g.status = 'active';
          d.invitations.filter((i) => i.grantId === grantId).forEach((i) => { i.status = 'accepted'; i.usedAt = today(); });
          d.authorities.filter((a) => a.athleteId === g.athleteId).forEach((a) => notify(d, a.controllerAccountId, `${name(g.recipientAccountId)} accepted your shared items.`, `${name(g.recipientAccountId)} قبل العناصر اللي شاركتها.`, undefined, g.athleteId));
          audit(d, { action: 'accept', targetType: 'grant', targetId: grantId, athleteId: g.athleteId });
        });
      },
      revokeGrant(grantId) {
        mutate((d) => {
          const g = d.grants.find((x) => x.id === grantId);
          if (!g || !mayShare(d, session, g.athleteId)) return;
          g.status = 'revoked'; g.revokedAt = today();
          d.invitations.filter((i) => i.grantId === grantId && i.status === 'pending').forEach((i) => { i.status = 'revoked'; });
          notify(d, g.recipientAccountId, `Access to ${athleteName(g.athleteId)}'s passport has ended.`, `انتهت صلاحية الوصول لجواز ${athleteName(g.athleteId)}.`);
          if (labTeam(d, session)) tellFamily(d, g.athleteId, `The Athlete 360° lab ended ${name(g.recipientAccountId)}'s access to ${athleteName(g.athleteId)}'s passport.`, `معمل Athlete 360° أنهى صلاحية ${name(g.recipientAccountId)} على جواز ${athleteName(g.athleteId)}.`);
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
            d.invitations.push({ id: uid('inv'), purpose: 'access_request', fromAccountId: mm.accountId, fromWorkspaceId: mm.workspaceId, recipientContact: '', recipientAccountId: acc.id, athleteId: input.athleteId, grantId: g.id, note: input.note, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' });
            notify(d, acc.id, `${name(mm.accountId)} asked for access to your passport.`, `${name(mm.accountId)} طلب صلاحية على جوازك.`, '/inbox', input.athleteId);
          });
          audit(d, { action: 'invite', targetType: 'grant', targetId: g.id, athleteId: input.athleteId, reason: 'Access request' });
        });
      },
      invite(input) {
        const mm = m()!;
        const to = db.accounts.find((a) => samePhone(a.phone, input.contact))?.id;
        const inv: Invitation = { id: uid('inv'), purpose: input.purpose, fromAccountId: mm.accountId, fromWorkspaceId: mm.workspaceId, recipientContact: input.contact, recipientAccountId: to, athleteId: input.athleteId, note: input.note, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' };
        mutate((d) => {
          d.invitations.unshift(inv);
          if (to && input.purpose === 'study' && wantsStudies(d, to)) notify(d, to, 'You are invited to take part in a study.', 'إنت مدعو تشارك في دراسة.', '/inbox');
          audit(d, { action: 'invite', targetType: 'invitation', targetId: inv.id, reason: input.purpose });
        });
        return Promise.resolve(inv.id);
      },
      async linkInfo(code) { return linkInfo(db, session, code, confirmed); },
      makeInviteLink: (ws, team, days) => run((d, kit) => demo.makeLink(d, kit, ws, team, days)),
      stopInviteLink: (id) => run((d, kit) => demo.stopLink(d, kit, id)),
      decideJoins: (ids, ok, team) => run((d, kit) => demo.decide(d, kit, ids, ok, team)),
      invitePerson: (i) => run((d, kit) => demo.invitePerson(d, kit, i)),
      cancelInvitation: (id) => run((d, kit) => demo.cancel(d, kit, id)),
      openOwnSpace: (kind) => run((d, kit) => { kit.session = { ...session!, membershipId: demo.ownSpace(d, kit, kind) }; return true; }),
      requestJoin: (code, ids) => run((d, kit) => demo.ask(d, kit, code, ids)),
      withdrawJoin: (id) => run((d, kit) => demo.withdraw(d, kit, id)),
      respondLink: (id, ids, ok) => run((d, kit) => demo.respond(d, kit, id, ids, ok)),
      endAffiliation: (id) => run((d, kit) => demo.leave(d, kit, id)),
      joinNew: (code, person) => run((d, kit) => demo.joinNew(d, kit, code, confirmed, person, lang)),
      async brandOf(workspaceId) { const b = db.brands.find((x) => x.workspaceId === workspaceId); return b ? { colour: b.colour, logo: b.logo, plate: b.plate } : null; },
      saveBrand: (workspaceId, brand) => run((d, kit) => demo.saveBrand(d, kit, workspaceId, brand)),
      addOrganisation: (org) => run((d, kit) => demo.addOrg(d, kit, org)),
      inviteOrgStaff: (i) => run((d, kit) => demo.inviteStaff(d, kit, i)),
      answerStaffLink: (code, accept, name) => run((d, kit) => demo.answerStaff(d, kit, code, confirmed, accept, name, lang)),
      previewYes(ids) {
        void run((d, kit) => {
          const office = d.memberships.find((x) => x.workspaceId === d.joinRequests.find((j) => j.id === ids[0])?.workspaceId && x.role === 'admin' && x.status === 'active');
          return !!office && demo.decide(d, { ...kit, session: { accountId: office.accountId, membershipId: office.id } }, ids, true);
        });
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
          if (!sl || sl.blocked || sl.booked >= sl.capacity || Date.parse(sl.start) <= Date.now() || bookingProblem(d, input.athleteId, input.slotId)) return;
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
          const own = controls(d, session!.accountId, b.athleteId) || b.bookedBy === session!.accountId;
          if (!own && !managesSchedule(d, session, d.slots.find((x) => x.id === b.slotId)?.locationId ?? '')) return;
          b.status = 'cancelled';
          if (!own) reportRecipients(d, b.athleteId).forEach((id) => notify(d, id, `${athleteName(b.athleteId)}'s session on ${slotText(d, b.slotId, 'en')} was cancelled by the lab. Please book a new time.`, `جلسة ${athleteName(b.athleteId)} يوم ${slotText(d, b.slotId, 'ar')} اتلغت من المعمل. من فضلك احجز ميعاد جديد.`, '/book', b.athleteId));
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
      async saveScheduleRule(rule) {
        if (!mayRun(rule.locationId)) return false;
        mutate((d) => { applyRule(d, rule); audit(d, { action: 'update', targetType: 'schedule', targetId: rule.locationId, reason: 'Opening hours' }); });
        return true;
      },
      async addSlot(i) {
        if (!mayRun(i.locationId)) return false;
        const start = cairoToUtc(i.day, i.time), a = Date.parse(start);
        if (a <= Date.now()) { setToast(tr('That time has passed.', 'الميعاد ده عدى.')); return false; }
        if (db.slots.some((x) => x.locationId === i.locationId && x.capacity > 0 && overlaps(x, a, a + i.minutes * 6e4))) { setToast(tr('It overlaps another slot. Change the time or length.', 'بيتعارض مع ميعاد تاني. غيّر الوقت أو المدة.')); return false; }
        mutate((d) => {
          d.slots.push({ id: uid('slot'), locationId: i.locationId, start, minutes: i.minutes, capacity: i.capacity, booked: 0, manual: true });
          d.slots.sort((x, y) => (x.start < y.start ? -1 : 1));
          syncBlocked(d, i.locationId);
          audit(d, { action: 'create', targetType: 'slot', targetId: i.locationId, reason: `${i.day} ${i.time}` });
        });
        return true;
      },
      setSlotCapacity(slotId, capacity) {
        if (!mayRun(db.slots.find((x) => x.id === slotId)?.locationId)) return;
        mutate((d) => { const x = d.slots.find((y) => y.id === slotId); if (!x || capacity < x.booked || capacity > 50) return; x.capacity = capacity; x.manual = true; });
      },
      async blockTime(i) {
        if (!mayRun(i.locationId)) return false;
        if (i.end <= i.start) { setToast(tr('The end must be after the start.', 'النهاية لازم تكون بعد البداية.')); return false; }
        mutate((d) => {
          d.scheduleBlocks.push({ id: uid('blk'), ...i, createdBy: session!.accountId });
          syncBlocked(d, i.locationId);
          audit(d, { action: 'update', targetType: 'schedule', targetId: i.locationId, reason: `Blocked ${i.start} to ${i.end}` });
        });
        return true;
      },
      unblockTime(blockId) {
        const b = db.scheduleBlocks.find((x) => x.id === blockId);
        if (!b || !mayRun(b.locationId)) return;
        mutate((d) => { d.scheduleBlocks.find((x) => x.id === blockId)!.removedAt = today(); syncBlocked(d, b.locationId); audit(d, { action: 'update', targetType: 'schedule', targetId: b.locationId, reason: 'Unblocked' }); });
      },
      async moveBooking(bookingId, slotId) {
        const b = db.bookings.find((x) => x.id === bookingId), from = db.slots.find((x) => x.id === b?.slotId), to = db.slots.find((x) => x.id === slotId);
        if (!b || !to || !mayRun(from?.locationId) || !mayRun(to.locationId)) return false;
        if (b.status !== 'confirmed' || to.blocked || to.booked >= to.capacity) { setToast(tr('That time is not free.', 'الميعاد ده مش فاضي.')); return false; }
        mutate((d) => {
          const bk = d.bookings.find((x) => x.id === bookingId)!;
          const f = d.slots.find((x) => x.id === bk.slotId); if (f) f.booked = Math.max(0, f.booked - 1);
          d.slots.find((x) => x.id === slotId)!.booked += 1;
          bk.slotId = slotId;
          const l = d.locations.find((x) => x.id === to.locationId)!;
          reportRecipients(d, bk.athleteId).forEach((id) => notify(d, id, `${athleteName(bk.athleteId)}'s session was moved to ${slotText(d, slotId, 'en')}, ${l.name}.`, `جلسة ${athleteName(bk.athleteId)} اتنقلت لـ ${slotText(d, slotId, 'ar')}، ${l.nameAr}.`, '/book', bk.athleteId));
          audit(d, { action: 'update', targetType: 'booking', targetId: bookingId, athleteId: bk.athleteId, reason: 'Moved by the lab' });
        });
        return true;
      },
      setScheduleManager(accountId, locationId, on) {
        if (!head()) return;
        mutate((d) => {
          const l = d.locations.find((x) => x.id === locationId)!;
          const cur = d.scheduleManagers.filter((x) => x.accountId === accountId && x.locationId === locationId && !x.end);
          if (on && !cur.length) d.scheduleManagers.push({ id: uid('sm'), accountId, locationId, givenBy: session!.accountId, start: day() });
          if (!on) cur.forEach((x) => { x.end = day(); });
          notify(d, accountId, on ? `You now run the schedule at ${l.name}.` : `You no longer run the schedule at ${l.name}.`, on ? `بقيت مسؤول عن مواعيد ${l.nameAr}.` : `مابقتش مسؤول عن مواعيد ${l.nameAr}.`, '/schedule');
          audit(d, { action: 'update', targetType: 'schedule_manager', targetId: `${accountId}/${locationId}`, reason: on ? 'Put in charge' : 'Removed' });
        });
      },
      async addLocation(i) {
        if (!head()) return false;
        mutate((d) => { const id = uid('loc'); d.locations.push({ id, name: cleanName(i.name), nameAr: cleanName(i.nameAr), area: cleanName(i.area), areaAr: cleanName(i.areaAr), kind: 'lab' }); audit(d, { action: 'create', targetType: 'location', targetId: id }); });
        return true;
      },
      async inviteStaff(i) {
        const mm = m();
        if (!mm || !head()) return false;
        mutate((d) => {
          const id = uid('inv'), acc = d.accounts.find((x) => samePhone(x.phone, i.contact));
          d.invitations.unshift({ id, purpose: 'staff', fromAccountId: mm.accountId, fromWorkspaceId: mm.workspaceId, recipientContact: i.contact, role: i.role, locationIds: i.locationIds, createdAt: today(), expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(), status: 'pending' });
          if (acc) notify(d, acc.id, 'Athlete 360° invited you to join the lab team.', 'Athlete 360° دعاك تنضم لفريق المعمل.', '/account');
          audit(d, { action: 'invite', targetType: 'invitation', targetId: id, reason: 'staff' });
        });
        return true;
      },
      respondStaff(invitationId, accept) {
        mutate((d) => {
          const inv = d.invitations.find((x) => x.id === invitationId), me = d.accounts.find((x) => x.id === session!.accountId)!;
          if (!inv?.role || inv.purpose !== 'staff' || inv.status !== 'pending' || inv.expiresAt < today() || !sentTo(inv, me)) return;
          inv.status = accept ? 'accepted' : 'declined'; inv.usedAt = today();
          if (accept) {
            if (!d.memberships.some((x) => x.accountId === me.id && x.workspaceId === inv.fromWorkspaceId && x.role === inv.role && x.status === 'active')) d.memberships.push({ id: uid('m'), accountId: me.id, workspaceId: inv.fromWorkspaceId, role: inv.role, status: 'active', start: day() });
            inv.locationIds?.forEach((l) => d.scheduleManagers.push({ id: uid('sm'), accountId: me.id, locationId: l, givenBy: inv.fromAccountId, start: day() }));
          }
          notify(d, inv.fromAccountId, `${me.name} ${accept ? 'joined' : 'declined to join'} the lab team.`, `${me.name} ${accept ? 'انضم لفريق المعمل' : 'رفض الانضمام لفريق المعمل'}.`, '/team');
          audit(d, { action: accept ? 'accept' : 'decline', targetType: 'invitation', targetId: invitationId });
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
        if (!isOwner && !mayStore(db, input.athleteId)) {
          setToast(tr('Not allowed: the athlete or parent has withdrawn consent to store new results.', 'غير مسموح: الرياضي أو ولي الأمر سحب الموافقة على حفظ نتايج جديدة.'));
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
          if (r.visibility === 'published' && !isOwner) d.authorities.filter((a) => a.athleteId === r.athleteId).forEach((a) => notify(d, a.controllerAccountId, `${name(mm.accountId)} added "${r.title}".`, `${name(mm.accountId)} أضاف "${r.title}".`, '/passport', r.athleteId));
        });
        return Promise.resolve(r.id);
      },
      async publishRecord(recordId) {
        const rec = db.records.find((x) => x.id === recordId);
        if (!rec || !mayPublish(db, session, rec)) return 'failed';
        const tell = rec.type === 'test_result' && reportRecipients(db, rec.athleteId).length > 0;
        mutate((d) => {
          const r = d.records.find((x) => x.id === recordId);
          if (!r) return;
          r.visibility = 'published'; r.publishedAt = day();
          d.authorities.filter((a) => a.athleteId === r.athleteId).forEach((a) => notify(d, a.controllerAccountId, `New on your passport: ${r.title}.`, `جديد في جوازك: ${r.title}.`, r.type === 'test_result' ? `/report/${r.athleteId}` : '/passport', r.athleteId));
          audit(d, { action: 'publish', targetType: 'record', targetId: recordId, athleteId: r.athleteId });
          if (tell) audit(d, { action: 'send', targetType: 'record', targetId: recordId, athleteId: r.athleteId, reason: 'WhatsApp message (simulated in the preview)' });
        });
        return tell ? 'simulated' : 'none';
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
          if (!ep || ep.clinicianAccountId !== session!.accountId || ep.workspaceId !== m()?.workspaceId) return;
          ep.status = 'closed'; ep.closedAt = day();
          if (endGrant) d.grants.filter((g) => g.episodeId === episodeId && g.status === 'active').forEach((g) => { g.status = 'revoked'; g.revokedAt = today(); });
          audit(d, { action: 'update', targetType: 'episode', targetId: episodeId, athleteId: ep.athleteId, reason: endGrant ? 'Closed and clinical grant ended' : 'Closed' });
        });
      },
      importResults(rows, fileName) {
        const unmatched = [...new Set(rows.map((r) => r.code))].filter((c) => { const a = db.athletes.find((x) => x.code === c); return !a || !mayStore(db, a.id); });
        const sessions = new Map<string, ImportRow[]>();
        rows.filter((r) => !unmatched.includes(r.code)).forEach((r) => { const k = `${r.code}|${r.date}`; sessions.set(k, [...(sessions.get(k) ?? []), r]); });
        const did: ImportResult = { created: 0, added: 0, same: 0, unmatched };
        const ws = m()!.workspaceId, sameTest = (x: RecordValue, y: RecordValue) => x.metric === y.metric && (x.side ?? '') === (y.side ?? '');
        const plan = [...sessions.values()].flatMap((rs) => {
          const a = db.athletes.find((x) => x.code === rs[0].code)!, date = rs[0].date;
          const day = db.records.filter((r) => r.athleteId === a.id && r.type === 'test_result' && r.source === 'lab' && r.date === date);
          const values = rs.map((r): RecordValue => ({ metric: r.metric, value: r.value, ...(r.side && { side: r.side }) })).filter((v) => !day.some((r) => r.values?.some((o) => sameTest(o, v) && o.value === v.value)));
          did.same += rs.length - values.length;
          const draft = day.find((r) => r.visibility === 'private' && r.workspaceId === ws);
          if (values.length) did[draft ? 'added' : 'created']++;
          return values.length ? [{ a, date, values, draftId: draft?.id, device: rs[0].device ?? 'TecnoBody' }] : [];
        });
        mutate((d) => {
          plan.forEach(({ a, date, values, draftId, device }) => {
            const draft = d.records.find((r) => r.id === draftId);
            if (draft) {
              draft.values = [...(draft.values ?? []).filter((o) => !values.some((v) => sameTest(o, v))), ...values];
              if (!draft.device?.includes(device)) draft.device = [draft.device, device].filter(Boolean).join(', ');
            } else d.records.push({ id: uid('r'), label: nextLabel(d, a.id, 'T'), athleteId: a.id, type: 'test_result', title: 'Assessment', authorAccountId: session!.accountId, workspaceId: ws, version: 1, visibility: 'private', date, sport: a.sports[0], values, source: 'lab', device });
          });
          audit(d, { action: 'import', targetType: 'file', targetId: fileName, reason: `${rows.length} rows, ${did.created} sessions, ${did.added} completed, ${did.same} already there, ${unmatched.length} unmatched` });
        });
        return Promise.resolve(did);
      },
      addTeam(input) {
        mutate((d) => { d.teams.push({ id: uid('tm'), workspaceId: m()!.workspaceId, ...input, name: cleanName(input.name) }); audit(d, { action: 'create', targetType: 'team', targetId: input.name }); });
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
          const mm = d.memberships.find((x) => x.id === membershipId), me = m(), kind = d.workspaces.find((w) => w.id === mm?.workspaceId)?.kind;
          // Their own administrator, or the lab team in any other organisation. The lab's own team stays with head office.
          if (!mm || !me || mm.id === me.id || !((mm.workspaceId === me.workspaceId && ['admin', 'lab_admin', 'coordinator'].includes(me.role)) || (labTeam(d, session) && STAFF_ROLES[kind!]?.includes(mm.role)))) return;
          mm.status = 'ended'; mm.end = day();
          if (mm.workspaceId === 'ws_lab' && !d.memberships.some((x) => x.accountId === mm.accountId && x.workspaceId === 'ws_lab' && x.status === 'active')) d.scheduleManagers.filter((x) => x.accountId === mm.accountId && !x.end).forEach((x) => { x.end = day(); });
          audit(d, { action: 'update', targetType: 'membership', targetId: membershipId, reason: 'Staff access ended' });
        });
      },
      setTestingDayParticipants(dayId, ids) {
        mutate((d) => { const t = d.testingDays.find((x) => x.id === dayId); if (t) t.participants = ids; });
      },
      async requestTestingDay(note) {
        const ws = db.workspaces.find((w) => w.id === m()?.workspaceId);
        if (!ws || note.trim().length < 3) return false;
        mutate((d) => {
          headOffice(d).forEach((id) => notify(d, id, `${ws.name} asks for a testing day: ${note.trim()}`, `${ws.nameAr ?? ws.name} طالبين يوم قياس: ${note.trim()}`, '/days'));
          audit(d, { action: 'create', targetType: 'testing_day_request', targetId: ws.id, reason: note.trim() });
        });
        return true;
      },
      async reportContent(type, id, reason, note) {
        const r = type === 'record' ? db.records.find((x) => x.id === id) : undefined, i = db.invitations.find((x) => x.id === id);
        const from = r?.authorAccountId ?? i?.fromAccountId, me = session!.accountId;
        if (!from || from === me) return false;
        if (db.contentReports.some((x) => x.targetId === id && x.reporterAccountId === me && !x.closedAt)) return true; // already waiting
        const content = (r ? [`${r.label} · ${r.title}`, r.text] : [i!.note, db.grants.find((g) => g.id === i!.grantId)?.purpose ?? i!.purpose]).filter(Boolean).join('\n');
        mutate((d) => {
          d.contentReports.push({ id: uid('rep'), reporterAccountId: me, reportedAccountId: from, targetType: type, targetId: id, athleteId: (r ?? i)!.athleteId, content, reason, note: note.trim() || undefined, createdAt: today() });
          headOffice(d).forEach((h) => notify(d, h, 'A new report is waiting for you.', 'فيه بلاغ جديد مستنيك.', '/team'));
          audit(d, { action: 'report', targetType: type, targetId: id });
        });
        return true;
      },
      closeReport(reportId, remove) {
        if (!head()) return;
        mutate((d) => {
          const r = d.contentReports.find((x) => x.id === reportId);
          if (!r || r.closedAt) return;
          r.closedAt = today(); r.outcome = remove ? 'removed' : 'kept';
          if (remove && r.targetType === 'record') {
            d.records = d.records.filter((x) => x.id !== r.targetId);
            d.grants.forEach((g) => { g.itemIds = g.itemIds.filter((x) => x !== r.targetId); });
          } else if (remove) {
            const i = d.invitations.find((x) => x.id === r.targetId), g = d.grants.find((x) => x.id === i?.grantId);
            if (g?.status === 'pending') g.status = 'declined';
            if (i?.status === 'pending') i.status = 'revoked';
          }
          const what = r.content.split('\n')[0].slice(0, 80);
          if (remove) notify(d, r.reportedAccountId, `Athlete 360° removed something you wrote after a report: ${what}.`, `Athlete 360° شال حاجة كتبتها بعد بلاغ: ${what}.`);
          notify(d, r.reporterAccountId, `We checked your report. ${remove ? 'The item was removed.' : 'The item stays. You can block the person who sent it.'}`, `راجعنا بلاغك. ${remove ? 'العنصر اتشال.' : 'العنصر هيفضل. تقدر تحظر الشخص اللي بعته.'}`);
          audit(d, { action: 'update', targetType: 'report', targetId: reportId, reason: remove ? 'Removed' : 'Kept' });
        });
      },
      async setBlock(accountId, on) {
        const me = session!.accountId;
        if (accountId === me) return false;
        mutate((d) => {
          d.accountBlocks = d.accountBlocks.filter((b) => b.accountId !== me || b.blockedAccountId !== accountId);
          if (on) {
            d.accountBlocks.push({ id: uid('bl'), accountId: me, blockedAccountId: accountId, createdAt: today() });
            // It ends what they see of the passports this person controls, and declines what they asked.
            d.grants.filter((g) => g.recipientAccountId === accountId && controls(d, me, g.athleteId)).forEach((g) => {
              if (g.status === 'active') { g.status = 'revoked'; g.revokedAt = today(); } else if (g.status === 'pending') g.status = 'declined';
            });
            d.invitations.filter((i) => i.fromAccountId === accountId && i.recipientAccountId === me && i.status === 'pending').forEach((i) => {
              i.status = 'declined'; i.usedAt = today();
              d.affiliations.filter((a) => a.athleteId === i.athleteId && a.workspaceId === i.fromWorkspaceId && a.status === 'pending').forEach((a) => { a.status = 'declined'; });
            });
          }
          audit(d, { action: 'block', targetType: 'account', targetId: accountId, reason: on ? 'Blocked' : 'Unblocked' });
        });
        return true;
      },
      async saveStudyInfo(studyId, l, text, version) {
        const st = db.studies.find((x) => x.id === studyId)!;
        if (m()?.role !== 'coordinator' || !studyTextOk(text)) return false;
        const agreed = db.enrollments.some((e) => e.studyId === studyId && e.consentVersion === st.protocolVersion && e.status !== 'invited');
        if (version === st.protocolVersion && agreed && st.info[l] && JSON.stringify(st.info[l]) !== JSON.stringify(text)) {
          setToast(tr('Not allowed: people already agreed to this version. Give the changed text a new version number.', 'غير مسموح: فيه ناس وافقت على النسخة دي. ادي النص الجديد رقم نسخة جديد.'));
          return false;
        }
        mutate((d) => { const x = d.studies.find((y) => y.id === studyId)!; x.info = { ...x.info, [l]: text }; x.protocolVersion = version; audit(d, { action: 'update', targetType: 'study', targetId: studyId, reason: `Text for participants, version ${version}` }); });
        return true;
      },
      respondStudy(invitationId, athleteId, accept) {
        mutate((d) => {
          const inv = d.invitations.find((x) => x.id === invitationId), me = d.accounts.find((x) => x.id === session!.accountId)!;
          const st = d.studies.find((x) => x.workspaceId === inv?.fromWorkspaceId);
          if (inv?.purpose !== 'study' || inv.status !== 'pending' || inv.expiresAt < today() || !sentTo(inv, me) || !st || (accept && (!studyOpen(st) || !controls(d, me.id, athleteId)))) return;
          inv.status = accept ? 'accepted' : 'declined'; inv.usedAt = today(); inv.recipientAccountId = me.id;
          const code = `P-${String(Math.max(0, ...d.enrollments.filter((e) => e.studyId === st.id).map((e) => Number(e.participantCode.slice(2)))) + 1).padStart(3, '0')}`;
          if (accept) { const id = uid('en'); d.enrollments.push({ id, studyId: st.id, participantCode: code, consentVersion: st.protocolVersion, status: 'enrolled' }); d.identityLinks.push({ enrollmentId: id, athleteId }); }
          notify(d, inv.fromAccountId, accept ? `${code} joined the study.` : 'Someone you invited to the study said no.', accept ? `${code} انضم للدراسة.` : 'حد دعيته للدراسة قال لأ.', '/participants');
          audit(d, { action: accept ? 'accept' : 'decline', targetType: 'study', targetId: st.id, athleteId: accept ? athleteId : undefined, reason: accept ? `${code}, version ${st.protocolVersion}` : undefined });
        });
      },
      leaveStudy(enrollmentId) {
        mutate((d) => {
          const e = d.enrollments.find((x) => x.id === enrollmentId), athleteId = d.identityLinks.find((x) => x.enrollmentId === enrollmentId)?.athleteId;
          if (!e || !athleteId || !controls(d, session!.accountId, athleteId)) return;
          e.status = 'withdrawn';
          const ws = d.studies.find((x) => x.id === e.studyId)!.workspaceId;
          d.memberships.filter((x) => x.workspaceId === ws && x.role === 'coordinator' && x.status === 'active').forEach((x) => notify(d, x.accountId, `${e.participantCode} left the study. Collect nothing more.`, `${e.participantCode} خرج من الدراسة. ماتجمعش منه حاجة تاني.`, '/participants'));
          audit(d, { action: 'revoke', targetType: 'study', targetId: e.studyId, athleteId, reason: `${e.participantCode} left` });
        });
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
      setPushKind(kind, on) {
        mutate((d) => { const a = d.accounts.find((x) => x.id === session?.accountId); if (a) a.pushOff = [...(a.pushOff ?? []).filter((k) => k !== kind), ...(on ? [] : [kind])]; });
      },
      markRead() { mutate((d) => d.notifications.forEach((n) => { if (n.accountId === session?.accountId) n.read = true; })); },
      log(e) { mutate((d) => audit(d, e)); },
      openAthlete() { /* the preview already holds everything */ },
      reset() { try { localStorage.removeItem(DB_KEY); } catch { /* ignore */ } setDb(seed()); setSession(null); setConfirmed(null); location.hash = '#/'; },
      read: (r: PassportRecord) => canRead(db, session, r),
    };
  }, [db, view, session, lang, tr, toast, confirmed]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}
