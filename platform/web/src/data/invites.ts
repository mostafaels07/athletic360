import { controls, labTeam, activeMembership, sentTo, today, type Session } from './access';
import { cleanName, nameOk, samePhone, tidy } from './text';
import type { Brand } from './brand';
import type { Account, Affiliation, Athlete, AuditEvent, DB, Invitation, InviteLink, Role, WorkspaceKind } from './types';

// Invitation links. Staff send them from their own WhatsApp; the platform sends nothing by itself.
// The preview's rules, the same as supabase/migrations/20261225001700_invite_links.sql and 20270101002100_shared_brand.sql,
// which enforce them.

/** What a link says before anyone signs in. `null`: no such link. */
export interface LinkInfo {
  kind: 'group' | 'person' | 'staff';
  workspaceId: string; name: string; nameAr: string; orgKind: WorkspaceKind;
  state: 'open' | 'used' | 'ended';
  brand?: Brand;         // their logo and colour, for the page they share with us
  sports?: string[];     // what they play there
  team?: string;
  from?: string;         // the clinician who invites
  clinic?: boolean;      // yes also opens a clinical file
  ends?: string;         // last two digits of the number it was made for
  yours?: boolean;       // signed in: is that your number
  note?: string;         // only for that person
  forAthlete?: string;   // names an athlete already: answered in the inbox
  role?: Role;           // staff: the work they are asked to do
}

export const LINK_DAYS = [7, 30, 90] as const;
/** Organisations that people join. */
export const ORG_KINDS: WorkspaceKind[] = ['club', 'academy', 'school', 'group'];
/** The work that somebody can be asked to do in an organisation; the first is the usual one. */
export const STAFF_ROLES: Partial<Record<WorkspaceKind, Role[]>> = {
  club: ['coach', 'staff', 'admin'], academy: ['coach', 'staff', 'admin'], school: ['coach', 'staff', 'admin'], group: ['coach', 'staff', 'admin'],
  physio: ['clinician'], rehab: ['clinician', 'reception'], university: ['researcher', 'coordinator'],
};
const day = () => today().slice(0, 10);
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

export const linkOpen = (l: InviteLink) => !l.endedAt && l.expiresAt > today();
export const invitationState = (i: Invitation) => (i.status === 'pending' && i.expiresAt <= today() ? 'expired' : i.status);
/** Invitations that open with a link. The lab's own team is invited on its Team page. */
const byLink = (db: DB, i: Invitation) => i.purpose === 'affiliation' || i.purpose === 'claim_passport' || (i.purpose === 'staff' && !!i.role && db.workspaces.find((w) => w.id === i.fromWorkspaceId)?.kind !== 'lab');
/** Private links to this person that name no athlete yet. */
export const openLinksFor = (db: DB, me: Account) => db.invitations.filter((i) => byLink(db, i) && !i.athleteId && i.fromAccountId !== me.id && invitationState(i) === 'pending' && sentTo(i, me));

/** The office of an organisation, and the lab team for all of them. app.runs_org() in the database. */
export function runsOrg(db: DB, s: Session | null, workspaceId: string): boolean {
  const m = activeMembership(db, s);
  return labTeam(db, s) || (!!m && m.workspaceId === workspaceId && (m.role === 'admin' || m.role === 'staff'));
}
/** Who adds people to the work of an organisation: its administrator, and the lab team. */
export function hiresFor(db: DB, s: Session | null, workspaceId: string): boolean {
  const m = activeMembership(db, s);
  return labTeam(db, s) || (!!m && m.workspaceId === workspaceId && (m.role === 'admin' || m.role === 'coordinator'));
}
const acts = (db: DB, s: Session | null, athleteId: string) => {
  const role = activeMembership(db, s)?.role;
  return !!s && (role === 'athlete' || role === 'guardian') && controls(db, s.accountId, athleteId);
};

