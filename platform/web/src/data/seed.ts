import { addDays, cairoDay, cairoToUtc, timesFor, weekday } from './schedule';
import { SAMPLE_CREST } from './sample-crest';
import type { DB, PassportRecord, RecordValue, Slot, Study, StudyEnrollment, StudyObservation, StudyIdentityLink } from './types';

// Sample data for the front-end preview. Every person, club, school, clinic and
// university here is fictional. The back end (go 2) replaces this file.

const tests = (
  id: string, label: string, athleteId: string, date: string, sport: string,
  values: Record<string, number>, extra: Partial<PassportRecord> = {},
): PassportRecord => ({
  id, label, athleteId, type: 'test_result', title: 'Assessment', authorAccountId: 'acc_ahmed',
  workspaceId: 'ws_lab', version: 1, visibility: 'published', date, publishedAt: date, sport,
  values: Object.entries(values).map(([metric, value]): RecordValue => ({ metric, value })),
  source: 'lab', device: 'TecnoBody', ...extra,
});

// Adds left/right readings to a test session (shown on the report's side-to-side chart).
const withSides = (r: PassportRecord, sides: Record<string, [number, number]>): PassportRecord => ({
  ...r, values: [...(r.values ?? []), ...Object.entries(sides).flatMap(([metric, [l, rr]]): RecordValue[] => [{ metric, value: l, side: 'L' }, { metric, value: rr, side: 'R' }])],
});

// Sample hours: New Cairo 16:00 to 20:30, closed on Fridays.
const CAIRO_HOURS = Object.fromEntries([0, 1, 2, 3, 4, 6].map((d) => [String(d), { from: '16:00', to: '20:30' }]));
const ZAYED_HOURS = Object.fromEntries([1, 3, 6].map((d) => [String(d), { from: '15:00', to: '21:00' }]));

/** The first 18 open days, partly booked. Ids count open days, so the sample bookings always exist. */
function makeSlots(): Slot[] {
  const out: Slot[] = [];
  let day = cairoDay(new Date());
  for (let d = 1; d <= 18; ) {
    day = addDays(day, 1);
    const times = timesFor({ hours: CAIRO_HOURS, slotMinutes: 90 }, weekday(day));
    if (!times.length) continue;
    times.forEach((t, i) => out.push({ id: `slot_${d}_${i}`, locationId: 'loc_newcairo', start: cairoToUtc(day, t), minutes: 90, capacity: 4, booked: (d * 7 + i * 3) % 5 }));
    d++;
  }
  return out;
}

const STUDY_INFO: Study['info'] = {
  en: {
    purpose: 'Children grow at different speeds. We want to know whether jump power rises with growth or with training, over one season of squash or tennis.',
    steps: 'Three visits to the lab, about 45 minutes each: height, two kinds of jump and a 20 m sprint. The same tests as a normal assessment.',
    risks: 'Tired or sore legs for a day or two, as after training. A tester is always there, and your child can stop at any moment.',
    benefits: 'You get the results of each visit free of charge. The study helps coaches plan training for growing players.',
    privacy: 'Researchers see a code and the numbers, never a name. Only the coordinator can match a code to a person, and every look is logged. The university keeps the numbers for 5 years and gives them to nobody else.',
    contact: 'Prof. Hesham Lotfy, Eastern Sports University, +20 100 555 0802',
    ethics: 'Ethics committee of Eastern Sports University, no. 2026-114, 10 September 2026',
  },
  ar: {
    purpose: 'الأطفال بيكبروا بسرعات مختلفة. عايزين نعرف قوة القفز بتزيد مع النمو ولا مع التدريب، على مدار موسم إسكواش أو تنس.',
    steps: 'تلات زيارات للمعمل، كل واحدة حوالي 45 دقيقة: الطول ونوعين من القفز وسرعة 20 متر. نفس اختبارات القياس العادي.',
    risks: 'تعب أو وجع في الرجلين يوم أو اتنين، زي بعد التمرين. فيه أخصائي موجود طول الوقت، وابنك يقدر يقف في أي لحظة.',
    benefits: 'هتاخد نتايج كل زيارة من غير مقابل. والدراسة بتساعد المدربين يخططوا لتدريب اللاعيبة وهما بيكبروا.',
    privacy: 'الباحثين بيشوفوا كود وأرقام، مش اسم. المنسق بس هو اللي يقدر يعرف الكود بتاع مين، وكل مرة بتتسجل. الجامعة بتحتفظ بالأرقام 5 سنين ومش بتديها لحد تاني.',
    contact: 'أ.د. هشام لطفي، جامعة الشرق الرياضية، ‎+20 100 555 0802',
    ethics: 'لجنة أخلاقيات البحث بجامعة الشرق الرياضية، رقم 2026-114، بتاريخ 10 سبتمبر 2026',
  },
};

