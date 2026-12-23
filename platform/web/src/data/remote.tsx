import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Ctx, type ImportRow, type Lang, type Store } from './store';
import { supabase } from './backend';
import { ACTION_TABLES, ALL_TABLES, emptyDb, loadMe, loadTables, missingAthlete, toCamel, type Table } from './load';
import type { DB, PassportRecord } from './types';
import type { Session } from './access';
import { canRead } from './access';
import { cairoToUtc } from './schedule';

// Live store: same Store interface as the demo, backed by the database.
// Reading: what the database rules let this person see (load.ts). Everything is read at sign-in, on a
// change of role, and when the person comes back after a while.
// Writing: each action calls the database function of the same name, then reads again only what it changed.
// The database decides; the checks in access.ts only shape the screens.

const LANG_KEY = 'a360-platform-lang';
/** Coming back to the app reads everything again only after this long. */
const REFRESH_AFTER = 2 * 60e3;

export function RemoteStoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(emptyDb);
  const [session, setSession] = useState<Session | null>(null);
  const [lang, setLangState] = useState<Lang>(() => {
    const p = window.__A360_PRINT__?.lang; if (p) return p;
    try { return (JSON.parse(localStorage.getItem(LANG_KEY) || '"ar"') as Lang) || 'ar'; } catch { return 'ar'; }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [authed, setAuthed] = useState(false);
  /** The newest request for each table: a slow older answer never replaces a newer one. */
  const newest = useRef<Partial<Record<Table, number>>>({});
  const requests = useRef(0);
  const lastFull = useRef(0);
  /** Lab only: athletes whose older results were opened in this visit. */
  const opened = useRef(new Set<string>());

  const tr = useCallback((en: string, ar: string) => (lang === 'ar' ? ar : en), [lang]);

  const clear = useCallback(() => {
    newest.current = {}; opened.current.clear(); lastFull.current = 0; requests.current++;
    setDb(emptyDb()); setSession(null); setBusy(false);
  }, []);

  const reload = useCallback(async (tables: readonly Table[] = ALL_TABLES) => {
    const n = ++requests.current;
    const full = tables === ALL_TABLES;
    if (full) lastFull.current = Date.now();
    tables.forEach((t) => { newest.current[t] = n; });
    try {
      const me = await loadMe();
      const part = await loadTables(tables, me, opened.current);
      const fresh = tables.filter((t) => newest.current[t] === n);
      if (!fresh.length) return;
      const use = Object.fromEntries(fresh.map((t) => [t, part[t]])) as Partial<DB>;
      setDb((d) => ({ ...d, ...use }));
      if (full) setSession(me.session);
    } catch (e) {
      if (full && lastFull.current) lastFull.current = 1; // long ago: try again when the person comes back
      setToast(String((e as Error).message ?? e));
    } finally { if (n === requests.current) setBusy(false); }
  }, []);

  // Someone registered since the last full read and already has a booking or result: read everything once more.
  const lookedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = missingAthlete(db);
    if (id && id !== lookedFor.current) { lookedFor.current = id; void reload(); }
  }, [db, reload]);

  useEffect(() => {
    try { localStorage.setItem(LANG_KEY, JSON.stringify(lang)); } catch { /* ignore */ }
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3600); return () => clearTimeout(t); }, [toast]);

  useEffect(() => {
    if (window.__A360_PRINT__) { setAuthed(true); void reload(); return; }
    const sb = supabase();
    void sb.auth.getSession().then(({ data }) => { setAuthed(!!data.session); if (data.session) void reload(); else setBusy(false); });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => { setAuthed(!!s); if (!s) clear(); });
    const onFocus = () => { if (document.visibilityState === 'visible' && lastFull.current && Date.now() - lastFull.current > REFRESH_AFTER) void reload(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => { sub.subscription.unsubscribe(); document.removeEventListener('visibilitychange', onFocus); };
  }, [reload, clear]);

  const store = useMemo<Store>(() => {
    const sb = supabase();
    const explain = (msg: string) => {
      if (msg.startsWith('not_allowed:')) return tr('Not allowed: ', 'غير مسموح: ') + msg.slice(12).trim();
      return msg;
    };
    /** Calls a database action, reads again what it changed, and shows any refusal. Returns the function's result or null. */
    async function call<T = unknown>(fn: string, args: Record<string, unknown> = {}, opts: { onDone?: () => void } = {}): Promise<T | null> {
      setBusy(true);
      const { data, error } = await sb.rpc(fn, args);
      if (error) {
        setToast(explain(error.message));
        if (error.message.startsWith('not_allowed')) void sb.rpc('log_event', { p_action: 'deny', p_type: fn, p_target: String(Object.values(args)[0] ?? fn), p_reason: error.message.slice(12, 200), p_outcome: 'denied' });
        setBusy(false);
        return null;
      }
      opts.onDone?.();
      await reload(ACTION_TABLES[fn]);
      return data as T;
    }
    /** For actions with no result: true when the database accepted it. */
    const did = async (fn: string, args: Record<string, unknown>) => { let ok = false; await call(fn, args, { onDone: () => { ok = true; } }); return ok; };
    /** The database has queued a WhatsApp message; this asks the server to send it now. */
    const sendMessages = (recordId?: string) => sb.functions.invoke<{ status: string }>('send-messages', { body: { recordId } });
    const goHome = () => { location.hash = '#/'; };

    return {
      mode: 'live', busy, db, session, lang, tr, toast,
      setLang: setLangState,
      say: setToast,
      async sendCode(phone) {
        const { error } = await sb.auth.signInWithOtp({ phone: normalisePhone(phone) });
        if (error) { setToast(error.message); return false; }
        return true;
      },
      async verifyCode(phone, code) {
        const { error } = await sb.auth.verifyOtp({ phone: normalisePhone(phone), token: code, type: 'sms' });
        if (error) { setToast(tr('That code did not work. Check it or ask for a new one.', 'الكود ده مانفعش. راجعه أو اطلب كود جديد.')); return 'wrong_code'; }
        setAuthed(true);
        const { data: me } = await sb.rpc('my_account');
        if (!(me as { id?: string } | null)?.id) return 'needs_account';
        await call('sign_in'); goHome();
        return 'signed_in';
      },
      signIn() { void call('sign_in').then(goHome); },
      async signOut() { await sb.auth.signOut(); clear(); goHome(); },
      createAccount(input) { void call('create_account', { p_name: input.name, p_kind: input.kind, p_locale: lang }).then(() => { location.hash = '#/onboard'; }); },
      switchMembership(id) { void call('switch_membership', { p_membership: id }).then(goHome); },
      setActiveAthlete(id) { void call('set_active_athlete', { p_athlete: id }).then(goHome); },
      async createPassport(i) {
        const id = await call<string>('create_passport', { p_first: i.firstName, p_last: i.lastName, p_dob: i.dob, p_sex: i.sex, p_sport: i.sport, p_relationship: i.relationship });
        if (!id) return null;
        const { data } = await sb.from('athletes').select('*').eq('id', id).single();
        return data ? toCamel(data) : null;
      },
      approveRequest(g, o) { void call('approve_request', { p_grant: g, p_item_ids: o.itemIds, p_expiry: o.expiry, p_actions: o.actions }); },
      declineRequest(g) { void call('decline_request', { p_grant: g }); },
      offerGrant(i) { return call<string>('offer_grant', { p_athlete: i.athleteId, p_recipient_account: i.recipientAccountId, p_recipient_ws: i.recipientWorkspaceId, p_role: i.role, p_item_ids: i.itemIds, p_actions: i.actions, p_expiry: i.expiry, p_purpose: i.purpose }); },
      acceptOffer(g) { void call('accept_offer', { p_grant: g }); },
      revokeGrant(g) { void call('revoke_grant', { p_grant: g }); },
      requestAccess(i) { void call('request_access', { p_athlete: i.athleteId, p_types: i.types, p_actions: i.actions, p_purpose: i.purpose, p_weeks: i.weeks, p_note: i.note }); },
      invite(i) { return call<string>('invite', { p_purpose: i.purpose, p_contact: i.contact, p_note: i.note, p_athlete: i.athleteId ?? null }); },
      respondAffiliation(inv, accept, share) { void call('respond_affiliation', { p_invitation: inv, p_accept: accept, p_share_summary: share }); },
      book(i) { return call<string>('book', { p_athlete: i.athleteId, p_slot: i.slotId, p_package: i.packageId, p_safety: i.safetyCheckDone }); },
      cancelBooking(b) { void call('cancel_booking', { p_booking: b }); },
      checkIn(b) { void call('check_in', { p_booking: b }); },
      async addRecord(i: Partial<PassportRecord> & { athleteId: string; type: PassportRecord['type']; title: string }) {
        const id = await call<string | null>('add_record', { p_athlete: i.athleteId, p_type: i.type, p_title: i.title, p_text: i.text ?? null, p_values: i.values ?? null, p_episode: i.episodeId ?? null, p_date: i.date ?? new Date().toISOString().slice(0, 10), p_sport: i.sport ?? null });
        if (!id) setToast(tr('Not allowed: no active grant for this action.', 'غير مسموح: لا يوجد تصريح ساري لهذا الإجراء.'));
        return id ?? null;
      },
      async saveScheduleRule(r) { return did('save_schedule_rule', { p_location: r.locationId, p_hours: r.hours, p_minutes: r.slotMinutes, p_capacity: r.capacity, p_weeks: r.weeksAhead }); },
      async addSlot(i) { return did('add_slot', { p_location: i.locationId, p_start: cairoToUtc(i.day, i.time), p_minutes: i.minutes, p_capacity: i.capacity }); },
      setSlotCapacity(x, c) { void call('set_slot_capacity', { p_slot: x, p_capacity: c }); },
      async blockTime(i) { return did('block_time', { p_location: i.locationId, p_start: i.start, p_end: i.end, p_reason: i.reason ?? null }); },
      unblockTime(b) { void call('unblock_time', { p_block: b }); },
      async moveBooking(b, x) { const ok = await did('move_booking', { p_booking: b, p_slot: x }); if (ok) void sendMessages(); return ok; },
      setScheduleManager(a, l, on) { void call('set_schedule_manager', { p_account: a, p_location: l, p_on: on }); },
      async addLocation(i) { return did('add_location', { p_name: i.name, p_name_ar: i.nameAr, p_area: i.area, p_area_ar: i.areaAr }); },
      async inviteStaff(i) { return did('invite_staff', { p_contact: i.contact, p_role: i.role, p_locations: i.locationIds }); },
      respondStaff(i, ok) { void call('respond_staff', { p_invitation: i, p_accept: ok }); },
      async publishRecord(r) {
        const test = db.records.find((x) => x.id === r)?.type === 'test_result';
        if (!(await did('publish_record', { p_record: r }))) return 'failed';
        if (!test) return 'none';
        const sent = await sendMessages(r);
        // 'none' = this athlete was told a few minutes ago about another session.
        return sent.error ? 'waiting' : sent.data?.status === 'sent' ? 'sent' : sent.data?.status === 'none' ? 'none' : 'waiting';
      },
      openEpisode(a, t) { void call('open_episode', { p_athlete: a, p_title: t }); },
      closeEpisode(e, end) { void call('close_episode', { p_episode: e, p_end_grant: end }); },
      async importResults(rows: ImportRow[], file: string) {
        const r = await call<{ created: number; unmatched: string[] }>('import_results', { p_rows: rows, p_file: file });
        return r ?? { created: 0, unmatched: [] };
      },
      addTeam(i) { void call('add_team', { p_name: i.name, p_sport: i.sport, p_age_group: i.ageGroup ?? null, p_season: i.season ?? null, p_coach: i.coachAccountId ?? null }); },
      moveAthlete(a, t) { void call('move_athlete', { p_athlete: a, p_to_team: t }); },
      endStaff(m) { void call('end_staff', { p_membership: m }); },
      setTestingDayParticipants(d, ids) { void call('set_testing_day_participants', { p_day: d, p_ids: ids }); },
      recordObservation(o) { void call('record_observation', { p_enrollment: o.enrollmentId, p_visit: o.visit, p_metric: o.metric, p_value: o.value ?? null }); },
      requestExport(st) { void call('request_export', { p_study: st }); },
      withdrawParticipant(e) { void call('withdraw_participant', { p_enrollment: e }); },
      setStudyStatus(st, status) { void call('set_study_status', { p_study: st, p_status: status }); },
      setConsent(a, p, on) { void call('set_consent', { p_athlete: a, p_purpose: p, p_on: on }); },
      markRead() { void call('mark_read', {}); },
      log(e) {
        if (['view', 'download', 'export', 'deny'].includes(e.action))
          void sb.rpc('log_event', { p_action: e.action, p_type: e.targetType, p_target: e.targetId, p_athlete: e.athleteId ?? null, p_reason: e.reason ?? null, p_outcome: e.outcome ?? 'ok' });
      },
      reset() { void sb.auth.signOut(); goHome(); },
      openAthlete(id) {
        if (!['tester', 'lab_admin'].includes(db.memberships.find((m) => m.id === session?.membershipId)?.role ?? '') || opened.current.has(id)) return;
        opened.current.add(id);
        void reload(['records']);
      },
      read: (r: PassportRecord) => canRead(db, session, r),
    };
  }, [db, session, lang, tr, toast, busy, reload, clear]);

  // Signed in with a phone code but no account row yet: the sign-in screen shows "create account".
  void authed;
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** Egyptian mobile numbers to E.164 (+20...). Other countries must be typed with +. */
export function normalisePhone(p: string): string {
  const d = p.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  if (d.startsWith('00')) return '+' + d.slice(2);
  if (d.startsWith('20')) return '+' + d;
  if (d.startsWith('0')) return '+20' + d.slice(1);
  return '+20' + d;
}