/** `phone`: the number somebody has just confirmed, before they have an account. */
export function linkInfo(db: DB, s: Session | null, code: string, phone?: string | null): LinkInfo | null {
  const l = db.inviteLinks.find((x) => x.id === code);
  const i = db.invitations.find((x) => x.id === code && byLink(db, x));
  const w = db.workspaces.find((x) => x.id === (l?.workspaceId ?? i?.fromWorkspaceId));
  if (!w) return null;
  const { workspaceId, ...brand } = db.brands.find((x) => x.workspaceId === w.id) ?? { workspaceId: w.id };
  const team = db.teams.find((t) => t.id === l?.teamId);
  const org = { workspaceId, name: w.name, nameAr: w.nameAr ?? w.name, orgKind: w.kind, brand, sports: team ? [team.sport] : w.sports };
  if (l) return { kind: 'group', ...org, team: team?.name, state: linkOpen(l) ? 'open' : 'ended' };
  const me = db.accounts.find((a) => a.id === s?.accountId), state = invitationState(i!);
  const yours = me ? sentTo(i!, me) : phone ? samePhone(i!.recipientContact, phone) : undefined, clinic = i!.purpose === 'claim_passport';
  return {
    kind: i!.purpose === 'staff' ? 'staff' : 'person', role: i!.role, ...org, clinic, yours, ends: i!.recipientContact.replace(/\D/g, '').slice(-2), from: clinic ? db.accounts.find((a) => a.id === i!.fromAccountId)?.name : undefined,
    note: yours ? i!.note : undefined, forAthlete: yours ? i!.athleteId : undefined, state: state === 'pending' ? 'open' : state === 'accepted' || state === 'declined' ? 'used' : 'ended',
  };
}

/** An organisation that is already here with one of these names. */
export const sameOrg = (db: DB, i: { name: string; nameAr: string }) => db.workspaces.find((w) => ORG_KINDS.includes(w.kind) && (w.name === cleanName(i.name) || w.nameAr === cleanName(i.nameAr)));
/** What the preview's store lends to these actions. */
export interface Kit {
  session: Session | null; // an action may move the person to their own space, or make their account
  notify(d: DB, accountId: string, text: string, textAr: string, link?: string, athleteId?: string): void;
  audit(d: DB, e: Pick<AuditEvent, 'action' | 'targetType' | 'targetId'> & Partial<AuditEvent>): void;
}
const nameOf = (d: DB, id: string) => { const a = d.athletes.find((x) => x.id === id); return a ? `${a.firstName} ${a.lastName}` : ''; };
const office = (d: DB, ws: string) => [...new Set(d.memberships.filter((m) => m.workspaceId === ws && m.status === 'active' && (m.role === 'admin' || m.role === 'staff')).map((m) => m.accountId))];
const family = (d: DB, athleteId: string) => d.authorities.filter((a) => a.athleteId === athleteId && controls(d, a.controllerAccountId, athleteId)).map((a) => a.controllerAccountId);

function joinOrg(d: DB, athleteId: string, workspaceId: string, teamId?: string) {
  const own = d.affiliations.filter((a) => a.athleteId === athleteId && a.workspaceId === workspaceId && (a.status === 'pending' || a.status === 'accepted'));
  own.forEach((a) => { a.status = 'accepted'; if (teamId) a.teamId = teamId; });
  if (!own.length) d.affiliations.push({ id: uid('af'), athleteId, workspaceId, teamId, season: d.teams.find((t) => t.id === teamId)?.season, start: day(), status: 'accepted' });
}

