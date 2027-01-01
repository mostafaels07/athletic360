import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Ctx, type ImportResult, type ImportRow, type Lang, type Store } from './store';
import { setting, supabase } from './backend';
import type { DeletionPlan } from './deletion';
import { ACTION_TABLES, ALL_TABLES, LAB_ROLES, emptyDb, loadMe, loadTables, missingAthlete, toCamel, type Table } from './load';
import type { DB, PassportRecord } from './types';
import type { Session } from './access';
import { canRead, shown } from './access';
import { turnOff } from './push';
import { cairoToUtc } from './schedule';
import { normalisePhone } from './text';
import type { LinkInfo } from './invites';

// Live store: same Store interface as the demo, backed by the database.
// Reading: what the database rules let this person see (load.ts). Everything is read at sign-in, on a
// change of role, and when the person comes back after a while.
// Writing: each action calls the database function of the same name, then reads again only what it changed.
// The database decides; the checks in access.ts only shape the screens.

const LANG_KEY = 'a360-platform-lang';
/** Coming back to the app reads everything again only after this long. */
const REFRESH_AFTER = 2 * 60e3;
/** Actions that write a notification for someone else. Their phone is told right after (functions/send-push).
 *  checks/load-tables.py compares this list with the database functions. */
const TELLS = new Set(['approve_request', 'decline_request', 'offer_grant', 'accept_offer', 'revoke_grant', 'request_access', 'respond_affiliation',
  'add_record', 'publish_record', 'move_booking', 'cancel_booking', 'set_schedule_manager', 'invite_staff', 'respond_staff', 'report_content', 'close_report', 'request_testing_day', 'invite', 'respond_study', 'leave_study',
  'decide_joins', 'invite_person', 'request_join', 'respond_link', 'end_affiliation', 'join_new', 'invite_org_staff', 'answer_staff_link', 'add_organisation']);
/** The request never reached the server. Every browser words it differently. */
const noConnection = (msg: string) => !navigator.onLine || /failed to fetch|load failed|network/i.test(msg);

