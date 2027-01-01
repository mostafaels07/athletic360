import { controls, labTeam, activeMembership, sentTo, today, type Session } from './access';
import { cleanName, samePhone, tidy } from './text';
import type { Account, Affiliation, AuditEvent, DB, Invitation, InviteLink, WorkspaceKind } from './types';

// Invitation links. Staff send them from their own WhatsApp; the platform sends nothing by itself.
// The preview's rules, the same as supabase/migrations/20261225001700_invite_links.sql, which enforces them.

/** What a link says before anyone signs in. `null`: no such link. */
export interface LinkInfo {
  kind: 'group' | 'person';
  workspaceId: string; name: string; nameAr: string; orgKind: WorkspaceKind;
  state: 'open' | 'used' | 'ended';
  team?: string;
  from?: string;         // the clinician who invites
  clinic?: boolean;      // yes also opens a clinical file
  ends?: string;         // last two digits of the number it was made for
  yours?: boolean;       // signed in: is that your number
  note?: string;         // only for that person
  forAthlete?: string;   // names an athlete already: answered in the inbox
}

export const LINK_DAYS = [7, 30, 90] as const;
export const ORG_KINDS: WorkspaceKind[] = ['club', 'academy', 'school'];
const day = () => today().slice(0, 10);
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

export const linkOpen = (l: InviteLink) => !l.endedAt && l.expiresAt > today();
export const invitationState = (i: Invitation) => (i.status === 'pending' && i.expiresAt <= today() ? 'expired' : i.status);
/** Private links to this person that name no athlete yet. */
export const openLinksFor = (db: DB, me: Account) => db.invitations.filter((i) => (i.purpose === 'affiliation' || i.purpose === 'claim_passport') && !i.athleteId && i.fromAccountId !== me.id && invitationState(i) === 'pending' && sentTo(i, me));

/** The office of an organisation, and the lab team for all of them. app.runs_org() in the database. */
export function runsOrg(db: DB, s: Session | null, workspaceId: string): boolean {
  const m = activeMembership(db, s);
  return labTeam(db, s) || (!!m && m.workspaceId === workspaceId && (m.role === 'admin' || m.role === 'staff'));
}
const acts = (db: DB, s: Session | null, athleteId: string) => {
  const role = activeMembership(db, s)?.role;
  return !!s && (role === 'athlete' || role === 'guardian') && controls(db, s.accountId, athleteId);
};

export function linkInfo(db: DB, s: Session | null, code: string): LinkInfo | null {
  const l = db.inviteLinks.find((x) => x.id === code);
  const i = db.invitations.find((x) => x.id === code && (x.purpose === 'affiliation' || x.purpose === 'claim_passport'));
  const w = db.workspaces.find((x) => x.id === (l?.workspaceId ?? i?.fromWorkspaceId));
  if (!w) return null;
  const org = { workspaceId: w.id, name: w.name, nameAr: w.nameAr ?? w.name, orgKind: w.kind };
  if (l) return { kind: 'group', ...org, team: db.teams.find((t) => t.id === l.teamId)?.name, state: linkOpen(l) ? 'open' : 'ended' };
  const me = db.accounts.find((a) => a.id === s?.accountId), state = invitationState(i!);
  const yours = me ? sentTo(i!, me) : undefined, clinic = i!.purpose === 'claim_passport';
  return {
    kind: 'person', ...org, clinic, yours, ends: i!.recipientContact.replace(/\D/g, '').slice(-2), from: clinic ? db.accounts.find((a) => a.id === i!.fromAccountId)?.name : undefined,
    note: yours ? i!.note : undefined, forAthlete: yours ? i!.athleteId : undefined, state: state === 'pending' ? 'open' : state === 'accepted' || state === 'declined' ? 'used' : 'ended',
  };
}

/** What the preview's store lends to these actions. */
export interface Kit {
  session: Session | null;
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
        accept ? `${w.nameAr ?? w.name} وافقت على ${name}.` : `${w.nameAr ?? w.name} ماوافقتش على ${name}. من فضلك اسألهم.`, '/access', j.athleteId));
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
    if (!i || !(i.fromAccountId === k.session?.accountId || (i.purpose === 'affiliation' && runsOrg(d, k.session, i.fromWorkspaceId)))) return false;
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
  ask(d: DB, k: Kit, code: string, athleteIds: string[]): boolean {
    const l = d.inviteLinks.find((x) => x.id === code);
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
    if (!i || !me || i.athleteId || invitationState(i) !== 'pending' || !sentTo(i, me)) return false;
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
