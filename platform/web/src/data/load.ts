import { supabase } from './backend';
import type { Session } from './access';
import type { DB } from './types';

// Reads tables from the live database. The database decides which rows a person gets.

const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
export function toCamel<T>(row: Record<string, unknown>): T {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== null) o[camel(k)] = v;
  return o as T;
}

export type Table = Exclude<keyof DB, 'seq' | 'brands'>;

/** Database table, its unique column (pages follow it) and, where not everything may be read, the columns. */
const SOURCE: Record<Table, { from: string; key?: string; cols?: string }> = {
  accounts: { from: 'accounts', cols: 'id,name,locale,verified_at' },
  workspaces: { from: 'workspaces' }, memberships: { from: 'memberships' }, athletes: { from: 'athletes' },
  authorities: { from: 'authorities' }, invitations: { from: 'invitations' }, teams: { from: 'teams' },
  inviteLinks: { from: 'invite_links' }, joinRequests: { from: 'join_requests' },
  affiliations: { from: 'affiliations' }, grants: { from: 'grants' }, records: { from: 'records' },
  episodes: { from: 'episodes' }, locations: { from: 'locations' }, packages: { from: 'packages' },
  slots: { from: 'slots' }, bookings: { from: 'bookings' },
  scheduleRules: { from: 'schedule_rules', key: 'location_id' }, scheduleBlocks: { from: 'schedule_blocks' },
  scheduleManagers: { from: 'schedule_managers' }, testingDays: { from: 'testing_days' },
  studies: { from: 'studies' }, enrollments: { from: 'enrollments' },
  identityLinks: { from: 'identity_links', key: 'enrollment_id' }, observations: { from: 'observations' },
  consents: { from: 'consents' }, audit: { from: 'audit' },
  notifications: { from: 'notifications', cols: 'id,account_id,at,text,text_ar,read,link' },
  accountBlocks: { from: 'account_blocks' }, contentReports: { from: 'content_reports' },
};
export const ALL_TABLES = Object.keys(SOURCE) as Table[];

export const emptyDb = (): DB => ({ ...(Object.fromEntries(ALL_TABLES.map((t) => [t, []])) as unknown as Omit<DB, 'seq' | 'brands'>), brands: [], seq: 0 });

const LOG: Table[] = ['notifications', 'audit'];
const CALENDAR: Table[] = ['slots', 'bookings', 'scheduleRules', 'scheduleBlocks', ...LOG];
/**
 * What to read again after an action. Only for actions that change these tables and nobody's access.
 * An action that is not listed reads everything again, which is always correct.
 * checks/load-tables.py compares this list with what the database functions write.
 */
export const ACTION_TABLES: Partial<Record<string, readonly Table[]>> = {
  check_in: ['bookings', ...LOG],
  book: ['bookings', 'slots', ...LOG],
  cancel_booking: ['bookings', 'slots', ...LOG],
  move_booking: ['bookings', 'slots', ...LOG],
  import_results: ['records', ...LOG],
  publish_record: ['records', ...LOG],
  add_record: ['records', ...LOG],
  save_schedule_rule: CALENDAR,
  add_slot: CALENDAR,
  set_slot_capacity: CALENDAR,
  block_time: CALENDAR,
  unblock_time: CALENDAR,
  set_schedule_manager: ['scheduleManagers', ...LOG],
  set_testing_day_participants: ['testingDays', ...LOG],
  record_observation: ['observations'],
  set_consent: ['consents', ...LOG],
  report_content: ['contentReports', ...LOG],
  request_testing_day: [...LOG],
  make_invite_link: ['inviteLinks', ...LOG],
  stop_invite_link: ['inviteLinks', ...LOG],
  save_brand: [...LOG],
  mark_read: ['notifications'],
};

