import { samePhone } from './text';
import type { AccessGrant, Account, Athlete, DB, Invitation, Membership, PassportRecord, Role, GrantAction, Study, StudyPart, StudyText, WorkspaceKind } from './types';

// Access rules from "Athlete360 User Journeys". In the preview they run in the browser;
// in go 2 the same rules move to the database (row-level security), where they are enforced.
// A role sets a limit. A grant decides actual access.

export interface Session {
  accountId: string;
  membershipId: string;      // one role and workspace at a time
  activeAthleteId?: string;  // guardians act for one child at a time
}

export const today = () => new Date().toISOString();

export function activeMembership(db: DB, s: Session | null): Membership | undefined {
  if (!s) return undefined;
  const m = db.memberships.find((x) => x.id === s.membershipId);
  return m && m.status === 'active' && m.accountId === s.accountId ? m : undefined;
}

/** The Athlete 360° lab team: head office, testers and reception. They see everything and give access; they never ask for it.
 *  Mirrored in the database: app.is_lab(). */
export function labTeam(db: DB, s: Session | null): boolean {
  const m = activeMembership(db, s);
  return !!m && ['tester', 'lab_admin', 'reception'].includes(m.role) && db.workspaces.find((w) => w.id === m.workspaceId)?.kind === 'lab';
}

/** Who may approve, give or end access to a passport: its athlete or guardian, and the lab team. */
export const mayShare = (db: DB, s: Session | null, athleteId: string) => labTeam(db, s) || (!!s && controls(db, s.accountId, athleteId));
/** The family blocked this person, so the lab team cannot let them in either. */
export const blockedByFamily = (db: DB, athleteId: string, accountId: string) => db.accountBlocks.some((b) => b.blockedAccountId === accountId && controls(db, b.accountId, athleteId));

/** Athletes this account controls (self or verified guardian, not revoked, still valid). */
export function controlledAthletes(db: DB, accountId: string): Athlete[] {
  const now = today();
  const ids = db.authorities
    .filter((a) => a.controllerAccountId === accountId && a.verifiedAt && !a.revokedAt && (!a.validUntil || a.validUntil >= now.slice(0, 10)))
    .map((a) => a.athleteId);
  return db.athletes.filter((a) => ids.includes(a.id));
}

export function controls(db: DB, accountId: string, athleteId: string): boolean {
  return controlledAthletes(db, accountId).some((a) => a.id === athleteId);
}

/** A report goes to the athlete, or to the guardian(s) while the athlete is under 18. Mirrored in the database. */
export function isMinor(a: Athlete, at = today()): boolean {
  const [y, m, d] = a.dob.slice(0, 10).split('-');
  return at.slice(0, 10) < `${Number(y) + 18}-${m}-${d}`;
}
export function reportRecipients(db: DB, athleteId: string): string[] {
  const a = db.athletes.find((x) => x.id === athleteId);
  if (!a) return [];
  const rel = isMinor(a) ? 'guardian' : 'self';
  return db.authorities.filter((x) => x.athleteId === athleteId && x.relationship === rel && controls(db, x.controllerAccountId, athleteId)).map((x) => x.controllerAccountId);
}

/** What the screens get: nothing that a blocked person sent (the database hides it too), and a deleted account in the reader's language. */
export function shown(db: DB, s: Session | null, lang: 'en' | 'ar'): DB {
  const blocked = new Set(db.accountBlocks.filter((b) => b.accountId === s?.accountId).map((b) => b.blockedAccountId));
  const deleted = lang === 'ar' && db.accounts.some((a) => a.id === 'acc_deleted');
  const noStudies = !!s && !wantsStudies(db, s.accountId);
  if (!blocked.size && !deleted && !noStudies) return db;
  return {
    ...db,
    accounts: deleted ? db.accounts.map((a) => (a.id === 'acc_deleted' ? { ...a, name: 'حساب محذوف' } : a)) : db.accounts,
    workspaces: deleted ? db.workspaces.map((w) => (w.id === 'ws_deleted' ? { ...w, name: 'حساب محذوف' } : w)) : db.workspaces,
    invitations: db.invitations.filter((i) => !blocked.has(i.fromAccountId) && !(noStudies && i.purpose === 'study' && i.fromAccountId !== s?.accountId)),
    grants: db.grants.filter((g) => g.status !== 'pending' || !blocked.has(g.approvedBy ?? g.recipientAccountId)),
  };
}