export function RemoteStoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(emptyDb);
  const [session, setSession] = useState<Session | null>(null);
  const [lang, setLangState] = useState<Lang>(() => {
    const p = window.__A360_PRINT__?.lang; if (p) return p;
    try { return (JSON.parse(localStorage.getItem(LANG_KEY) || '"ar"') as Lang) || 'ar'; } catch { return 'ar'; }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  /** The newest request for each table: a slow older answer never replaces a newer one. */
  const newest = useRef<Partial<Record<Table, number>>>({});
  const requests = useRef(0);
  const lastFull = useRef(0);
  /** Lab only: athletes whose older results were opened in this visit. */
  const opened = useRef(new Set<string>());

  const tr = useCallback((en: string, ar: string) => (lang === 'ar' ? ar : en), [lang]);

  const clear = useCallback(() => {
    newest.current = {}; opened.current.clear(); lastFull.current = 0; requests.current++;
    setDb(emptyDb()); setSession(null); setConfirmed(null); setBusy(false);
  }, []);

  const reload = useCallback(async (tables: readonly Table[] = ALL_TABLES) => {
    const n = ++requests.current;
    const full = tables === ALL_TABLES;
    if (full) lastFull.current = Date.now();
    tables.forEach((t) => { newest.current[t] = n; });
    try {
      const me = await loadMe();
      if (full && !me.row && !window.__A360_PRINT__) { // a confirmed number without an account: nothing to read yet
        const { data } = await supabase().auth.getSession();
        if (newest.current.accounts === n) { setConfirmed(normalisePhone(`+${data.session?.user.phone?.replace(/^\+/, '') ?? ''}`) || null); setOffline(false); }
        return;
      }
      const part = await loadTables(tables, me, opened.current);
      const fresh = tables.filter((t) => newest.current[t] === n);
      if (!fresh.length) return;
      const use = Object.fromEntries(fresh.map((t) => [t, part[t]])) as Partial<DB>;
      setDb((d) => ({ ...d, ...use }));
      if (full) { setSession(me.session); setConfirmed(null); }
      setOffline(false);
    } catch (e) {
      if (full && lastFull.current) lastFull.current = 1; // long ago: try again when the person comes back
      const msg = String((e as Error).message ?? e);
      if (noConnection(msg)) setOffline(true); else setToast(msg);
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
    if (window.__A360_PRINT__) { void reload(); return; }
    const sb = supabase();
    const start = () => sb.auth.getSession().then(({ data, error }) => {
      if (data.session) return reload();
      setOffline(!!error && noConnection(error.message)); // still signed in, but the sign-in could not be renewed
      setBusy(false);
    });
    void start();
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => { if (!s) clear(); });
    const onFocus = () => { if (document.visibilityState === 'visible' && lastFull.current && Date.now() - lastFull.current > REFRESH_AFTER) void reload(); };
    const onLine = () => { if (navigator.onLine) void start(); else setOffline(true); };
    document.addEventListener('visibilitychange', onFocus);
    addEventListener('online', onLine); addEventListener('offline', onLine);
    return () => { sub.subscription.unsubscribe(); document.removeEventListener('visibilitychange', onFocus); removeEventListener('online', onLine); removeEventListener('offline', onLine); };
  }, [reload, clear]);

  const view = useMemo(() => shown(db, session, lang), [db, session, lang]);
  const store = useMemo<Store>(() => {
    const sb = supabase();
    const explain = (msg: string) => {
      if (noConnection(msg)) return tr('No connection. Nothing was changed. Try again when you are online.', 'مفيش اتصال. مفيش حاجة اتغيرت. جرب تاني لما النت يرجع.');
      if (msg.startsWith('not_allowed:')) return tr('Not allowed: ', 'غير مسموح: ') + msg.slice(12).trim();
      if (/phone provider|sms|provider/i.test(msg)) return tr('Codes on WhatsApp are not connected yet, so this number cannot sign in today.', 'أكواد واتساب لسه مش متوصلة، فالرقم ده مش هيقدر يدخل النهارده.');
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
      if (TELLS.has(fn) && setting('vapidPublicKey')) void sb.functions.invoke('send-push', { body: {} });
      await reload(ACTION_TABLES[fn]);
      return data as T;
    }
    /** For actions with no result: true when the database accepted it. */
    const did = async (fn: string, args: Record<string, unknown>) => { let ok = false; await call(fn, args, { onDone: () => { ok = true; } }); return ok; };
    /** The database has queued a WhatsApp message; this asks the server to send it now. */
    const sendMessages = (recordId?: string) => sb.functions.invoke<{ status: string }>('send-messages', { body: { recordId } });
    const goHome = () => { location.hash = '#/'; };
    /** Joining happens from the person's own space, also for somebody who opened the link at work. */
    const atHome = async () => ['athlete', 'guardian'].includes(db.memberships.find((m) => m.id === session?.membershipId)?.role ?? '') || did('open_own_space', { p_kind: 'guardian' });

    return {
      mode: 'live', busy, offline, db: view, session, lang, tr, toast, confirmed,
      refresh() { if (session) void reload(['joinRequests', 'affiliations', 'notifications']); },
      setLang: setLangState,
      say: setToast,
      async sendCode(phone) {
        const { error } = await sb.auth.signInWithOtp({ phone: normalisePhone(phone) });
        if (error) { setToast(explain(error.message)); return false; }
        return true;
      },
      async verifyCode(phone, code) {
        const { error } = await sb.auth.verifyOtp({ phone: normalisePhone(phone), token: code, type: 'sms' });
        if (error && noConnection(error.message)) { setToast(explain(error.message)); return 'wrong_code'; }
        if (error) { setToast(tr('That code did not work. Check it or ask for a new one.', 'الكود ده مانفعش. راجعه أو اطلب كود جديد.')); return 'wrong_code'; }
        const { data: me, error: failed } = await sb.rpc('my_account');
        if (failed) { setToast(explain(failed.message)); return 'wrong_code'; }
        if (!(me as { id?: string } | null)?.id) { setConfirmed(normalisePhone(phone)); return 'needs_account'; }
        await call('sign_in');
        return 'signed_in';
      },
      signIn() { void call('sign_in'); },
      async signOut() {
        await turnOff('live', '').catch(() => undefined);
        const { error } = await sb.auth.signOut();
        if (error) { setToast(noConnection(error.message) ? tr('No connection. You are still signed in; try again when you are online.', 'مفيش اتصال. إنت لسه مسجل دخول؛ جرب تاني لما النت يرجع.') : error.message); return; }
        clear(); goHome();
      },
      async deletionPlan() {
        const { data, error } = await sb.rpc('my_deletion_plan');
        if (error) setToast(explain(error.message));
        return error ? null : data as DeletionPlan;
      },
      async deleteAccount() {
        setBusy(true);
        const { error } = await sb.rpc('delete_my_account');
        if (error) { setToast(explain(error.message)); setBusy(false); return false; }
        await turnOff('live', '').catch(() => undefined);
        await sb.auth.signOut({ scope: 'local' }); // the sign-in no longer exists on the server
        clear();
        return true;
      },
      createAccount(input) { void call('create_account', { p_name: input.name, p_kind: input.kind, p_locale: lang }).then(() => { if (!location.hash.startsWith('#/join/')) location.hash = '#/onboard'; }); },
      switchMembership(id) { void call('switch_membership', { p_membership: id }).then(goHome); },
      setActiveAthlete(id, page = '/') { void call('set_active_athlete', { p_athlete: id }).then(() => { location.hash = '#' + page; }); },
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
      async linkInfo(code) {
        const { data, error } = await sb.rpc('link_info', { p_link: code });
        return error ? 'error' : data as LinkInfo | null;
      },
      makeInviteLink(ws, team, days) { return call<string>('make_invite_link', { p_workspace: ws, p_team: team ?? null, p_days: days }); },
      stopInviteLink(l) { return did('stop_invite_link', { p_link: l }); },
      decideJoins(ids, ok, team) { return did('decide_joins', { p_requests: ids, p_accept: ok, p_team: team ?? null }); },
      invitePerson(i) { return call<string>('invite_person', { p_name: i.name, p_contact: i.contact, p_note: i.note }); },
      cancelInvitation(i) { return did('cancel_invitation', { p_invitation: i }); },
      openOwnSpace(kind) { return did('open_own_space', { p_kind: kind }); },
      async requestJoin(code, ids) { return (await atHome()) && did('request_join', { p_link: code, p_athletes: ids }); },
      withdrawJoin(j) { return did('withdraw_join', { p_request: j }); },
      async respondLink(i, ids, ok) { return (!ok || await atHome()) && did('respond_link', { p_invitation: i, p_athletes: ids, p_accept: ok }); },
      endAffiliation(a) { return did('end_affiliation', { p_affiliation: a }); },
      async joinNew(code, i) { return !!(await call<string>('join_new', { p_link: code, p_name: i.name, p_locale: lang, p_first: i.firstName, p_last: i.lastName, p_dob: i.dob, p_sex: i.sex, p_sport: i.sport, p_relationship: i.relationship })); },
      async brandOf(ws) {
        const { data, error } = await sb.from('org_brands').select('colour,logo,plate').eq('workspace_id', ws).maybeSingle();
        if (error) setToast(explain(error.message));
        return data ? toCamel(data) : null;
      },
      saveBrand(ws, b) { return did('save_brand', { p_workspace: ws, p_colour: b.colour ?? null, p_logo: b.logo ?? null, p_plate: b.plate ?? null }); },
      addOrganisation(o) { return call('add_organisation', { p_kind: o.kind, p_name: o.name, p_name_ar: o.nameAr, p_sports: o.sports, p_colour: o.brand.colour ?? null, p_logo: o.brand.logo ?? null, p_plate: o.brand.plate ?? null, p_admin_name: o.adminName, p_admin_phone: o.adminPhone }); },
      inviteOrgStaff(i) { return call<string>('invite_org_staff', { p_workspace: i.workspaceId, p_role: i.role, p_name: i.name, p_contact: i.contact }); },
      answerStaffLink(code, ok, name) { return did('answer_staff_link', { p_invitation: code, p_accept: ok, p_name: name, p_locale: lang }); },
      previewYes() { /* only in the preview */ },
      respondAffiliation(inv, accept, share) { void call('respond_affiliation', { p_invitation: inv, p_accept: accept, p_share_summary: share }); },
      book(i) { return call<string>('book', { p_athlete: i.athleteId, p_slot: i.slotId, p_package: i.packageId, p_safety: i.safetyCheckDone }); },
      async cancelBooking(b) { if (await did('cancel_booking', { p_booking: b })) void sendMessages(); }, // when the lab cancels, the athlete is told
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
        return call<ImportResult>('import_results', { p_rows: rows, p_file: file });
      },
      addTeam(i) { void call('add_team', { p_name: i.name, p_sport: i.sport, p_age_group: i.ageGroup ?? null, p_season: i.season ?? null, p_coach: i.coachAccountId ?? null }); },
      moveAthlete(a, t) { void call('move_athlete', { p_athlete: a, p_to_team: t }); },
      endStaff(m) { void call('end_staff', { p_membership: m }); },
      setTestingDayParticipants(d, ids) { void call('set_testing_day_participants', { p_day: d, p_ids: ids }); },
      async requestTestingDay(note) { return did('request_testing_day', { p_note: note }); },
      async reportContent(type, id, reason, note) { return did('report_content', { p_type: type, p_id: id, p_reason: reason, p_note: note }); },
      closeReport(id, remove) { void call('close_report', { p_report: id, p_remove: remove }); },
      async setBlock(a, on) { return did('set_block', { p_account: a, p_on: on }); },
      setPushKind(k, on) { void call('set_push_kind', { p_kind: k, p_on: on }); },
      async saveStudyInfo(st, l, text, version) { return did('save_study_info', { p_study: st, p_lang: l, p_text: text, p_version: version }); },
      respondStudy(i, a, ok) { void call('respond_study', { p_invitation: i, p_athlete: ok ? a : null, p_accept: ok }); },
      leaveStudy(e) { void call('leave_study', { p_enrollment: e }); },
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
        if (!LAB_ROLES.includes(db.memberships.find((m) => m.id === session?.membershipId)?.role ?? '') || opened.current.has(id)) return;
        opened.current.add(id);
        void reload(['records']);
      },
      read: (r: PassportRecord) => canRead(db, session, r),
    };
  }, [db, view, session, lang, tr, toast, busy, offline, confirmed, reload, clear]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
