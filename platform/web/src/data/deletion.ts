import { controls, grantIsLive, today } from './access';
import type { Athlete, DB, Role } from './types';

// "Delete my account" in the preview. The same rules as supabase/migrations/20261224001200_delete_account.sql,
// which does the real thing; supabase/tests/deletion.mjs compares the two for every sample person.

/** What the person reads before they confirm (my_deletion_plan() in the database). */
export interface DeletionPlan {
  headOffice: boolean;     // the only person in head office: someone else has to take over first
  passports: { id: string; name: string; records: number }[]; // go with everything in them
  kept: string[];          // children that another parent or guardian also controls
  bookings: number;        // coming sessions that are cancelled
  shares: number;          // people who lose access to those passports
  access: number;          // athletes whose results this person loses
  notes: number;           // private notes that go
  signed: number;          // results and notes in other people's passports that stay, without the name
  practices: string[];     // a coach's or physio's own practice
  noAdmin: string[];       // organisations left without an administrator
}

const full = (a: Athlete) => `${a.firstName} ${a.lastName}`;

function facts(d: DB, me: string) {
  const mine = d.memberships.filter((m) => m.accountId === me && m.status === 'active');
  const others = (ws: string, role?: Role) => d.memberships.some((m) => m.workspaceId === ws && m.accountId !== me && m.status === 'active' && (!role || m.role === role));
  const own = d.workspaces.filter((w) => ['personal', 'coach', 'physio'].includes(w.kind) && mine.some((m) => m.workspaceId === w.id) && !others(w.id));
  const admin = d.workspaces.filter((w) => !own.includes(w) && mine.some((m) => m.workspaceId === w.id && ['admin', 'coordinator', 'lab_admin'].includes(m.role) && !others(w.id, m.role)));
  const mineToo = d.athletes.filter((a) => controls(d, me, a.id));
  const goes = mineToo.filter((a) => !d.authorities.some((x) => x.athleteId === a.id && x.controllerAccountId !== me && controls(d, x.controllerAccountId, a.id)));
  const gone = new Set(goes.map((a) => a.id)), owned = new Set(own.map((w) => w.id));
  const notes = d.records.filter((r) => r.authorAccountId === me && r.visibility === 'private' && r.source !== 'lab' && !gone.has(r.athleteId) && (!r.episodeId || owned.has(r.workspaceId)));
  return { own, owned, admin, goes, gone, kept: mineToo.filter((a) => !gone.has(a.id)), notes };
}

export function planDeletion(d: DB, me: string): DeletionPlan {
  const { own, admin, goes, gone, kept, notes } = facts(d, me);
  const now = today();
  return {
    headOffice: admin.some((w) => w.kind === 'lab'),
    passports: goes.map((a) => ({ id: a.id, name: full(a), records: d.records.filter((r) => r.athleteId === a.id && (r.visibility === 'published' || r.authorAccountId === me)).length })),
    kept: kept.map(full),
    bookings: d.bookings.filter((b) => gone.has(b.athleteId) && (b.status === 'requested' || b.status === 'confirmed') && (d.slots.find((x) => x.id === b.slotId)?.start ?? '') > now).length,
    shares: d.grants.filter((g) => grantIsLive(g) && gone.has(g.athleteId)).length,
    access: new Set(d.grants.filter((g) => grantIsLive(g) && g.recipientAccountId === me).map((g) => g.athleteId)).size,
    notes: notes.length,
    signed: d.records.filter((r) => r.authorAccountId === me && !gone.has(r.athleteId) && !notes.includes(r)).length,
    practices: own.filter((w) => w.kind !== 'personal').map((w) => w.name).sort(),
    noAdmin: admin.filter((w) => w.kind !== 'lab').map((w) => w.name).sort(),
  };
}