/** An invitation reaches a person by their account, or by their number when they signed up later. */
export const sentTo = (i: Invitation, me: Account) => i.recipientAccountId === me.id || samePhone(i.recipientContact, me.phone);

/** Consent to store results was withdrawn: nobody else adds anything to the passport. */
export const mayStore = (db: DB, athleteId: string) => !db.consents.some((c) => c.subjectAthleteId === athleteId && c.purpose === 'data_processing' && c.withdrawnAt);
/** Not when "May be invited to research studies" was switched off for everyone this person looks after. */
export function wantsStudies(db: DB, accountId: string): boolean {
  const c = db.consents.filter((x) => x.purpose === 'research_contact' && controls(db, accountId, x.subjectAthleteId));
  return !c.length || c.some((x) => !x.withdrawnAt);
}
export const STUDY_PARTS: StudyPart[] = ['purpose', 'steps', 'risks', 'benefits', 'privacy', 'contact', 'ethics'];
export const studyTextOk = (t?: StudyText): t is StudyText => !!t && STUDY_PARTS.every((k) => (t[k] ?? '').trim().length > 2);
/** People can join while the study is approved and there is something to read. */
export const studyOpen = (s: Study, day = today().slice(0, 10)) =>
  (s.status === 'approved' || s.status === 'collecting') && s.approvalFrom <= day && s.approvalTo >= day && (studyTextOk(s.info.en) || studyTextOk(s.info.ar));

export function grantIsLive(g: AccessGrant, at = today()): boolean {
  const d = at.slice(0, 10);
  return g.status === 'active' && !g.revokedAt && g.start <= d && g.expiry >= d;
}

/** Live grants usable in the current session: right person AND right workspace. */
export function liveGrantsFor(db: DB, s: Session | null, athleteId?: string): AccessGrant[] {
  const m = activeMembership(db, s);
  if (!m) return [];
  return db.grants.filter(
    (g) => grantIsLive(g) && g.recipientAccountId === m.accountId && g.recipientWorkspaceId === m.workspaceId && (!athleteId || g.athleteId === athleteId),
  );
}

function grantCovers(g: AccessGrant, r: PassportRecord): boolean {
  if (g.itemIds.includes(r.id)) return true;
  if (g.actions.includes('read_new_tests') && (r.type === 'test_result' || r.type === 'report') && r.visibility === 'published' && (r.publishedAt ?? r.date) >= g.start) return true;
  // Clinicians see what their own workspace writes inside the episode the grant names.
  if (g.episodeId && r.episodeId === g.episodeId && r.workspaceId === g.recipientWorkspaceId) return true;
  return false;
}

const WRITES: Partial<Record<PassportRecord['type'], GrantAction>> = { goal: 'write_goal', clinical_note: 'write_episode', assessment: 'write_episode', summary: 'write_episode' };

/** The author publishes. Lab results of a tester who deleted their account: anyone else in the lab. */
/** A professional also still needs the family's permission to write. */
export function mayPublish(db: DB, s: Session | null, r: PassportRecord): boolean {
  const m = activeMembership(db, s);
  return !!m && r.workspaceId === m.workspaceId && ((r.authorAccountId === m.accountId && (r.source !== 'professional' || !!canDo(db, s, r.athleteId, WRITES[r.type] ?? 'write_training_note'))) || (r.authorAccountId === 'acc_deleted' && r.source === 'lab' && (m.role === 'tester' || m.role === 'lab_admin')));
}

export type Decision = { ok: true; via: string } | { ok: false; reason: string };