function makeStudy(): { enrollments: StudyEnrollment[]; links: StudyIdentityLink[]; obs: StudyObservation[] } {
  const enrollments: StudyEnrollment[] = [];
  const links: StudyIdentityLink[] = [];
  const obs: StudyObservation[] = [];
  const vars = ['height', 'pah', 'cmj', 'sj', 'sprint20'];
  for (let i = 1; i <= 14; i++) {
    const code = `P-${String(i).padStart(3, '0')}`;
    const status = i === 4 ? 'withdrawn' : i > 12 ? 'invited' : 'enrolled';
    const id = `enr_${i}`;
    enrollments.push({ id, studyId: 'study_1', participantCode: code, consentVersion: '1.2', status });
    if (i === 7) links.push({ enrollmentId: id, athleteId: 'ath_youssef' });
    else links.push({ enrollmentId: id, athleteId: `ath_ext_${i}` });
    if (status === 'invited') continue;
    const visits = i === 4 ? 1 : i % 3 === 0 ? 1 : 2;
    for (let v = 1; v <= visits; v++) {
      vars.forEach((m, j) => {
        const missing = (i + v + j) % 11 === 0;
        const base: Record<string, number> = { height: 158 + i, pah: 88 + i * 0.4, cmj: 27 + (i % 5), sj: 25 + (i % 4), sprint20: 3.6 - (i % 6) * 0.04 };
        obs.push({ id: `obs_${i}_${v}_${m}`, enrollmentId: id, visit: v, metric: m, value: missing ? undefined : +(base[m] + (v - 1) * (m === 'sprint20' ? -0.05 : 1.1)).toFixed(2) });
      });
    }
  }
  return { enrollments, links, obs };
}

