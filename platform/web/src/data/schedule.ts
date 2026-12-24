// Booking schedule rules, used by the demo store and by the screens. The database has the same
// rules in supabase/migrations/20261223000800_schedule.sql. All times are Cairo time.
import type { DB, ScheduleRule, Slot } from './types';
import { activeMembership, type Session } from './access';

const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const cairo = (d: Date) => Object.fromEntries(parts.formatToParts(d).map((p) => [p.type, p.value]));
export const cairoDay = (iso: string | Date) => { const p = cairo(new Date(iso)); return `${p.year}-${p.month}-${p.day}`; };
export const cairoTime = (iso: string | Date) => { const p = cairo(new Date(iso)); return `${p.hour}:${p.minute}`; };
/** '2026-12-24', '16:00' in Cairo -> UTC ISO. Follows summer time. */
export function cairoToUtc(day: string, time: string): string {
  const want = Date.parse(`${day}T${time}:00Z`);
  let t = want;
  for (let i = 0; i < 2; i++) t += want - Date.parse(`${cairoDay(new Date(t))}T${cairoTime(new Date(t))}:00Z`);
  return new Date(t).toISOString();
}
export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
export const slotEnd = (s: Slot) => Date.parse(s.start) + s.minutes * 6e4;

const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
/** Start times the weekly hours give on one weekday. */
export function timesFor(r: Pick<ScheduleRule, 'hours' | 'slotMinutes'>, dow: number): string[] {
  const h = r.hours[String(dow)];
  if (!h) return [];
  const out: string[] = [];
  for (let t = mins(h.from); t + r.slotMinutes <= mins(h.to); t += r.slotMinutes) out.push(hhmm(t));
  return out;
}

/** Who may change a location's schedule: head office everywhere, others only where they were put in charge. */
export function managesSchedule(db: DB, s: Session | null, locationId: string): boolean {
  const m = activeMembership(db, s);
  if (!m || db.workspaces.find((w) => w.id === m.workspaceId)?.kind !== 'lab') return false;
  return m.role === 'lab_admin' || db.scheduleManagers.some((x) => x.accountId === m.accountId && x.locationId === locationId && !x.end);
}

/** Why this athlete cannot take this time (the lab may go over the limit). Same rules as public.book(). */
export const MAX_AHEAD = 3;
export function bookingProblem(db: DB, athleteId: string, slotId: string, now = Date.now()): 'same_time' | 'too_many' | null {
  const mine = db.bookings.filter((b) => b.athleteId === athleteId && ['requested', 'confirmed', 'checked_in'].includes(b.status));
  if (mine.some((b) => b.slotId === slotId)) return 'same_time';
  const starts = new Map(db.slots.map((x) => [x.id, Date.parse(x.start)]));
  return mine.filter((b) => b.status !== 'checked_in' && (starts.get(b.slotId) ?? 0) > now).length >= MAX_AHEAD ? 'too_many' : null;
}

export const overlaps = (a: Slot, start: number, end: number) => Date.parse(a.start) < end && slotEnd(a) > start;
/** Free places people can still book. */
export const free = (s: Slot) => (s.blocked || Date.parse(s.start) <= Date.now() ? 0 : Math.max(0, s.capacity - s.booked));

/** Marks slots that fall in a blocked time. */
export function syncBlocked(d: DB, locationId: string) {
  const bl = d.scheduleBlocks.filter((b) => b.locationId === locationId && !b.removedAt);
  d.slots.filter((x) => x.locationId === locationId).forEach((x) => { x.blocked = bl.some((b) => overlaps(x, Date.parse(b.start), Date.parse(b.end))); });
}

/** Adds the slots the weekly hours give, up to the booking horizon. Never touches a slot that exists. */
export function fillSlots(d: DB, locationId: string) {
  const r = d.scheduleRules.find((x) => x.locationId === locationId);
  if (!r) return;
  const today = cairoDay(new Date());
  const here = d.slots.filter((x) => x.locationId === locationId && slotEnd(x) > Date.now());
  for (let i = 0; i <= r.weeksAhead * 7; i++) {
    const day = addDays(today, i);
    for (const t of timesFor(r, weekday(day))) {
      const start = cairoToUtc(day, t), a = Date.parse(start);
      if (a <= Date.now() || here.some((x) => overlaps(x, a, a + r.slotMinutes * 6e4))) continue;
      const s: Slot = { id: `slot_${locationId}_${start.slice(0, 16)}`, locationId, start, minutes: r.slotMinutes, capacity: r.capacity, booked: 0 };
      if (d.slots.some((x) => x.id === s.id)) continue;
      d.slots.push(s); here.push(s);
    }
  }
  d.slots.sort((x, y) => (x.start < y.start ? -1 : 1));
  syncBlocked(d, locationId);
}

/** New weekly hours: empty slots are rebuilt; slots with people in them stay, closed to new bookings if they no longer fit. */
export function applyRule(d: DB, r: ScheduleRule) {
  d.scheduleRules = [...d.scheduleRules.filter((x) => x.locationId !== r.locationId), r];
  const taken = new Set(d.bookings.filter((b) => b.status !== 'cancelled').map((b) => b.slotId));
  d.slots = d.slots.filter((x) => x.locationId !== r.locationId || x.manual || taken.has(x.id) || Date.parse(x.start) <= Date.now() || x.booked > 0);
  d.slots.filter((x) => x.locationId === r.locationId && !x.manual && Date.parse(x.start) > Date.now()).forEach((x) => {
    const fits = x.minutes === r.slotMinutes && timesFor(r, weekday(cairoDay(x.start))).includes(cairoTime(x.start));
    x.capacity = fits ? Math.max(x.booked, r.capacity) : x.booked;
  });
  fillSlots(d, r.locationId);
}