export function canRead(db: DB, s: Session | null, r: PassportRecord): Decision {
  const m = activeMembership(db, s);
  if (!s || !m) return { ok: false, reason: 'Not signed in' };
  if (labTeam(db, s)) return { ok: true, via: 'lab' };
  if (m.role === 'reception') return { ok: false, reason: 'Reception sees logistics only' };
  if (m.role === 'researcher' || m.role === 'coordinator') return { ok: false, reason: 'Research roles cannot look up live passports' };
  // The person (or guardian) sees what is published, plus anything they wrote themselves.
  if ((m.role === 'athlete' || m.role === 'guardian') && controls(db, s.accountId, r.athleteId)) {
    if (r.visibility === 'published' || r.authorAccountId === s.accountId) return { ok: true, via: 'owner' };
    return { ok: false, reason: 'Private working note of the professional who wrote it' };
  }
  if (r.authorAccountId === s.accountId && r.workspaceId === m.workspaceId) return { ok: true, via: 'author' };
  const g = liveGrantsFor(db, s, r.athleteId).find((x) => x.actions.includes('read') && grantCovers(x, r));
  if (g) return { ok: true, via: g.id };
  return { ok: false, reason: 'No active grant covers this item' };
}

export function canDo(db: DB, s: Session | null, athleteId: string, action: GrantAction): AccessGrant | undefined {
  return liveGrantsFor(db, s, athleteId).find((g) => g.actions.includes(action));
}

export function visibleRecords(db: DB, s: Session | null, athleteId: string): PassportRecord[] {
  return db.records
    .filter((r) => r.athleteId === athleteId && canRead(db, s, r).ok)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Athletes a professional workspace can see by name: live grants or accepted affiliations. Results still need a grant. */
export function rosterFor(db: DB, s: Session | null): { athlete: Athlete; grants: AccessGrant[]; teamIds: string[] }[] {
  const m = activeMembership(db, s);
  if (!m) return [];
  const map = new Map<string, { athlete: Athlete; grants: AccessGrant[]; teamIds: string[] }>();
  const add = (id: string) => {
    const a = db.athletes.find((x) => x.id === id);
    if (!a) return undefined;
    if (!map.has(id)) map.set(id, { athlete: a, grants: [], teamIds: [] });
    return map.get(id)!;
  };
  liveGrantsFor(db, s).forEach((g) => add(g.athleteId)?.grants.push(g));
  if (m.role !== 'reception' && m.role !== 'researcher')
    db.affiliations.filter((af) => af.workspaceId === m.workspaceId && af.status === 'accepted').forEach((af) => {
      const e = add(af.athleteId);
      if (e && af.teamId) e.teamIds.push(af.teamId);
    });
  return [...map.values()];
}

export const KIND_LABEL: Record<WorkspaceKind, [string, string]> = {
  personal: ['Personal', 'شخصي'], lab: ['Lab', 'معمل'], coach: ['Independent coach', 'مدرب مستقل'], club: ['Club', 'نادي'], academy: ['Academy', 'أكاديمية'], school: ['School', 'مدرسة'], group: ['Training group', 'مجموعة تدريب'],
  physio: ['Physiotherapy', 'علاج طبيعي'], rehab: ['Rehab centre', 'مركز تأهيل'], university: ['University', 'جامعة'], study: ['Research study', 'دراسة بحثية'],
};
export const ROLE_LABEL: Record<Role, [string, string]> = {
  athlete: ['Athlete', 'رياضي'],
  guardian: ['Parent or guardian', 'ولي أمر'],
  tester: ['Lab tester', 'أخصائي قياس'],
  lab_admin: ['Head office', 'الإدارة'],
  coach: ['Coach', 'مدرب'],
  admin: ['Administrator', 'مسؤول'],
  staff: ['Staff', 'موظف'],
  clinician: ['Clinician', 'أخصائي علاج'],
  reception: ['Reception', 'استقبال'],
  researcher: ['Researcher', 'باحث'],
  coordinator: ['Coordinator', 'منسق'],
};