/** Joining is done from the person's own space. Somebody who opened the link at work is moved there. */
function useOwnSpace(d: DB, k: Kit, kind: 'self' | 'guardian') {
  const role = activeMembership(d, k.session)?.role;
  if (role !== 'athlete' && role !== 'guardian') k.session = { ...k.session!, membershipId: demo.ownSpace(d, k, kind) };
}
const ageOn = (dob: string) => { const t = today(); return +t.slice(0, 4) - +dob.slice(0, 4) - (t.slice(5, 10) < dob.slice(5, 10) ? 1 : 0); };
const labTeamOf = (d: DB, accountId: string) => d.memberships.some((m) => m.accountId === accountId && m.status === 'active' && d.workspaces.find((w) => w.id === m.workspaceId)?.kind === 'lab');
/** An organisation as the lab team adds it. */
export interface NewOrg { kind: WorkspaceKind; name: string; nameAr: string; sports: string[]; brand: Brand; adminName: string; adminPhone: string }
/** Someone who fills in the page of an invitation for the first time. */
export interface NewPerson {
  name: string;          // the account: the adult athlete, or the parent
  firstName: string; lastName: string; dob: string; sex: 'F' | 'M'; sport: string; relationship: 'self' | 'guardian';
}
/** A new account for a confirmed number. Without `role`: somebody who only works here, so no space of their own. */
export function newAccount(d: DB, k: Kit, i: { name: string; phone: string; lang: 'en' | 'ar'; role?: 'athlete' | 'guardian' }): string {
  const id = uid('acc'), name = cleanName(i.name);
  d.accounts.push({ id, name, phone: i.phone, locale: i.lang, verifiedAt: day() });
  k.session = { accountId: id, membershipId: '' };
  if (i.role) {
    const ws = uid('ws'), m = uid('m');
    d.workspaces.push({ id: ws, kind: 'personal', name });
    d.memberships.push({ id: m, accountId: id, workspaceId: ws, role: i.role, status: 'active', start: day() });
    k.session = { accountId: id, membershipId: m };
  }
  k.audit(d, { action: 'create', targetType: 'account', targetId: id });
  return id;
}
export function newPassport(d: DB, k: Kit, i: Omit<NewPerson, 'name'>): Athlete {
  const me = k.session!.accountId, n = d.seq++;
  const a: Athlete = { id: uid('ath'), code: `A360-${String(n).padStart(4, '0')}`, firstName: cleanName(i.firstName), lastName: cleanName(i.lastName), dob: i.dob, sex: i.sex, sports: [i.sport], createdAt: day() };
  d.athletes.push(a);
  d.authorities.push({ id: uid('au'), athleteId: a.id, controllerAccountId: me, relationship: i.relationship, verifiedAt: day(), validUntil: i.relationship === 'guardian' ? `${+a.dob.slice(0, 4) + 18}${a.dob.slice(4)}` : undefined });
  d.consents.push({ id: uid('c'), subjectAthleteId: a.id, givenBy: me, purpose: 'data_processing', version: '1.0', grantedAt: day() });
  k.audit(d, { action: 'create', targetType: 'athlete', targetId: a.id, athleteId: a.id });
  k.session = { ...k.session!, activeAthleteId: a.id };
  return a;
}