/** Changes `d`. `tell` writes a notification to someone who stays. */
export function eraseAccount(d: DB, me: string, tell: (accountId: string, text: string, textAr: string, link?: string) => void): void {
  const { owned, admin, goes, gone, notes } = facts(d, me);
  const acc = d.accounts.find((a) => a.id === me)!, now = today(), NOBODY = 'acc_deleted', NOWHERE = 'ws_deleted';
  if (!d.accounts.some((a) => a.id === NOBODY)) {
    d.accounts.push({ id: NOBODY, name: 'Deleted account', phone: 'deleted', locale: 'en' });
    d.workspaces.push({ id: NOWHERE, kind: 'personal', name: 'Deleted account', nameAr: 'حساب محذوف' });
  }
  const heads = [...new Set(d.memberships.filter((m) => m.role === 'lab_admin' && m.status === 'active').map((m) => m.accountId))];
  admin.forEach((w) => heads.forEach((h) => tell(h, `${w.name} has no administrator any more. The last one deleted their account.`, `${w.nameAr ?? w.name} مابقاش ليها مسؤول. آخر مسؤول مسح حسابه.`)));
  new Set(d.grants.filter((g) => g.recipientAccountId === me && grantIsLive(g) && !gone.has(g.athleteId)).map((g) => g.athleteId)).forEach((id) =>
    d.authorities.filter((a) => a.athleteId === id && a.controllerAccountId !== me && controls(d, a.controllerAccountId, id)).forEach((a) =>
      tell(a.controllerAccountId, 'Someone you shared with deleted their account. Their access has ended.', 'حد كنت مشاركه مسح حسابه. صلاحيته انتهت.', '/access')));

  // What goes: the passports only this person controls, the shares they received, their own space.
  d.bookings.filter((b) => gone.has(b.athleteId) && (b.status === 'requested' || b.status === 'confirmed')).forEach((b) => {
    const x = d.slots.find((y) => y.id === b.slotId);
    if (x && x.start > now) x.booked = Math.max(0, x.booked - 1);
  });
  const coded = d.identityLinks.filter((l) => gone.has(l.athleteId)).map((l) => l.enrollmentId);
  d.enrollments.forEach((e) => { if (coded.includes(e.id) && (e.status === 'invited' || e.status === 'enrolled')) e.status = 'withdrawn'; });
  const shares = new Set(d.grants.filter((g) => gone.has(g.athleteId) || g.recipientAccountId === me || owned.has(g.recipientWorkspaceId)).map((g) => g.id));
  const parents = new Set(d.authorities.filter((a) => gone.has(a.athleteId)).map((a) => a.controllerAccountId));
  const about = (x: { athleteId?: string }) => !!x.athleteId && gone.has(x.athleteId);
  const names = (n: { fromAccountId?: string; text: string }) => goes.some((a) => n.text.includes(full(a)) && parents.has(n.fromAccountId ?? '')) || (n.fromAccountId === me && n.text.includes(acc.name));
  d.testingDays = d.testingDays.filter((t) => !owned.has(t.workspaceId)).map((t) => ({ ...t, participants: t.participants.filter((id) => !gone.has(id)) }));
  d.records = d.records.filter((r) => !about(r) && !notes.includes(r));
  d.notifications = d.notifications.filter((n) => n.accountId !== me && !about(n) && !names(n));
  d.invitations = d.invitations.filter((i) => !about(i) && !shares.has(i.grantId ?? '') && i.recipientAccountId !== me && i.recipientContact !== acc.phone && !(owned.has(i.fromWorkspaceId) && i.purpose !== 'grant_offer'));
  d.contentReports = d.contentReports.filter((r) => !about(r));
  d.grants = d.grants.filter((g) => !shares.has(g.id));
  d.affiliations = d.affiliations.filter((a) => !about(a) && !owned.has(a.workspaceId));
  d.inviteLinks = d.inviteLinks.filter((l) => !owned.has(l.workspaceId));
  d.joinRequests = d.joinRequests.filter((j) => !about(j) && !owned.has(j.workspaceId));
  d.joinRequests.forEach((j) => { if (j.decidedBy === me) delete j.decidedBy; });
  d.bookings = d.bookings.filter((b) => !about(b));
  d.episodes = d.episodes.filter((e) => !about(e));
  d.identityLinks = d.identityLinks.filter((l) => !about(l));
  d.consents = d.consents.filter((c) => !gone.has(c.subjectAthleteId));
  d.audit = d.audit.filter((e) => !about(e) && !(e.targetType === 'account' && e.targetId === me));
  d.athletes = d.athletes.filter((a) => !gone.has(a.id));
  d.authorities = d.authorities.filter((a) => a.controllerAccountId !== me && !about(a));
  d.teams = d.teams.filter((t) => !owned.has(t.workspaceId));
  d.memberships = d.memberships.filter((m) => m.accountId !== me && !owned.has(m.workspaceId));
  d.scheduleManagers = d.scheduleManagers.filter((x) => x.accountId !== me);
  d.accountBlocks = d.accountBlocks.filter((b) => b.accountId !== me && b.blockedAccountId !== me);
  d.workspaces = d.workspaces.filter((w) => !owned.has(w.id));
  d.accounts = d.accounts.filter((a) => a.id !== me);

  // What stays for others, without the name.
  d.invitations.forEach((i) => { if (i.fromAccountId === me && i.purpose === 'staff' && i.status === 'pending') i.status = 'revoked'; });
  d.episodes.forEach((e) => { if (e.clinicianAccountId === me) { e.status = 'closed'; e.closedAt ??= now.slice(0, 10); } });
  d.teams.forEach((t) => { if (t.coachAccountId === me) delete t.coachAccountId; });
  d.notifications.forEach((n) => { if (n.fromAccountId === me) delete n.fromAccountId; });
  const sign = <T,>(rows: T[], ...keys: (keyof T)[]) => rows.forEach((r) => keys.forEach((k) => { if (r[k] === me || owned.has(r[k] as string)) (r[k] as string) = r[k] === me ? NOBODY : NOWHERE; }));
  sign(d.records, 'authorAccountId', 'workspaceId'); sign(d.episodes, 'clinicianAccountId', 'workspaceId');
  sign(d.invitations, 'fromAccountId', 'fromWorkspaceId'); sign(d.grants, 'approvedBy'); sign(d.bookings, 'bookedBy');
  sign(d.consents, 'givenBy'); sign(d.inviteLinks, 'createdBy'); sign(d.joinRequests, 'askedBy'); sign(d.scheduleBlocks, 'createdBy'); sign(d.scheduleManagers, 'givenBy');
  sign(d.contentReports, 'reporterAccountId', 'reportedAccountId');
  sign(d.audit, 'actorAccountId'); d.audit.forEach((e) => { if (e.workspaceId && owned.has(e.workspaceId)) delete e.workspaceId; });
}