export function seed(): DB {
  const study = makeStudy();
  return {
    seq: 141,
    accounts: [
      { id: 'acc_salma', name: 'Salma Farid', phone: '+20 100 555 0125', locale: 'en', verifiedAt: '2026-03-02' },
      { id: 'acc_mona', name: 'Mona Adel', phone: '+20 122 555 0131', locale: 'ar', verifiedAt: '2026-02-11' },
      { id: 'acc_omar', name: 'Omar Saleh', phone: '+20 111 555 0140', locale: 'en', verifiedAt: '2026-05-20' },
      { id: 'acc_maya', name: 'Maya Samir', phone: '+20 100 555 0201', locale: 'en', verifiedAt: '2026-01-15' },
      { id: 'acc_karim', name: 'Karim Fouad', phone: '+20 100 555 0301', locale: 'en', verifiedAt: '2026-01-10' },
      { id: 'acc_hany', name: 'Hany Mostafa', phone: '+20 100 555 0401', locale: 'ar', verifiedAt: '2026-01-12' },
      { id: 'acc_rania', name: 'Rania Ibrahim', phone: '+20 100 555 0501', locale: 'en', verifiedAt: '2026-09-01' },
      { id: 'acc_tarek', name: 'Dr. Tarek Nabil', phone: '+20 100 555 0601', locale: 'en', verifiedAt: '2026-04-04' },
      { id: 'acc_dina', name: 'Dina Hassan', phone: '+20 100 555 0701', locale: 'ar', verifiedAt: '2026-06-01' },
      { id: 'acc_sherif', name: 'Dr. Sherif Amin', phone: '+20 100 555 0702', locale: 'en', verifiedAt: '2026-06-01' },
      { id: 'acc_aya', name: 'Dr. Aya Mansour', phone: '+20 100 555 0801', locale: 'en', verifiedAt: '2026-08-01' },
      { id: 'acc_hesham', name: 'Prof. Hesham Lotfy', phone: '+20 100 555 0802', locale: 'en', verifiedAt: '2026-08-01' },
      { id: 'acc_ahmed', name: 'Ahmed Zaki', phone: '+20 100 555 0901', locale: 'en', verifiedAt: '2026-01-02' },
      { id: 'acc_nadia', name: 'Nadia Fahmy', phone: '+20 100 555 0902', locale: 'en', verifiedAt: '2026-01-01' },
      { id: 'acc_khaled', name: 'Khaled Rizk', phone: '+20 100 555 0903', locale: 'ar', verifiedAt: '2026-01-05' },
    ],
    workspaces: [
      { id: 'ws_p_salma', kind: 'personal', name: 'Salma Farid' },
      { id: 'ws_p_mona', kind: 'personal', name: 'Mona Adel' },
      { id: 'ws_p_omar', kind: 'personal', name: 'Omar Saleh' },
      { id: 'ws_lab', kind: 'lab', name: 'Athlete 360° Lab', nameAr: 'معمل Athlete 360°', verifiedAt: '2026-01-01' },
      { id: 'ws_maya', kind: 'coach', name: 'Maya Samir Coaching', nameAr: 'تدريب مايا سمير', verifiedAt: '2026-01-15', sports: ['squash', 'athletics'] },
      { id: 'ws_club', kind: 'club', name: 'Nile Racquet Club', nameAr: 'نادي النيل للراكيت', verifiedAt: '2026-01-10', sports: ['squash', 'tennis', 'padel', 'athletics'] },
      { id: 'ws_academy', kind: 'academy', name: 'The Squash Academy', nameAr: 'أكاديمية الإسكواش', verifiedAt: '2026-01-12', sports: ['squash'] },
      { id: 'ws_school', kind: 'school', name: 'Cairo Horizons School', nameAr: 'مدرسة آفاق القاهرة', verifiedAt: '2026-09-01' },
      { id: 'ws_physio', kind: 'physio', name: 'Motion Physio Clinic', nameAr: 'عيادة موشن للعلاج الطبيعي', verifiedAt: '2026-04-04' },
      { id: 'ws_rehab', kind: 'rehab', name: 'Ramses Rehabilitation Center', nameAr: 'مركز رمسيس للتأهيل', verifiedAt: '2026-06-01' },
      { id: 'ws_uni', kind: 'university', name: 'Eastern Sports University', nameAr: 'جامعة الشرق الرياضية', verifiedAt: '2026-08-01' },
      { id: 'ws_study', kind: 'study', name: 'Study: growth and jump power in U15 racket sports', nameAr: 'دراسة: النمو وقوة القفز في ألعاب المضرب تحت 15', parentId: 'ws_uni', verifiedAt: '2026-09-15' },
    ],
    memberships: [
      { id: 'm1', accountId: 'acc_salma', workspaceId: 'ws_p_salma', role: 'athlete', status: 'active', start: '2026-03-02' },
      { id: 'm2', accountId: 'acc_mona', workspaceId: 'ws_p_mona', role: 'guardian', status: 'active', start: '2026-02-11' },
      { id: 'm3', accountId: 'acc_omar', workspaceId: 'ws_p_omar', role: 'athlete', status: 'active', start: '2026-05-20' },
      { id: 'm4', accountId: 'acc_maya', workspaceId: 'ws_maya', role: 'coach', status: 'active', start: '2026-01-15' },
      { id: 'm5', accountId: 'acc_maya', workspaceId: 'ws_club', role: 'coach', status: 'active', start: '2026-02-01' },
      { id: 'm6', accountId: 'acc_karim', workspaceId: 'ws_club', role: 'admin', status: 'active', start: '2026-01-10' },
      { id: 'm7', accountId: 'acc_hany', workspaceId: 'ws_academy', role: 'admin', status: 'active', start: '2026-01-12' },
      { id: 'm8', accountId: 'acc_hany', workspaceId: 'ws_academy', role: 'coach', status: 'active', start: '2026-01-12' },
      { id: 'm9', accountId: 'acc_rania', workspaceId: 'ws_school', role: 'admin', status: 'active', start: '2026-09-01' },
      { id: 'm10', accountId: 'acc_tarek', workspaceId: 'ws_physio', role: 'clinician', status: 'active', start: '2026-04-04' },
      { id: 'm11', accountId: 'acc_dina', workspaceId: 'ws_rehab', role: 'reception', status: 'active', start: '2026-06-01' },
      { id: 'm12', accountId: 'acc_sherif', workspaceId: 'ws_rehab', role: 'clinician', status: 'active', start: '2026-06-01' },
      { id: 'm13', accountId: 'acc_aya', workspaceId: 'ws_study', role: 'researcher', status: 'active', start: '2026-09-15' },
      { id: 'm14', accountId: 'acc_hesham', workspaceId: 'ws_uni', role: 'coordinator', status: 'active', start: '2026-08-01' },
      { id: 'm15', accountId: 'acc_hesham', workspaceId: 'ws_study', role: 'coordinator', status: 'active', start: '2026-09-15' },
      { id: 'm16', accountId: 'acc_ahmed', workspaceId: 'ws_lab', role: 'tester', status: 'active', start: '2026-01-02' },
      { id: 'm17', accountId: 'acc_nadia', workspaceId: 'ws_lab', role: 'lab_admin', status: 'active', start: '2026-01-01' },
      { id: 'm19', accountId: 'acc_khaled', workspaceId: 'ws_lab', role: 'reception', status: 'active', start: '2026-01-05' },
      { id: 'm18', accountId: 'acc_sherif', workspaceId: 'ws_maya', role: 'coach', status: 'ended', start: '2026-02-01', end: '2026-05-01' },
    ],
    athletes: [
      { id: 'ath_salma', code: 'A360-0125', firstName: 'Salma', lastName: 'Farid', firstNameAr: 'سلمى', lastNameAr: 'فريد', dob: '2007-04-18', sex: 'F', sports: ['squash'], dominance: 'Right', createdAt: '2026-03-02' },
      { id: 'ath_youssef', code: 'A360-0131', firstName: 'Youssef', lastName: 'Adel', firstNameAr: 'يوسف', lastNameAr: 'عادل', dob: '2012-06-03', sex: 'M', sports: ['squash'], dominance: 'Right', createdAt: '2026-02-11' },
      { id: 'ath_laila', code: 'A360-0132', firstName: 'Laila', lastName: 'Adel', firstNameAr: 'ليلى', lastNameAr: 'عادل', dob: '2015-01-22', sex: 'F', sports: ['tennis'], dominance: 'Left', createdAt: '2026-09-20' },
      { id: 'ath_omar', code: 'A360-0140', firstName: 'Omar', lastName: 'Saleh', firstNameAr: 'عمر', lastNameAr: 'صالح', dob: '2005-11-09', sex: 'M', sports: ['athletics', 'padel'], dominance: 'Right', createdAt: '2026-05-20' },
    ],
    authorities: [
      { id: 'au1', athleteId: 'ath_salma', controllerAccountId: 'acc_salma', relationship: 'self', verifiedAt: '2026-03-02' },
      { id: 'au2', athleteId: 'ath_youssef', controllerAccountId: 'acc_mona', relationship: 'guardian', verifiedAt: '2026-02-11', validUntil: '2030-06-03' },
      { id: 'au3', athleteId: 'ath_laila', controllerAccountId: 'acc_mona', relationship: 'guardian', verifiedAt: '2026-09-20', validUntil: '2033-01-22' },
      { id: 'au4', athleteId: 'ath_omar', controllerAccountId: 'acc_omar', relationship: 'self', verifiedAt: '2026-05-20' },
    ],
    teams: [
      { id: 'tm_c_sq', workspaceId: 'ws_club', name: 'Squash senior squad', sport: 'squash', ageGroup: 'Senior', season: '2026/27', coachAccountId: 'acc_maya' },
      { id: 'tm_c_ath', workspaceId: 'ws_club', name: 'Sprint group', sport: 'athletics', ageGroup: 'U23', season: '2026/27', coachAccountId: 'acc_maya' },
      { id: 'tm_c_ten', workspaceId: 'ws_club', name: 'Tennis U16', sport: 'tennis', ageGroup: 'U16', season: '2026/27' },
      { id: 'tm_a_u15', workspaceId: 'ws_academy', name: 'U15 performance', sport: 'squash', ageGroup: 'U15', season: '2026/27', coachAccountId: 'acc_hany' },
      { id: 'tm_a_u13', workspaceId: 'ws_academy', name: 'U13 development', sport: 'squash', ageGroup: 'U13', season: '2026/27', coachAccountId: 'acc_hany' },
      { id: 'tm_s_g6', workspaceId: 'ws_school', name: 'Grade 6', sport: 'athletics', ageGroup: 'Grade 6', season: '2026/27' },
      { id: 'tm_s_g7', workspaceId: 'ws_school', name: 'Grade 7', sport: 'athletics', ageGroup: 'Grade 7', season: '2026/27' },
    ],
    affiliations: [
      { id: 'af1', athleteId: 'ath_salma', workspaceId: 'ws_club', teamId: 'tm_c_sq', season: '2026/27', start: '2026-09-01', status: 'accepted' },
      { id: 'af2', athleteId: 'ath_youssef', workspaceId: 'ws_academy', teamId: 'tm_a_u15', season: '2026/27', start: '2026-09-01', status: 'accepted' },
      { id: 'af3', athleteId: 'ath_omar', workspaceId: 'ws_club', teamId: 'tm_c_ath', season: '2026/27', start: '2026-09-01', status: 'accepted' },
      { id: 'af4', athleteId: 'ath_laila', workspaceId: 'ws_school', teamId: 'tm_s_g6', season: '2026/27', start: '2026-12-15', status: 'pending' },
      { id: 'af5', athleteId: 'ath_ext_a', workspaceId: 'ws_academy', teamId: 'tm_a_u15', season: '2026/27', start: '2026-09-01', status: 'accepted' },
      { id: 'af6', athleteId: 'ath_ext_b', workspaceId: 'ws_academy', teamId: 'tm_a_u13', season: '2026/27', start: '2026-09-01', status: 'accepted' },
      { id: 'af7', athleteId: 'ath_ext_c', workspaceId: 'ws_academy', teamId: 'tm_a_u15', season: '2026/27', start: '2026-12-01', status: 'pending' },
      { id: 'af8', athleteId: 'ath_ext_d', workspaceId: 'ws_club', teamId: 'tm_c_ten', season: '2026/27', start: '2026-12-01', status: 'declined' },
    ],
    records: [
      // Salma: tests, then knee rehabilitation episode E7 at Motion Physio, then summary S3.
      tests('r_s_t5', 'T5', 'ath_salma', '2026-03-14', 'squash', { sprint10: 1.98, sprint20: 3.41, cod505: 2.61, cmj: 31.2, sj: 28.9, peakPower: 44.1, reaction: 412, sway: 318, kneeExt: 2.41, hipRom: 38, ankleRom: 41, height: 166.0 }),
      tests('r_s_t6', 'T6', 'ath_salma', '2026-06-20', 'squash', { sprint10: 1.95, sprint20: 3.36, cod505: 2.55, cmj: 32.6, sj: 30.1, peakPower: 45.8, reaction: 398, sway: 290, kneeExt: 2.52, hipRom: 40, ankleRom: 42, height: 166.2 }),
      tests('r_s_t7', 'T7', 'ath_salma', '2026-09-19', 'squash', { sprint10: 1.93, sprint20: 3.33, cod505: 2.52, cmj: 33.4, sj: 30.8, peakPower: 46.7, reaction: 391, sway: 271, kneeExt: 2.58, hipRom: 41, ankleRom: 43, height: 166.3 }),
      tests('r_s_t8', 'T8', 'ath_salma', '2026-11-22', 'squash', { cmj: 29.8, sj: 27.7, sway: 344, kneeExt: 2.21, ankleRom: 39 }, { title: 'Retest after knee rehabilitation' }),
      withSides(tests('r_s_t9', 'T9', 'ath_salma', '2026-12-13', 'squash', { sprint10: 1.97, sprint20: 3.39, cod505: 2.6, cmj: 32.1, sj: 29.9, peakPower: 45.0, reaction: 395, sway: 286, kneeExt: 2.49, hipRom: 41, ankleRom: 42 }), { kneeExt: [2.36, 2.62], hipRom: [39, 43], ankleRom: [41, 43] }),
      { id: 'r_s_rep', label: 'R3', athleteId: 'ath_salma', type: 'report', title: 'Full assessment report, December 2026', authorAccountId: 'acc_ahmed', workspaceId: 'ws_lab', version: 1, visibility: 'published', date: '2026-12-14', publishedAt: '2026-12-14', source: 'lab', sport: 'squash', text: 'Power and speed are back within 2-4% of September. Left-right knee strength gap is now 10%. Priority: single-leg power and deceleration.' },
      { id: 'r_s_n1', label: 'N1', athleteId: 'ath_salma', type: 'clinical_note', title: 'Initial assessment notes', episodeId: 'ep_e7', authorAccountId: 'acc_tarek', workspaceId: 'ws_physio', version: 1, visibility: 'private', date: '2026-10-21', source: 'professional', text: 'Private working note. Anterior knee pain on landing, left. Plan: load management, quadriceps strength, landing mechanics.' },
      { id: 'r_s_a1', label: 'A1', athleteId: 'ath_salma', type: 'assessment', title: 'Week 4 assessment', episodeId: 'ep_e7', authorAccountId: 'acc_tarek', workspaceId: 'ws_physio', version: 2, visibility: 'private', date: '2026-11-18', source: 'professional', values: [{ metric: 'kneeExt', value: 2.05, side: 'L' }, { metric: 'kneeExt', value: 2.44, side: 'R' }], text: 'Strength asymmetry 16%. Pain-free single-leg squat to 60°.' },
      { id: 'r_s_s3', label: 'S3', athleteId: 'ath_salma', type: 'summary', title: 'Return-to-training summary', episodeId: 'ep_e7', authorAccountId: 'acc_tarek', workspaceId: 'ws_physio', version: 1, visibility: 'published', date: '2026-12-10', publishedAt: '2026-12-10', source: 'professional', text: 'Salma completed 7 weeks of knee rehabilitation. She can return to full squash training. Build single-leg power gradually over 4 weeks; avoid more than two high-volume jump sessions a week until the retest.' },
      { id: 'r_s_g1', label: 'G1', athleteId: 'ath_salma', type: 'goal', title: 'Reach CMJ 34 cm by March 2027', authorAccountId: 'acc_salma', workspaceId: 'ws_p_salma', version: 1, visibility: 'published', date: '2026-12-15', source: 'self', values: [{ metric: 'cmj', value: 34 }] },

      // Youssef (U15 squash, academy). Growth tracking included.
      tests('r_y_t1', 'T1', 'ath_youssef', '2026-02-21', 'squash', { sprint20: 3.78, cod505: 2.86, cmj: 24.1, sj: 22.6, mbThrow: 5.1, reaction: 455, sway: 402, height: 156.2, pah: 87.1 }),
      tests('r_y_t2', 'T2', 'ath_youssef', '2026-05-23', 'squash', { sprint20: 3.71, cod505: 2.8, cmj: 25.6, sj: 23.8, mbThrow: 5.4, reaction: 441, sway: 376, height: 158.9, pah: 88.6 }),
      tests('r_y_t3', 'T3', 'ath_youssef', '2026-09-12', 'squash', { sprint20: 3.66, cod505: 2.74, cmj: 26.9, sj: 24.7, mbThrow: 5.9, reaction: 433, sway: 351, height: 162.1, pah: 90.4 }),
      withSides(tests('r_y_t4', 'T4', 'ath_youssef', '2026-12-05', 'squash', { sprint20: 3.6, cod505: 2.7, cmj: 28.3, sj: 25.9, mbThrow: 6.2, reaction: 426, sway: 330, height: 164.4, pah: 91.7 }), { cod505: [2.74, 2.66], sway: [352, 308] }),
      { id: 'r_y_rep', label: 'R2', athleteId: 'ath_youssef', type: 'report', title: 'Season report, December 2026', authorAccountId: 'acc_ahmed', workspaceId: 'ws_lab', version: 1, visibility: 'published', date: '2026-12-06', publishedAt: '2026-12-06', source: 'lab', sport: 'squash', text: 'Youssef grew 8.2 cm since February and is near his growth spurt peak. Jump height improved 17%. Keep strength loads moderate while growing fast.' },
      { id: 'r_y_g1', label: 'G1', athleteId: 'ath_youssef', type: 'goal', title: '20 m sprint under 3.55 s by spring', authorAccountId: 'acc_hany', workspaceId: 'ws_academy', version: 1, visibility: 'published', date: '2026-12-07', source: 'professional', values: [{ metric: 'sprint20', value: 3.55 }] },
      { id: 'r_y_tn1', label: 'N2', athleteId: 'ath_youssef', type: 'training_note', title: 'Training block Dec-Feb', authorAccountId: 'acc_hany', workspaceId: 'ws_academy', version: 1, visibility: 'private', date: '2026-12-07', source: 'professional', text: 'Two plyometric sessions a week, low volume. Acceleration drills before court sessions.' },

      // Laila (tennis, school testing day pending).
      tests('r_l_t1', 'T1', 'ath_laila', '2026-10-03', 'tennis', { sprint20: 4.21, cod505: 3.12, cmj: 19.8, reaction: 498, sway: 455, height: 142.3, pah: 84.0 }),

      // Omar (sprinter, club). Coach Maya has an active grant.
      tests('r_o_t1', 'T1', 'ath_omar', '2026-06-06', 'athletics', { sprint10: 1.74, sprint20: 2.98, cmj: 44.2, sj: 40.6, peakPower: 58.3, kneeExt: 3.21, reaction: 351 }),
      tests('r_o_t2', 'T2', 'ath_omar', '2026-10-10', 'athletics', { sprint10: 1.71, sprint20: 2.94, cmj: 45.9, sj: 41.8, peakPower: 60.1, kneeExt: 3.33, reaction: 344 }),
      { id: 'r_o_g1', label: 'G1', athleteId: 'ath_omar', type: 'goal', title: '10 m split under 1.68 s', authorAccountId: 'acc_maya', workspaceId: 'ws_club', version: 1, visibility: 'published', date: '2026-10-12', source: 'professional', values: [{ metric: 'sprint10', value: 1.68 }] },
      { id: 'r_o_pu', label: 'U1', athleteId: 'ath_omar', type: 'progress_update', title: 'Progress update, November', authorAccountId: 'acc_maya', workspaceId: 'ws_club', version: 1, visibility: 'published', date: '2026-11-30', source: 'professional', text: 'Block start reaction is consistent. Next block: max velocity work twice a week.' },
    ],
    episodes: [
      { id: 'ep_e7', label: 'E7', athleteId: 'ath_salma', workspaceId: 'ws_physio', clinicianAccountId: 'acc_tarek', title: 'Left knee rehabilitation', openedAt: '2026-10-21', closedAt: '2026-12-10', status: 'closed' },
      { id: 'ep_r1', label: 'E1', athleteId: 'ath_omar', workspaceId: 'ws_rehab', clinicianAccountId: 'acc_sherif', title: 'Hamstring strain, right', openedAt: '2026-12-16', status: 'open' },
    ],
    grants: [
      { id: 'g_p1', athleteId: 'ath_salma', recipientAccountId: 'acc_tarek', recipientWorkspaceId: 'ws_physio', role: 'clinician', purpose: 'Knee rehabilitation (episode E7)', itemIds: ['r_s_t7'], episodeId: 'ep_e7', actions: ['read', 'write_episode'], start: '2026-10-20', expiry: '2027-01-19', approvedBy: 'acc_salma', status: 'active', onwardSharing: false },
      { id: 'g_c1', athleteId: 'ath_salma', recipientAccountId: 'acc_maya', recipientWorkspaceId: 'ws_maya', role: 'coach', purpose: 'Plan the next training block', itemIds: ['r_s_s3', 'r_s_t9'], actions: ['read', 'write_goal'], start: '2026-12-20', expiry: '2027-02-14', status: 'pending', onwardSharing: false },
      { id: 'g_y_a', athleteId: 'ath_youssef', recipientAccountId: 'acc_hany', recipientWorkspaceId: 'ws_academy', role: 'coach', purpose: 'Season 2026/27 tracking', itemIds: ['r_y_t1', 'r_y_t2', 'r_y_t3', 'r_y_t4', 'r_y_rep'], actions: ['read', 'read_new_tests', 'write_goal', 'write_training_note'], start: '2026-09-01', expiry: '2027-06-30', approvedBy: 'acc_mona', status: 'active', onwardSharing: false },
      { id: 'g_o_m', athleteId: 'ath_omar', recipientAccountId: 'acc_maya', recipientWorkspaceId: 'ws_club', role: 'coach', purpose: 'Sprint group 2026/27', itemIds: ['r_o_t1', 'r_o_t2'], actions: ['read', 'read_new_tests', 'write_goal', 'write_training_note'], start: '2026-09-01', expiry: '2027-06-30', approvedBy: 'acc_omar', status: 'active', onwardSharing: false },
      { id: 'g_o_r', athleteId: 'ath_omar', recipientAccountId: 'acc_sherif', recipientWorkspaceId: 'ws_rehab', role: 'clinician', purpose: 'Hamstring rehabilitation (episode E1)', itemIds: ['r_o_t2'], episodeId: 'ep_r1', actions: ['read', 'write_episode'], start: '2026-12-16', expiry: '2027-02-16', approvedBy: 'acc_omar', status: 'active', onwardSharing: false },
      { id: 'g_l_s', athleteId: 'ath_laila', recipientAccountId: 'acc_rania', recipientWorkspaceId: 'ws_school', role: 'admin', purpose: 'School testing day, January 2027', itemIds: [], actions: ['read'], start: '2027-01-14', expiry: '2027-02-28', status: 'pending', onwardSharing: false },
      { id: 'g_old', athleteId: 'ath_salma', recipientAccountId: 'acc_hany', recipientWorkspaceId: 'ws_academy', role: 'coach', purpose: 'Junior squad 2025', itemIds: ['r_s_t5'], actions: ['read'], start: '2026-03-15', expiry: '2026-08-31', approvedBy: 'acc_salma', status: 'expired', onwardSharing: false },
    ],
    invitations: [
      { id: 'inv1', purpose: 'access_request', fromAccountId: 'acc_maya', fromWorkspaceId: 'ws_maya', recipientContact: '+20 100 555 0125', recipientAccountId: 'acc_salma', athleteId: 'ath_salma', grantId: 'g_c1', note: 'Hi Salma, I would like to see the physio summary and your December test to plan the next 8 weeks.', createdAt: '2026-12-19T09:12:00Z', expiresAt: '2027-01-02T09:12:00Z', status: 'pending' },
      { id: 'inv2', purpose: 'affiliation', fromAccountId: 'acc_rania', fromWorkspaceId: 'ws_school', recipientContact: '+20 122 555 0131', recipientAccountId: 'acc_mona', athleteId: 'ath_laila', grantId: 'g_l_s', note: 'Grade 6 testing day on 14 January. Please confirm Laila can take part and who may see her summary.', createdAt: '2026-12-15T07:30:00Z', expiresAt: '2027-01-10T07:30:00Z', status: 'pending' },
      { id: 'inv3', purpose: 'claim_passport', fromAccountId: 'acc_tarek', fromWorkspaceId: 'ws_physio', recipientContact: '+20 109 555 0177', createdAt: '2026-12-18T12:00:00Z', expiresAt: '2026-12-25T12:00:00Z', status: 'pending', note: 'New patient: link or create a passport.' },
      { id: 'inv4', purpose: 'affiliation', fromAccountId: 'acc_hany', fromWorkspaceId: 'ws_academy', recipientContact: '+20 100 555 0777', athleteId: 'ath_ext_c', createdAt: '2026-12-01T10:00:00Z', expiresAt: '2026-12-29T10:00:00Z', status: 'pending', note: 'U15 performance squad 2026/27' },
      { id: 'inv5', purpose: 'study', fromAccountId: 'acc_hesham', fromWorkspaceId: 'ws_study', recipientContact: '+20 100 555 0613', createdAt: '2026-12-12T10:00:00Z', expiresAt: '2027-01-12T10:00:00Z', status: 'pending', note: 'Invitation to take part, participant P-013' },
      { id: 'inv6', purpose: 'study', fromAccountId: 'acc_hesham', fromWorkspaceId: 'ws_study', recipientContact: '+20 122 555 0131', recipientAccountId: 'acc_mona', createdAt: '2026-12-14T10:00:00Z', expiresAt: '2027-01-14T10:00:00Z', status: 'pending', note: 'Growth, maturity and jump power in U15 racket sports' },
    ],
    // The academy's own look, on every page it shares with Athlete 360°.
    brands: [{ workspaceId: 'ws_academy', colour: '#1034a6', logo: SAMPLE_CREST }],
    // Links the academy shared in its WhatsApp groups: everyone, and one squad. One parent used the second.
    inviteLinks: [{ id: 'squashacademy', workspaceId: 'ws_academy', createdBy: 'acc_hany', createdAt: '2026-12-28T09:00:00Z', expiresAt: '2027-12-31T21:00:00Z' },
      { id: 'g5b0c9e2a7d4f41c8a36e', workspaceId: 'ws_academy', teamId: 'tm_a_u13', createdBy: 'acc_hany', createdAt: '2026-12-20T09:00:00Z', expiresAt: '2027-06-30T21:00:00Z' }],
    joinRequests: [{ id: 'jr1', linkId: 'g5b0c9e2a7d4f41c8a36e', workspaceId: 'ws_academy', teamId: 'tm_a_u13', athleteId: 'ath_laila', askedBy: 'acc_mona', createdAt: '2026-12-21T17:20:00Z', status: 'pending' }],
    locations: [
      { id: 'loc_newcairo', name: 'Athlete 360° Lab, New Cairo', nameAr: 'معمل Athlete 360°، القاهرة الجديدة', area: 'New Cairo', areaAr: 'القاهرة الجديدة', kind: 'lab' },
      { id: 'loc_zayed', name: 'Athlete 360° Lab, Sheikh Zayed (sample)', nameAr: 'معمل Athlete 360°، الشيخ زايد (تجريبي)', area: 'Sheikh Zayed', areaAr: 'الشيخ زايد', kind: 'lab' },
      { id: 'loc_mobile', name: 'Mobile lab at your club or school', nameAr: 'المعمل المتنقل في ناديك أو مدرستك', area: 'Greater Cairo', areaAr: 'القاهرة الكبرى', kind: 'mobile' },
    ],
    packages: [
      { id: 'pk_base', name: 'Baseline assessment', nameAr: 'التقييم الأساسي', minutes: 90, tests: 18, description: 'Full test battery, growth check, digital passport and report.', descriptionAr: 'مجموعة الاختبارات الكاملة، متابعة النمو، جواز الأداء الرقمي والتقرير.' },
      { id: 'pk_retest', name: 'Retest', nameAr: 'إعادة القياس', minutes: 45, tests: 8, description: 'Same protocol on the tests that matter for your goal.', descriptionAr: 'نفس البروتوكول على الاختبارات المهمة لهدفك.' },
      { id: 'pk_return', name: 'Return to sport', nameAr: 'العودة للرياضة', minutes: 75, tests: 12, description: 'Strength, balance and power side by side, to compare with your baseline.', descriptionAr: 'القوة والتوازن والقدرة لكل جانب، للمقارنة بتقييمك الأساسي.' },
    ],
    slots: makeSlots(),
    scheduleRules: [
      { locationId: 'loc_newcairo', hours: CAIRO_HOURS, slotMinutes: 90, capacity: 4, weeksAhead: 4 },
      { locationId: 'loc_zayed', hours: ZAYED_HOURS, slotMinutes: 90, capacity: 3, weeksAhead: 4 },
    ],
    scheduleBlocks: [],
    scheduleManagers: [{ id: 'sm_1', accountId: 'acc_khaled', locationId: 'loc_newcairo', givenBy: 'acc_nadia', start: '2026-12-01' }],
    bookings: [
      { id: 'bk1', athleteId: 'ath_youssef', bookedBy: 'acc_mona', slotId: 'slot_6_1', packageId: 'pk_retest', status: 'confirmed', createdAt: '2026-12-08', payment: 'pay_at_lab', safetyCheckDone: true },
      { id: 'bk2', athleteId: 'ath_salma', bookedBy: 'acc_salma', slotId: 'slot_2_0', packageId: 'pk_return', status: 'confirmed', createdAt: '2026-12-15', payment: 'pay_at_lab', safetyCheckDone: true },
      { id: 'bk3', athleteId: 'ath_omar', bookedBy: 'acc_omar', slotId: 'slot_2_1', packageId: 'pk_retest', status: 'confirmed', createdAt: '2026-12-17', payment: 'pay_at_lab', safetyCheckDone: false },
    ],
    testingDays: [
      { id: 'td_academy', workspaceId: 'ws_academy', title: 'U15 winter testing day', date: '2027-01-09', locationId: 'loc_mobile', participants: ['ath_youssef', 'ath_ext_a'], status: 'planned' },
      { id: 'td_school', workspaceId: 'ws_school', title: 'Grade 6 assessment day', date: '2027-01-14', locationId: 'loc_mobile', participants: [], status: 'planned' },
      { id: 'td_lab', workspaceId: 'ws_lab', title: 'Open testing day, New Cairo', date: '2027-01-16', locationId: 'loc_newcairo', participants: ['ath_omar'], status: 'planned' },
    ],
    studies: [
      { id: 'study_1', workspaceId: 'ws_study', universityId: 'ws_uni', title: 'Growth, maturity and jump power in U15 racket sports', question: 'Does jump power track percent of predicted adult height across one season?', variables: ['height', 'pah', 'cmj', 'sj', 'sprint20'], visits: 3, protocolVersion: '1.2', approvalFrom: '2026-09-15', approvalTo: '2027-08-31', status: 'collecting', targetSample: 40, info: STUDY_INFO },
    ],
    enrollments: study.enrollments,
    identityLinks: study.links,
    observations: study.obs,
    consents: [
      { id: 'c1', subjectAthleteId: 'ath_salma', givenBy: 'acc_salma', purpose: 'testing', version: '1.0', grantedAt: '2026-03-02' },
      { id: 'c2', subjectAthleteId: 'ath_salma', givenBy: 'acc_salma', purpose: 'data_processing', version: '1.0', grantedAt: '2026-03-02' },
      { id: 'c3', subjectAthleteId: 'ath_salma', givenBy: 'acc_salma', purpose: 'photos', version: '1.0', withdrawnAt: '2026-06-01', grantedAt: '2026-03-02' },
      { id: 'c4', subjectAthleteId: 'ath_youssef', givenBy: 'acc_mona', purpose: 'testing', version: '1.0', grantedAt: '2026-02-11' },
      { id: 'c5', subjectAthleteId: 'ath_youssef', givenBy: 'acc_mona', purpose: 'data_processing', version: '1.0', grantedAt: '2026-02-11' },
      { id: 'c6', subjectAthleteId: 'ath_youssef', givenBy: 'acc_mona', purpose: 'research_contact', version: '1.2', grantedAt: '2026-09-20' },
      { id: 'c7', subjectAthleteId: 'ath_laila', givenBy: 'acc_mona', purpose: 'testing', version: '1.0', grantedAt: '2026-09-20' },
      { id: 'c10', subjectAthleteId: 'ath_laila', givenBy: 'acc_mona', purpose: 'data_processing', version: '1.0', grantedAt: '2026-09-20' },
      { id: 'c8', subjectAthleteId: 'ath_omar', givenBy: 'acc_omar', purpose: 'testing', version: '1.0', grantedAt: '2026-05-20' },
      { id: 'c9', subjectAthleteId: 'ath_omar', givenBy: 'acc_omar', purpose: 'data_processing', version: '1.0', grantedAt: '2026-05-20' },
    ],
    audit: [
      { id: 'au_1', at: '2026-12-19T09:12:00Z', actorAccountId: 'acc_maya', workspaceId: 'ws_maya', action: 'invite', targetType: 'grant', targetId: 'g_c1', athleteId: 'ath_salma', outcome: 'ok', reason: 'Access request sent' },
      { id: 'au_2', at: '2026-12-10T15:02:00Z', actorAccountId: 'acc_tarek', workspaceId: 'ws_physio', action: 'publish', targetType: 'record', targetId: 'r_s_s3', athleteId: 'ath_salma', outcome: 'ok' },
      { id: 'au_3', at: '2026-12-10T15:05:00Z', actorAccountId: 'acc_tarek', workspaceId: 'ws_physio', action: 'update', targetType: 'episode', targetId: 'ep_e7', athleteId: 'ath_salma', outcome: 'ok', reason: 'Episode closed' },
      { id: 'au_4', at: '2026-12-14T11:40:00Z', actorAccountId: 'acc_ahmed', workspaceId: 'ws_lab', action: 'publish', targetType: 'record', targetId: 'r_s_t9', athleteId: 'ath_salma', outcome: 'ok' },
      { id: 'au_5', at: '2026-11-03T18:22:00Z', actorAccountId: 'acc_tarek', workspaceId: 'ws_physio', action: 'view', targetType: 'record', targetId: 'r_s_t7', athleteId: 'ath_salma', outcome: 'ok' },
      { id: 'au_6', at: '2026-12-07T10:10:00Z', actorAccountId: 'acc_hany', workspaceId: 'ws_academy', action: 'view', targetType: 'record', targetId: 'r_y_t4', athleteId: 'ath_youssef', outcome: 'ok' },
      { id: 'au_7', at: '2026-12-08T08:00:00Z', actorAccountId: 'acc_mona', action: 'create', targetType: 'booking', targetId: 'bk1', athleteId: 'ath_youssef', outcome: 'ok' },
    ],
    notifications: [
      { id: 'n1', accountId: 'acc_salma', at: '2026-12-19T09:12:00Z', text: 'Coach Maya Samir asked to see 2 items from your passport.', textAr: 'الكوتش مايا سمير طلبت تشوف عنصرين من جوازك.', read: false, link: '/inbox', fromAccountId: 'acc_maya', athleteId: 'ath_salma' },
      { id: 'n2', accountId: 'acc_salma', at: '2026-12-14T11:40:00Z', text: 'Your December results (T9) and report are ready.', textAr: 'نتايج ديسمبر (T9) والتقرير جاهزين.', read: true, link: '/passport', fromAccountId: 'acc_ahmed', athleteId: 'ath_salma' },
      { id: 'n3', accountId: 'acc_mona', at: '2026-12-15T07:30:00Z', text: 'Cairo Horizons School invited Laila to a testing day.', textAr: 'مدرسة آفاق القاهرة دعت ليلى ليوم قياس.', read: false, link: '/inbox', fromAccountId: 'acc_rania', athleteId: 'ath_laila' },
    ],
    accountBlocks: [],
    contentReports: [],
  };
}