/** Rows per request. Supabase sends at most 1,000 (Project Settings > API > Max rows): never set that lower than this. */
const PAGE = 1000;
/** The lab starts with drafts and this many days of results; opening an athlete reads the rest of theirs. */
const LAB_DAYS = 120;
/** Reception of a clinic has the same role name; for them the database answers with nothing extra. */
export const LAB_ROLES = ['tester', 'lab_admin', 'reception'];
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();

export interface Me { row: Record<string, unknown> | null; session: Session | null }

export async function loadMe(): Promise<Me> {
  const { data, error } = await supabase().rpc('my_account');
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  const session: Session | null = row?.id && row.active_membership_id
    ? { accountId: String(row.id), membershipId: String(row.active_membership_id), activeAthleteId: (row.active_athlete_id as string) ?? undefined }
    : null;
  return { row: row?.id ? row : null, session };
}

type Row = Record<string, unknown>;

/** Every row of a table, a page at a time, so nothing is cut off however long the list gets. */
async function readAll(t: Table, only?: string): Promise<Row[]> {
  const { from, key = 'id', cols = '*' } = SOURCE[t];
  const rows: Row[] = [];
  for (;;) {
    let q = supabase().from(from).select(cols).order(key).limit(PAGE);
    if (rows.length) q = q.gt(key, rows[rows.length - 1][key]);
    if (t === 'slots') q = q.gte('start', daysAgo(60));
    if (only) q = q.or(only);
    const { data, error } = await q;
    if (error) throw error;
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** The log and the notifications only ever show the latest. */
async function readLatest(t: Table): Promise<Row[]> {
  const { from, cols = '*' } = SOURCE[t];
  const { data, error } = await supabase().from(from).select(cols).order('at', { ascending: false }).limit(300);
  if (error) throw error;
  return (data ?? []) as unknown as Row[];
}

export async function loadTables(tables: readonly Table[], me: Me, opened: ReadonlySet<string>): Promise<Partial<DB>> {
  const sb = supabase();
  if (tables === ALL_TABLES) await sb.rpc('fill_schedule'); // keeps the coming weeks open for booking
  let recent: string | undefined;
  let lab = false;
  if ((tables.includes('records') || tables.includes('accounts')) && me.session) {
    const { data, error } = await sb.from('memberships').select('role').eq('id', me.session.membershipId).maybeSingle();
    if (error) throw error;
    lab = LAB_ROLES.includes(data?.role);
    if (lab) {
      const since = daysAgo(LAB_DAYS).slice(0, 10);
      recent = `and(visibility.eq.private,source.eq.lab),date.gte.${since},published_at.gte.${since}`;
      if (opened.size) recent += `,athlete_id.in.(${[...opened].join(',')})`;
    }
  }
  const out: Record<string, unknown[]> = {};
  await Promise.all(tables.map(async (t) => {
    const rows = LOG.includes(t) ? await readLatest(t) : await readAll(t, t === 'records' ? recent : undefined);
    out[t] = rows.map((r) => toCamel(r));
  }));
  if (out.slots) (out.slots as DB['slots']).sort((a, b) => (a.start < b.start ? -1 : 1));
  if (out.accounts && lab) { // phone numbers and emails: only the lab team gets an answer
    const { data, error } = await sb.rpc('lab_contacts');
    if (error) throw error;
    const contact = (data ?? {}) as Record<string, Row>;
    out.accounts = (out.accounts as DB['accounts']).map((a) => ({ ...a, ...toCamel<Partial<DB['accounts'][number]>>(contact[a.id] ?? {}) }));
  }
  if (out.accounts && me.row) { // the only row with your own phone number
    const self = toCamel<DB['accounts'][number]>(me.row);
    out.accounts = [...(out.accounts as DB['accounts']).filter((a) => a.id !== self.id), self];
  }
  return out as Partial<DB>;
}

/** An athlete with a booking or result here who is not in the list. */
export function missingAthlete(db: DB): string | undefined {
  const known = new Set(db.athletes.map((a) => a.id));
  return [...db.bookings, ...db.records].find((x) => !known.has(x.athleteId))?.athleteId;
}