// Each returns false when the rules say no. They change `d`.
export const demo = {
  makeLink(d: DB, k: Kit, workspaceId: string, teamId: string | undefined, days: number): string | null {
    if (!runsOrg(d, k.session, workspaceId) || !ORG_KINDS.includes(d.workspaces.find((w) => w.id === workspaceId)!.kind)) return null;
    const expiresAt = new Date(Date.now() + days * 864e5).toISOString();
    let l = d.inviteLinks.find((x) => x.workspaceId === workspaceId && x.teamId === teamId && linkOpen(x));
    if (l) l.expiresAt = expiresAt;
    else { l = { id: `g${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`, workspaceId, teamId, createdBy: k.session!.accountId, createdAt: today(), expiresAt }; d.inviteLinks.push(l); }
    k.audit(d, { action: 'invite', targetType: 'invite_link', targetId: l.id, reason: `${days} days` });
    return l.id;
  },
  stopLink(d: DB, k: Kit, id: string): boolean {
    const l = d.inviteLinks.find((x) => x.id === id);
    if (!l || !runsOrg(d, k.session, l.workspaceId)) return false;
    l.endedAt ??= today();
    k.audit(d, { action: 'revoke', targetType: 'invite_link', targetId: id });
    return true;
  },
  decide(d: DB, k: Kit, ids: string[], accept: boolean, teamId?: string): boolean {
    const js = d.joinRequests.filter((j) => ids.includes(j.id) && j.status === 'pending');
    if (js.some((j) => !runsOrg(d, k.session, j.workspaceId))) return false;
    js.forEach((j) => {
      const w = d.workspaces.find((x) => x.id === j.workspaceId)!, name = nameOf(d, j.athleteId);
      Object.assign(j, { status: accept ? 'accepted' : 'declined', teamId: teamId ?? j.teamId, decidedBy: k.session!.accountId, decidedAt: today() });
      if (accept) joinOrg(d, j.athleteId, j.workspaceId, j.teamId);
      family(d, j.athleteId).forEach((id) => k.notify(d, id, accept ? `${w.name} approved ${name}.` : `${w.name} did not approve ${name}. Please ask them.`,
        accept ? `${w.nameAr ?? w.name} وافقت على ${name}.` : `${w.nameAr ?? w.name} ماوافقتش على ${name}. من فضلك اسألهم.`, `/join/${j.linkId}`, j.athleteId));
      k.audit(d, { action: accept ? 'approve' : 'decline', targetType: 'join_request', targetId: j.id, athleteId: j.athleteId, reason: w.name });
    });
    return true;
  },
  invitePerson(d: DB, k: Kit, i: { name: string; contact: string; note: string }): string | null {
    const m = activeMembership(d, k.session);
    const purpose = m?.role === 'clinician' ? 'claim_passport' : 'affiliation';
    if (!m || !(purpose === 'claim_passport' || ((m.role === 'admin' || m.role === 'staff') && ORG_KINDS.includes(d.workspaces.find((w) => w.id === m.workspaceId)!.kind)))) return null;
    const expiresAt = new Date(Date.now() + 14 * 864e5).toISOString(), recipientName = cleanName(i.name) || undefined, note = tidy(i.note).trim() || undefined;
    const same = d.invitations.find((x) => x.fromWorkspaceId === m.workspaceId && x.purpose === purpose && !x.athleteId && x.status === 'pending' && samePhone(x.recipientContact, i.contact) && (purpose === 'affiliation' || x.fromAccountId === m.accountId));
    if (same) { Object.assign(same, { expiresAt, recipientName: recipientName ?? same.recipientName, note: note ?? same.note }); return same.id; }
    const id = uid('inv');
    d.invitations.unshift({ id, purpose, fromAccountId: m.accountId, fromWorkspaceId: m.workspaceId, recipientContact: i.contact, recipientName, recipientAccountId: d.accounts.find((a) => samePhone(a.phone, i.contact))?.id, note, createdAt: today(), expiresAt, status: 'pending' });
    k.audit(d, { action: 'invite', targetType: 'invitation', targetId: id, reason: purpose });
    return id;
  },
  cancel(d: DB, k: Kit, id: string): boolean {
    const i = d.invitations.find((x) => x.id === id && x.status === 'pending' && !x.athleteId);
    if (!i || !(i.fromAccountId === k.session?.accountId || (i.purpose === 'affiliation' && runsOrg(d, k.session, i.fromWorkspaceId)) || (i.purpose === 'staff' && hiresFor(d, k.session, i.fromWorkspaceId)))) return false;
    i.status = 'revoked';
    k.audit(d, { action: 'revoke', targetType: 'invitation', targetId: id });
    return true;
  },
  /** The role to use from now on: the person's own space, made if they only had a work role. */
  ownSpace(d: DB, k: Kit, kind: 'self' | 'guardian'): string {
    const me = k.session!.accountId, role = kind === 'self' ? 'athlete' as const : 'guardian' as const;
    const own = d.memberships.filter((m) => m.accountId === me && m.status === 'active' && (m.role === 'athlete' || m.role === 'guardian'));
    const have = own.find((m) => m.role === role) ?? own[0];
    if (have) return have.id;
    const ws = uid('ws'), id = uid('m');
    d.workspaces.push({ id: ws, kind: 'personal', name: d.accounts.find((a) => a.id === me)!.name });
    d.memberships.push({ id, accountId: me, workspaceId: ws, role, status: 'active', start: day() });
    k.audit(d, { action: 'create', targetType: 'membership', targetId: id });
    return id;
  },
  /** From the page of an invitation: the account if there is none, the passport, and the request or the yes. All of it or nothing. */
  joinNew(d: DB, k: Kit, code: string, phone: string | null, i: NewPerson, lang: 'en' | 'ar'): boolean {
    const l = linkInfo(d, k.session, code, phone), y = ageOn(i.dob);
    if (!l || l.kind === 'staff' || l.state !== 'open' || !nameOk(i.firstName, 1, 40) || !nameOk(i.lastName, 1, 40) || (i.relationship === 'self' ? y < 18 : y < 4 || y > 17)) return false;
    if (!k.session) {
      if (!phone || !nameOk(i.name, 2)) return false;
      newAccount(d, k, { name: i.name, phone, lang, role: i.relationship === 'self' ? 'athlete' : 'guardian' });
    } else useOwnSpace(d, k, i.relationship);
    // Tapped twice: the same passport, not a second one.
    const a = d.athletes.find((x) => x.firstName === cleanName(i.firstName) && x.lastName === cleanName(i.lastName) && x.dob === i.dob && controls(d, k.session!.accountId, x.id)) ?? newPassport(d, k, i);
    return l.kind === 'group' ? demo.ask(d, k, code, [a.id]) : demo.respond(d, k, code, [a.id], true);
  },
  ask(d: DB, k: Kit, code: string, athleteIds: string[]): boolean {
    const l = d.inviteLinks.find((x) => x.id === code);
    useOwnSpace(d, k, 'guardian');
    if (!l || !linkOpen(l) || !athleteIds.length || !athleteIds.every((id) => acts(d, k.session, id))) return false;
    const month = new Date(Date.now() - 30 * 864e5).toISOString();
    const fresh = athleteIds.filter((id) => !d.affiliations.some((a) => a.athleteId === id && a.workspaceId === l.workspaceId && a.status === 'accepted'));
    if (fresh.some((id) => d.joinRequests.filter((j) => j.athleteId === id && j.workspaceId === l.workspaceId && j.createdAt > month).length >= 3)) return false;
    let asked = 0;
    fresh.filter((id) => !d.joinRequests.some((j) => j.athleteId === id && j.workspaceId === l.workspaceId && j.status === 'pending')).forEach((athleteId) => {
      const id = uid('jr');
      d.joinRequests.push({ id, linkId: l.id, workspaceId: l.workspaceId, teamId: l.teamId, athleteId, askedBy: k.session!.accountId, createdAt: today(), status: 'pending' });
      k.audit(d, { action: 'create', targetType: 'join_request', targetId: id, athleteId }); asked++;
    });
    if (asked) office(d, l.workspaceId).filter((id) => !d.notifications.some((n) => n.accountId === id && n.link === '/invites' && !n.read))
      .forEach((id) => k.notify(d, id, 'People are waiting for you to approve their names.', 'فيه ناس مستنية توافق على أساميهم.', '/invites'));
    return true;
  },
  withdraw(d: DB, k: Kit, id: string): boolean {
    const j = d.joinRequests.find((x) => x.id === id);
    if (!j || j.status !== 'pending' || !acts(d, k.session, j.athleteId)) return false;
    Object.assign(j, { status: 'withdrawn', decidedBy: k.session!.accountId, decidedAt: today() });
    k.audit(d, { action: 'revoke', targetType: 'join_request', targetId: id, athleteId: j.athleteId });
    return true;
  },
  respond(d: DB, k: Kit, id: string, athleteIds: string[], accept: boolean): boolean {
    const i = d.invitations.find((x) => x.id === id), me = d.accounts.find((a) => a.id === k.session?.accountId);
    if (!i || !me || i.purpose === 'staff' || i.athleteId || invitationState(i) !== 'pending' || !sentTo(i, me)) return false;
    if (accept) useOwnSpace(d, k, 'guardian');
    if (accept && (!athleteIds.length || !athleteIds.every((x) => acts(d, k.session, x)))) return false;
    if (accept) athleteIds.forEach((x) => {
      if (i.purpose === 'affiliation') {
        joinOrg(d, x, i.fromWorkspaceId);
        d.joinRequests.filter((j) => j.athleteId === x && j.workspaceId === i.fromWorkspaceId && j.status === 'pending').forEach((j) => { j.status = 'accepted'; j.decidedBy = me.id; j.decidedAt = today(); });
      } else {
        const g = uid('g');
        d.grants.push({ id: g, athleteId: x, recipientAccountId: i.fromAccountId, recipientWorkspaceId: i.fromWorkspaceId, role: 'clinician', purpose: 'Treatment', itemIds: [], actions: ['read', 'write_episode'], start: day(), expiry: new Date(Date.now() + 84 * 864e5).toISOString().slice(0, 10), approvedBy: me.id, status: 'active', onwardSharing: false });
        k.audit(d, { action: 'approve', targetType: 'grant', targetId: g, athleteId: x });
      }
      k.audit(d, { action: 'accept', targetType: 'invitation', targetId: id, athleteId: x });
    });
    else k.audit(d, { action: 'decline', targetType: 'invitation', targetId: id });
    Object.assign(i, { status: accept ? 'accepted' : 'declined', usedAt: today(), recipientAccountId: me.id, athleteId: accept ? athleteIds[0] : undefined });
    k.notify(d, i.fromAccountId, `An invitation you sent was ${accept ? 'accepted' : 'declined'}.`, `دعوة بعتها ${accept ? 'اتقبلت' : 'اترفضت'}.`, i.purpose === 'claim_passport' ? undefined : '/invites');
    return true;
  },
  saveBrand(d: DB, k: Kit, workspaceId: string, b: Brand): boolean {
    if (!runsOrg(d, k.session, workspaceId)) return false;
    d.brands = [...d.brands.filter((x) => x.workspaceId !== workspaceId), { workspaceId, ...b }];
    k.audit(d, { action: 'update', targetType: 'brand', targetId: workspaceId });
    return true;
  },
  /** The lab team adds an academy, club, school or group: its name, its look, and a private link for its administrator. */
  addOrg(d: DB, k: Kit, i: NewOrg): { workspaceId: string; invitationId: string } | null {
    if (!labTeam(d, k.session) || !ORG_KINDS.includes(i.kind) || !nameOk(i.name, 2, 80) || !nameOk(i.nameAr, 2, 80) || sameOrg(d, i)) return null;
    const workspaceId = uid('ws');
    d.workspaces.push({ id: workspaceId, kind: i.kind, name: cleanName(i.name), nameAr: cleanName(i.nameAr), verifiedAt: day(), sports: i.sports });
    demo.saveBrand(d, k, workspaceId, i.brand);
    const invitationId = demo.inviteStaff(d, k, { workspaceId, role: 'admin', name: i.adminName, contact: i.adminPhone });
    k.audit(d, { action: 'create', targetType: 'organisation', targetId: workspaceId });
    return invitationId ? { workspaceId, invitationId } : null;
  },
  /** A private link that gives one number a role in the organisation. */
  inviteStaff(d: DB, k: Kit, i: { workspaceId: string; role: Role; name: string; contact: string }): string | null {
    const kind = d.workspaces.find((w) => w.id === i.workspaceId)?.kind;
    if (!hiresFor(d, k.session, i.workspaceId) || !kind || !STAFF_ROLES[kind]?.includes(i.role)) return null;
    const expiresAt = new Date(Date.now() + 14 * 864e5).toISOString(), recipientName = cleanName(i.name) || undefined;
    const same = d.invitations.find((x) => x.purpose === 'staff' && x.fromWorkspaceId === i.workspaceId && x.status === 'pending' && samePhone(x.recipientContact, i.contact));
    if (same) { Object.assign(same, { expiresAt, role: i.role, recipientName: recipientName ?? same.recipientName, fromAccountId: k.session!.accountId }); return same.id; }
    const id = uid('inv');
    d.invitations.unshift({ id, purpose: 'staff', fromAccountId: k.session!.accountId, fromWorkspaceId: i.workspaceId, recipientContact: i.contact, recipientName, recipientAccountId: d.accounts.find((a) => samePhone(a.phone, i.contact))?.id, role: i.role, createdAt: today(), expiresAt, status: 'pending' });
    const w = d.workspaces.find((x) => x.id === i.workspaceId)!, to = d.invitations[0].recipientAccountId;
    if (to) k.notify(d, to, `${w.name} wants you on its team.`, `${w.nameAr ?? w.name} عايزينك في فريقهم.`, `/join/${id}`);
    k.audit(d, { action: 'invite', targetType: 'invitation', targetId: id, reason: 'staff' });
    return id;
  },
  /** The answer to that link. Somebody new gets an account for the number they have just confirmed. */
  answerStaff(d: DB, k: Kit, id: string, phone: string | null, accept: boolean, name: string, lang: 'en' | 'ar'): boolean {
    const i = d.invitations.find((x) => x.id === id && x.purpose === 'staff'), l = linkInfo(d, k.session, id, phone);
    if (!i?.role || !l?.yours || l.state !== 'open') return false;
    if (!k.session) {
      if (accept && (!phone || !nameOk(name, 2))) return false;
      if (accept) newAccount(d, k, { name, phone: phone!, lang });
    }
    const me = d.accounts.find((a) => a.id === k.session?.accountId), w = d.workspaces.find((x) => x.id === i.fromWorkspaceId)!;
    Object.assign(i, { status: accept ? 'accepted' : 'declined', usedAt: today(), recipientAccountId: me?.id });
    if (accept) {
      const have = d.memberships.find((m) => m.accountId === me!.id && m.workspaceId === w.id && m.role === i.role && m.status === 'active'), m = have?.id ?? uid('m');
      if (!have) d.memberships.push({ id: m, accountId: me!.id, workspaceId: w.id, role: i.role, status: 'active', start: day() });
      k.session = { ...k.session!, membershipId: m };
    }
    const who = me?.name ?? i.recipientName;
    k.notify(d, i.fromAccountId, `${who ?? 'The person you invited'} ${accept ? 'joined' : 'declined to join'} ${w.name}.`, `${who ?? 'الشخص اللي دعيته'} ${accept ? 'انضم لـ' : 'رفض الانضمام لـ'} ${w.nameAr ?? w.name}.`, labTeamOf(d, i.fromAccountId) ? '/people/organisations' : '/staff');
    k.audit(d, { action: accept ? 'accept' : 'decline', targetType: 'invitation', targetId: id });
    return true;
  },
  leave(d: DB, k: Kit, id: string): boolean {
    const a: Affiliation | undefined = d.affiliations.find((x) => x.id === id);
    if (!a || a.status !== 'accepted') return false;
    const own = acts(d, k.session, a.athleteId), w = d.workspaces.find((x) => x.id === a.workspaceId)!, name = nameOf(d, a.athleteId);
    if (!own && !runsOrg(d, k.session, a.workspaceId)) return false;
    a.status = 'ended'; a.end = day();
    d.grants.filter((g) => g.athleteId === a.athleteId && g.recipientWorkspaceId === a.workspaceId).forEach((g) => { if (g.status === 'active') { g.status = 'revoked'; g.revokedAt = today(); } else if (g.status === 'pending') g.status = 'declined'; });
    d.invitations.filter((i) => i.athleteId === a.athleteId && i.fromWorkspaceId === a.workspaceId && i.status === 'pending').forEach((i) => { i.status = 'revoked'; });
    d.testingDays.filter((t) => t.workspaceId === a.workspaceId && t.status === 'planned').forEach((t) => { t.participants = t.participants.filter((x) => x !== a.athleteId); });
    if (own) office(d, w.id).forEach((o) => k.notify(d, o, `${name} left ${w.name}.`, `${name} ساب ${w.nameAr ?? w.name}.`, '/teams', a.athleteId));
    else family(d, a.athleteId).forEach((o) => k.notify(d, o, `${name} is no longer on the list of ${w.name}. Their people cannot open the passport any more.`, `${name} مابقاش في قائمة ${w.nameAr ?? w.name}. ناسهم مابقوش يقدروا يفتحوا الجواز.`, '/access', a.athleteId));
    k.audit(d, { action: 'revoke', targetType: 'affiliation', targetId: id, athleteId: a.athleteId, reason: w.name });
    return true;
  },
};
