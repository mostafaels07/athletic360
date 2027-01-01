import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { activeMembership, controlledAthletes, ROLE_LABEL } from '../data/access';
import { enamel } from '../data/brand';
import { runsOrg, type LinkInfo } from '../data/invites';
import { siteLink } from '../data/links';
import { SPORTS } from '../data/metrics';
import { canMessage, nameOk, normalisePhone, plainDigits } from '../data/text';
import type { Athlete } from '../data/types';
import { Dial } from '../ui/Dial';
import { Icon, Logo, Pill, aName, age, go } from '../ui/ui';
import { SiteLinks } from './Common';

// The page an invitation opens, in both brands: #/join/<code>. Number, code, who it is, and the organisation's answer, without
// leaving it. Each is a quarter turn of the dial. Opening the page changes nothing, so WhatsApp's own preview cannot use a link up.

/** undefined: still asking. */
function useLink(code: string | undefined): { info: LinkInfo | null | 'error' | undefined; again(): void } {
  const s = useStore();
  const [got, setGot] = useState<{ code: string; info: LinkInfo | null | 'error' }>();
  const [n, setN] = useState(0);
  const who = s.session?.accountId ?? s.confirmed;
  useEffect(() => {
    if (!code) return;
    let on = true;
    void s.linkInfo(code).then((info) => { if (on) setGot({ code, info }); });
    return () => { on = false; };
  }, [code, who, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { info: !code ? null : got?.code === code ? got.info : undefined, again: () => setN((x) => x + 1) };
}

// Android closes a page that waits behind WhatsApp. The number stays on this phone for ten minutes, so it opens at the code again.
interface Sent { code: string; phone: string; at: number }
const KEY = 'a360-join';
const lastSent = (code?: string): Sent | null => { try { const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Sent | null; return k && k.code === code && Date.now() - k.at < 6e5 ? k : null; } catch { return null; } };
const keep = (x: Sent | null) => { try { if (x) localStorage.setItem(KEY, JSON.stringify(x)); else localStorage.removeItem(KEY); } catch { /* only for this visit */ } };

/** 010 1234 5678 */
const local = (n: string) => (n.startsWith('+20') ? `0${n.slice(3)}`.replace(/^(\d{3})(\d{4})(\d+)$/, '$1 $2 $3') : n);

type Tr = (en: string, ar: string) => string;
/** Arabic says "waits for you" differently for a club (he) and an academy (she). */
const he = (i: LinkInfo) => i.orgKind === 'club' || i.orgKind === 'rehab';
const A360 = 'Athlete\u00a0360°';

interface View { at: string; turn: number; small?: boolean; wait?: boolean; h: ReactNode; p?: ReactNode; body?: ReactNode }

export function Welcome({ code }: { code?: string }) {
  const s = useStore(), { tr } = s;
  const { info: i, again } = useLink(code);
  const [sent, setSent] = useState(() => lastSent(code));
  const [answered, setAnswered] = useState<null | 'yes' | 'no'>(null);
  const [adding, setAdding] = useState(false);
  const [alsoMe, setAlsoMe] = useState(false);
  const [moved, setMoved] = useState(!!sent); // the hand goes round once, on the first screen
  const ready = useRef(false);
  if (!s.busy) ready.current = true;
  const m = activeMembership(s.db, s.session);
  const mine = m ? controlledAthletes(s.db, m.accountId) : [];
  const org = i && i !== 'error' ? i : null, name = org ? tr(org.name, org.nameAr) : '';
  const linkIsOpen = org?.kind === 'group' && org.state === 'open';
  const open = (a?: Athlete, page = '/') => { if (a && a.id !== s.session?.activeAthleteId) s.setActiveAthlete(a.id, page); else go(page); };
  const sentTo = (x: Sent | null) => { keep(x); setSent(x); setMoved(true); };
  useEffect(() => { if (s.session) { keep(null); setSent(null); } }, [s.session]);

  const view = ((): View => {
    if (!ready.current || i === undefined) return { at: 'opening', turn: 0, h: '', p: tr('Opening the invitation…', 'بنفتح الدعوة…') };
    const back = <button className="btn" onClick={() => go('/')}>{s.session ? tr('Go to home', 'الرئيسية') : tr('Sign in', 'الدخول')}</button>;
    if (i === 'error') return { at: 'error', turn: 0, h: tr('No connection', 'مفيش اتصال'), p: tr('We could not open the invitation. Check your connection and try again.', 'مقدرناش نفتح الدعوة. راجع النت وجرب تاني.'), body: <button className="btn pri" onClick={again}>{tr('Try again', 'جرب تاني')}</button> };
    if (!i) return { at: 'closed', turn: 0, h: tr('This link is not right', 'اللينك ده مش مظبوط'), p: tr('Ask the person who sent it to share it again.', 'اطلب من اللي بعته يشاركه تاني.'), body: back };

    const standing = mine.map((a) => ({ a, is: standingOf(s.db, a, i) })), is = (x: Standing) => standing.some((y) => y.is === x);
    if (i.kind === 'group' && m && !adding && standing.some((x) => x.is)) return status(i, standing);
    if (i.kind !== 'group' && (answered === 'yes' || (i.state === 'used' && is('member')))) return accepted(i, standing);
    if (answered === 'no') return { at: 'declined', turn: 0, h: tr('You said no', 'إنت رفضت الدعوة'), p: tr('Nothing was shared.', 'مفيش حاجة اتشاركت.'), body: back };
    if (i.state !== 'open') return { at: 'closed', turn: 0, h: i.state === 'used' ? tr('Already answered', 'الدعوة دي اترد عليها') : tr('This link has ended', 'اللينك ده انتهى'),
      p: i.state === 'used' ? tr('This private invitation works once.', 'الدعوة الخاصة بتشتغل مرة واحدة.') : tr(`Ask ${name} for a new one.`, `اطلب لينك جديد من ${name}.`), body: back };

    // The office and the lab team look at the page their people open.
    const look = i.kind === 'group' && !alsoMe && runsOrg(s.db, s.session, i.workspaceId);
    if (look) return { ...first(i, name, tr), at: 'look', body: <NumberForm i={i} look onSent={() => undefined} /> };
    if (!s.session && !s.confirmed) return sent
      ? { at: 'code', turn: 90, small: true, h: tr('Check your WhatsApp', 'بص على الواتساب'), body: <CodeForm sent={sent} onAgain={(at) => sentTo({ ...sent, at })} onChange={() => sentTo(null)} org={name} /> }
      : { ...first(i, name, tr), body: <NumberForm i={i} onSent={(phone) => sentTo({ code: code!, phone, at: Date.now() })} /> };
    if (i.kind !== 'group' && !i.yours) return { at: 'other', turn: 0, h: tr('This invitation is for another number', 'الدعوة دي لرقم تاني'),
      p: tr(`It was made for the number ending in ${i.ends}. Sign in with that number to answer it.`, `الدعوة معمولة للرقم اللي آخره ${i.ends}. ادخل بالرقم ده علشان ترد عليها.`), body: <>{back}<button className="btn ghost" onClick={() => s.signOut()}>{tr('Sign out', 'خروج')}</button></> };
    if (i.forAthlete) return { at: 'inbox', turn: 180, h: first(i, name, tr).h, body: <button className="btn pri" onClick={() => go('/inbox')}>{tr('Answer it in your inbox', 'رد عليها من الوارد')}</button> };
    if (i.kind === 'staff') return { at: 'staff', turn: 180, small: true, h: s.session ? tr('Your work here', 'شغلك هنا') : tr('What is your name?', 'اسمك إيه؟'), body: <StaffForm i={i} code={code!} name={name} onAnswer={setAnswered} /> };
    const done = (yes: boolean) => { setAdding(false); if (i.kind === 'person') setAnswered(yes ? 'yes' : 'no'); window.scrollTo(0, 0); };
    const can = standing.filter((x) => x.is !== 'member' && x.is !== 'waiting').map((x) => x.a);
    return { at: 'who', turn: 180, small: true, h: i.clinic ? tr('Who is this for?', 'ده لمين؟') : tr('Who is joining?', 'مين اللي هينضم؟'),
      body: <Who key={can.length} i={i} code={code!} can={can} name={name} onDone={done} onBack={adding ? () => setAdding(false) : undefined} /> };
  })();

  /** People who asked with the organisation's link: what it answered for each. */
  function status(i: LinkInfo, all: { a: Athlete; is?: Standing }[]): View {
    const some = all.filter((x) => x.is), waits = some.filter((x) => x.is === 'waiting');
    if (!waits.length) return some.some((x) => x.is === 'member') ? accepted(i, all)
      : { at: 'declined', turn: 180, h: tr('They did not say yes', 'ماوافقوش على الاسم'),
        p: tr(`Please speak to ${name}. The passport stays yours.`, `من فضلك كلم ${name}. الجواز بيفضل بتاعك.`), body: <><People all={some} /><button className="btn pri" onClick={() => open(some[0]?.a)}>{tr('Open my passport', 'افتح جوازي')}</button><button className="btn ghost" onClick={() => setAdding(true)}>{tr('Ask again', 'اطلب تاني')}</button></> };
    const one = waits.length === 1 ? aName(waits[0].a, s.lang) : '';
    return { at: 'waiting', turn: 270, wait: true, h: s.lang === 'ar' ? <>فاضل <em>ربع لفة</em></> : <>One quarter turn <em>to go</em></>,
      p: one ? tr(`${name} has ${one}’s name. The circle closes when they say yes, and we tell you.`, `اسم ${one} وصل لـ ${name}. الدايرة هتكمل أول ما يوافقوا، وهنبلغك.`) : tr(`${name} has the names. The circle closes when they say yes, and we tell you.`, `الأسامي وصلت لـ ${name}. الدايرة هتكمل أول ما يوافقوا، وهنبلغك.`),
      body: <><Refresh />
        <People all={some} onBack={(a) => { const j = s.db.joinRequests.find((x) => x.athleteId === a.id && x.workspaceId === i.workspaceId && x.status === 'pending'); if (j) void s.withdrawJoin(j.id); }} />
        <button className="btn pri" onClick={() => open(waits[0].a)}>{waits.length > 1 ? tr('Open the passports', 'افتح الجوازات') : tr('Open the passport', 'افتح الجواز')}</button>
        {linkIsOpen && <button className="btn ghost" onClick={() => setAdding(true)}>{tr('Add another person', 'ضيف حد تاني')}</button>}
        {s.mode === 'demo' && <div className="wel-demo"><span>{tr('Preview only', 'للتجربة بس')}</span><button className="btn sm" onClick={() => s.previewYes(s.db.joinRequests.filter((j) => j.workspaceId === i.workspaceId && j.status === 'pending' && waits.some((w) => w.a.id === j.athleteId)).map((j) => j.id))} data-preview-yes>{tr(`Let ${name} say yes`, `خلي ${name} توافق`)}</button></div>}</> };
  }
  function accepted(i: LinkInfo, all: { a: Athlete; is?: Standing }[]): View {
    const some = all.filter((x) => x.is === 'member'), one = some.length === 1 ? aName(some[0].a, s.lang) : '';
    if (i.kind === 'staff') return { at: 'accepted', turn: 360, h: s.lang === 'ar' ? <>الدايرة كملت. <em>أهلاً بيك</em></> : <>Full circle. <em>Welcome</em></>, p: `${tr(...ROLE_LABEL[i.role!])} · ${name}`, body: <button className="btn pri" onClick={() => go('/')}>{tr('Start', 'ابدأ')}</button> };
    if (i.clinic) return { at: 'accepted', turn: 360, h: tr('Done', 'تمام'), p: tr(`${i.from} can now open a treatment file. You can end this under Who has access.`, `${i.from} يقدر دلوقتي يفتح ملف علاج. وتقدر تنهي ده من صفحة مين يشوف.`), body: <><button className="btn pri" onClick={() => go('/')}>{tr('Open the passport', 'افتح الجواز')}</button><button className="btn ghost" onClick={() => go('/access')}>{tr('Who has access', 'مين يشوف')}</button></> };
    return { at: 'accepted', turn: 360, h: s.lang === 'ar' ? <>الدايرة كملت. <em>نوّرت</em></> : <>Full circle. <em>You’re in</em></>,
      p: one ? tr(`${one} is on the list of ${name}.`, `${one} دلوقتي في قائمة ${name}.`) : tr(`You are on the list of ${name}.`, `إنتو دلوقتي في قائمة ${name}.`),
      body: <><People all={some} /><button className="btn pri" onClick={() => open(some[0]?.a, '/book')}>{tr('Book the first test', 'احجز أول قياس')}</button><button className="btn" onClick={() => open(some[0]?.a)}>{tr('Open the passport', 'افتح الجواز')}</button>{linkIsOpen && <button className="btn ghost" onClick={() => setAdding(true)}>{tr('Add another person', 'ضيف حد تاني')}</button>}</> };
  }

  const e = enamel(org?.brand?.colour), wide = useWide(), long = typeof view.h !== 'string' && name.length > 24;
  return (
    <div className="wel" style={{ '--glow': org ? e.glow : 'transparent' } as CSSProperties} data-stage={view.at}>
      <header className="wel-top"><Logo h={20} ar={s.lang === 'ar'} /><button className="wel-lang" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}>{s.lang === 'en' ? 'العربية' : 'English'}</button></header>
      {view.at === 'look' && <div className="wel-look"><span>{tr('This is what your people see.', 'ده اللي ناسك بيشوفوه.')}</span><button className="btn sm" onClick={() => history.back()}>{tr('Back', 'رجوع')}</button><button className="btn sm ghost" onClick={() => setAlsoMe(true)}>{tr('I am joining too', 'أنا كمان هنضم')}</button></div>}
      <main className={`wel-in ${view.small ? 'form' : ''}`}>
        <Dial name={org?.name ?? ''} brand={org?.brand} turn={view.turn} step={view.at} small={view.small && !wide} wait={view.wait} wake={!moved && (view.at === 'number' || view.at === 'look')} label={org ? tr(`${name} and Athlete 360°`, `${name} مع Athlete 360°`) : 'Athlete 360°'} />
        <div className="wel-head" key={`h-${view.at}`}>{view.small && name && <div className="wel-org">{name}</div>}{view.h && <h1 className={long ? 'long' : ''}>{view.h}</h1>}{view.p && <p className="mu">{view.p}</p>}</div>
        {view.body && <div className="wel-body" key={view.at}>{view.body}</div>}
      </main>
      {(view.at === 'number' || view.at === 'look') && <About clinic={org?.clinic} />}
      <footer className="wel-foot">{s.mode === 'demo' && <OtherSides onAgain={() => { s.reset(); sentTo(null); setMoved(false); setAnswered(null); setAdding(false); setAlsoMe(false); go('/join/squashacademy'); window.scrollTo(0, 0); }} />}<div><SiteLinks /></div></footer>
    </div>
  );
}

/** The sample version only: the same invitation from the office that sends it, and from the lab team that adds organisations. */
function OtherSides({ onAgain }: { onAgain(): void }) {
  const s = useStore(), { tr } = s;
  const as = (accountId: string, page: string) => { s.signIn(accountId); go(page); window.scrollTo(0, 0); };
  return <>
    <p>{tr('Preview with made-up people, saved in this browser only. Look at the other sides too:', 'نسخة تجريبية بناس من خيالنا، محفوظة في المتصفح ده بس. شوف كمان النواحي التانية:')}</p>
    <div data-sides><button className="wel-link" onClick={() => as('acc_hany', '/invites')}>{tr('The academy’s office', 'إدارة الأكاديمية')}</button>
      <button className="wel-link" onClick={() => as('acc_nadia', '/people/organisations')}>{tr('Our lab team', 'فريق المعمل بتاعنا')}</button>
      <button className="wel-link" onClick={onAgain}>{tr('Start again', 'ابدأ من الأول')}</button></div>
  </>;
}

/** A computer has room for the whole dial at every step. */
function useWide() {
  const q = '(min-width:900px)', [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return wide;
}

/** The first thing they read. */
function first(i: LinkInfo, name: string, tr: Tr): View {
  const ar = tr('en', 'ar') === 'ar', her = !he(i);
  const you = ar ? <em>{her ? 'مستنياك' : 'مستنيك'}</em> : <em>you</em>;
  if (i.kind === 'staff') return { at: 'number', turn: 0,
    h: i.role === 'admin' || i.role === 'coordinator' ? (ar ? <>{name} {her ? 'جاهزة' : 'جاهز'} <em>ليك</em></> : <>{name} is ready for <em>you</em></>) : ar ? <>{name} {her ? 'عايزاك' : 'عايزك'} في <em>الفريق</em></> : <>{name} wants you on the <em>team</em></>,
    p: `${tr(...ROLE_LABEL[i.role!])} · ${A360}` };
  if (i.clinic) return { at: 'number', turn: 0, h: ar ? <>{i.from} <em>بيدعوك</em></> : <>{i.from} invites <em>you</em></>, p: tr(`${name}. Open your treatment file on ${A360}.`, `${name}. افتح ملف علاجك على ${A360}.`) };
  return { at: 'number', turn: 0, h: ar ? <>{name} {you}</> : <>{name} is expecting {you}</>,
    p: <>{i.team && <span className="wel-team">{i.team}</span>}{tr(`Their players have an ${A360} passport. Open yours, or your child’s.`, `لاعيبتهم عندهم جواز رياضي على ${A360}. افتح جوازك، أو جواز ابنك أو بنتك.`)}</> };
}

type Standing = 'waiting' | 'member' | 'declined' | undefined;
function standingOf(db: ReturnType<typeof useStore>['db'], a: Athlete, i: LinkInfo): Standing {
  if (i.clinic || i.kind === 'staff') return undefined;
  if (db.affiliations.some((x) => x.athleteId === a.id && x.workspaceId === i.workspaceId && x.status === 'accepted')) return 'member';
  const last = db.joinRequests.filter((x) => x.athleteId === a.id && x.workspaceId === i.workspaceId).sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))[0];
  return last?.status === 'pending' ? 'waiting' : last?.status === 'declined' ? 'declined' : undefined;
}

function People({ all, onBack }: { all: { a: Athlete; is?: Standing }[]; onBack?(a: Athlete): void }) {
  const s = useStore();
  return <div className="wel-people">{all.map(({ a, is }) => (
    <div key={a.id}><div className="grow"><b>{aName(a, s.lang)}</b><span className="num">{a.code}</span></div>
      {is === 'waiting' ? <Pill k="warn" dot>{s.tr('Waiting', 'مستني')}</Pill> : is === 'member' ? <Pill k="ok" dot>{s.tr('Member', 'عضو')}</Pill> : <Pill>{s.tr('Not approved', 'ماتوافقش')}</Pill>}
      {is === 'waiting' && onBack && <button className="wel-link" onClick={() => onBack(a)}>{s.tr('Take back', 'اسحب الطلب')}</button>}</div>))}</div>;
}

/** While somebody waits with the page open: every 20 seconds at first, then once a minute. */
function Refresh() {
  const s = useStore(), now = useRef(s.refresh);
  now.current = s.refresh;
  useEffect(() => {
    if (s.mode !== 'live') return;
    let n = 0, t = 0;
    const next = () => { t = window.setTimeout(() => { if (document.visibilityState === 'visible') now.current(); n++; next(); }, n < 15 ? 2e4 : 6e4); };
    next();
    return () => clearTimeout(t);
  }, [s.mode]);
  return null;
}

function NumberForm({ i, onSent, look }: { i: LinkInfo; onSent(phone: string): void; look?: boolean }) {
  const s = useStore(), { tr } = s;
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const n = normalisePhone(phone);
    if (look) return s.say(tr('Your people get their code here.', 'ناسك بيوصلهم الكود هنا.'));
    if (!canMessage(n)) return setErr(tr('Write the whole mobile number, such as 010 1234 5678.', 'اكتب رقم الموبايل كامل، زي 010 1234 5678.'));
    if (i.ends && !n.endsWith(i.ends)) return setErr(tr(`This invitation is for the number ending in ${i.ends}.`, `الدعوة دي للرقم اللي آخره ${i.ends}.`));
    setBusy(true);
    const ok = await s.sendCode(n);
    setBusy(false);
    if (ok) onSent(n);
  };
  const name = tr(i.name, i.nameAr);
  return <>
    <form className="wel-form" onSubmit={(x) => { x.preventDefault(); void send(); }} noValidate>
      <label className="wel-f"><span>{i.ends ? tr(`Your mobile number, ending in ${i.ends}`, `رقم موبايلك اللي آخره ${i.ends}`) : tr('Your mobile number', 'رقم موبايلك')}</span>
        <input className="in" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" name="tel" placeholder="010 1234 5678" aria-invalid={!!err} value={phone} onChange={(x) => { setPhone(x.target.value); setErr(''); }} /></label>
      {err && <div className="banner ac" role="alert">{err}</div>}
      <button className="btn pri" disabled={busy}><Icon n="phone" s={18} />{busy ? tr('Sending…', 'بنبعت…') : tr('Send my code on WhatsApp', 'ابعتلي الكود على واتساب')}</button>
    </form>
    <p className="wel-trust">{i.kind === 'staff' ? tr('The invitation works with this number only.', 'الدعوة بتشتغل بالرقم ده بس.')
      : i.clinic ? tr(`${i.from} sees nothing until you accept.`, `${i.from} مش بيشوف حاجة لحد ما تقبل.`)
        : tr(`${name} will see the name, age and sport. Results only if you agree, and never your number.`, `${name} هتشوف الاسم والسن والرياضة بس. والنتايج لو وافقت، ورقمك عمرهم ما هيشوفوه.`)}</p>
  </>;
}

function CodeForm({ sent, onAgain, onChange, org }: { sent: Sent; onAgain(at: number): void; onChange(): void; org: string }) {
  const s = useStore(), { tr } = s;
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const box = useRef<HTMLInputElement>(null);
  const wait = Math.max(0, Math.ceil((sent.at + 3e4 - now) / 1e3));
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setNow(Date.now()), 1e3); return () => clearTimeout(t); }, [wait, now]);
  const type = async (x: string) => {
    const all = plainDigits(x).replace(/\D/g, ''), six = all.slice(0, 6);
    setCode(six); setErr('');
    if (six.length < 6 || busy) return;
    setBusy(true);
    const r = await s.verifyCode(sent.phone, six);
    setBusy(false);
    if (r === 'wrong_code') { setCode(''); setErr(tr('That code did not work. Check it, or ask for a new one.', 'الكود ده مانفعش. راجعه أو اطلب كود جديد.')); box.current?.focus(); }
  };
  const paste = async () => { try { await type(await navigator.clipboard.readText()); } catch { box.current?.focus(); } };
  return <form className="wel-form" onSubmit={(x) => x.preventDefault()}>
    <p className="wel-say">{tr('We sent six digits to', 'بعتنا ست أرقام على')} <b dir="ltr">{local(sent.phone)}</b>. <button type="button" className="wel-link" onClick={onChange}>{tr('Change', 'غيّره')}</button></p>
    <label className="wel-f"><span>{tr('The code', 'الكود')}</span>
      <input ref={box} className="in wel-code num" autoFocus inputMode="numeric" dir="ltr" autoComplete="one-time-code" name="code" aria-invalid={!!err} aria-busy={busy} value={code} onChange={(x) => void type(x.target.value)} /></label>
    {err && <div className="banner ac" role="alert">{err}</div>}
    <div className="wel-row">
      {'clipboard' in navigator && 'readText' in navigator.clipboard && <button type="button" className="btn" onClick={() => void paste()}>{tr('Paste the code', 'الصق الكود')}</button>}
      <button type="button" className="btn ghost" disabled={wait > 0} onClick={async () => { setNow(Date.now()); if (await s.sendCode(sent.phone)) { onAgain(Date.now()); s.say(tr('Sent again.', 'اتبعت تاني.')); } }}>{wait ? tr(`Send again in ${wait}`, `ابعته تاني بعد ${wait}`) : tr('Send it again', 'ابعته تاني')}</button>
    </div>
    <p className="wel-trust">{tr(`The code comes from ${A360}. Never give it to anyone, not even ${org}.`, `الكود بييجي من ${A360}. ماتديهوش لأي حد، ولا حتى ${org}.`)}</p>
    {s.mode === 'demo' && <p className="wel-demo">{tr('Preview: no message is sent. Any six digits work.', 'تجربة: مفيش رسالة بتتبعت. أي ست أرقام تنفع.')}</p>}
  </form>;
}

/** Their passports, if they have any, or the form for the first one. */
function Who({ i, code, can, name, onDone, onBack }: { i: LinkInfo; code: string; can: Athlete[]; name: string; onDone(yes: boolean): void; onBack?(): void }) {
  const s = useStore(), { tr } = s;
  const [on, setOn] = useState<string[]>(can.length === 1 ? [can[0].id] : []);
  const [form, setForm] = useState(!can.length);
  const [busy, setBusy] = useState(false);
  const act = async (yes: boolean) => {
    setBusy(true);
    const ok = i.kind === 'group' ? await s.requestJoin(code, on) : await s.respondLink(code, yes ? on : [], yes);
    setBusy(false);
    if (ok) onDone(yes);
  };
  const no = i.kind === 'person' && <button className="btn ghost" disabled={busy} onClick={() => void act(false)}>{tr('Decline', 'رفض')}</button>;
  const note = i.note && <p className="wel-note"><bdi>“{i.note}”</bdi></p>;
  if (form) return <>{note}<PersonForm i={i} code={code} name={name} onDone={() => onDone(true)} />{can.length ? <button className="btn ghost" onClick={() => setForm(false)}>{tr('Back', 'رجوع')}</button> : onBack && <button className="btn ghost" onClick={onBack}>{tr('Back', 'رجوع')}</button>}{no}</>;
  return <>{note}
    <div className="wel-pick">{can.map((a) => <label key={a.id} className={`chk ${on.includes(a.id) ? 'on' : ''}`}><input type="checkbox" checked={on.includes(a.id)} onChange={() => setOn(i.clinic ? [a.id] : on.includes(a.id) ? on.filter((x) => x !== a.id) : [...on, a.id])} /><div><b>{aName(a, s.lang)}</b><span className="num">{a.code} · {tr(`${age(a.dob)} years`, `${age(a.dob)} سنة`)}</span></div></label>)}
      <button className="wel-add" onClick={() => setForm(true)}><Icon n="plus" s={16} />{tr('Somebody else', 'حد تاني')}</button></div>
    <button className="btn pri" disabled={!on.length || busy} onClick={() => void act(true)}>{i.kind === 'group' ? tr('Ask to join', 'اطلب الانضمام') : tr('Accept', 'قبول')}{on.length > 1 ? ` (${on.length})` : ''}</button>
    {no}{onBack && <button className="btn ghost" onClick={onBack}>{tr('Back', 'رجوع')}</button>}
    <Sees i={i} name={name} />
  </>;
}
function Sees({ i, name }: { i: LinkInfo; name: string }) {
  const { tr } = useStore();
  return <p className="wel-trust">{i.clinic
    ? tr(`If you accept, ${i.from} can open a treatment file and write in it for 12 weeks. Earlier results stay closed until you share them, and you can end this at any time.`, `لو قبلت، ${i.from} يقدر يفتح ملف علاج ويكتب فيه لمدة 12 أسبوع. النتايج القديمة بتفضل مقفولة لحد ما تشاركها، وتقدر تنهي ده في أي وقت.`)
    : tr(`${name} will see the name, age, sport and Athlete ID. Results only if you agree to that separately. You can leave at any time.`, `${name} هتشوف الاسم والسن والرياضة ورقم الرياضي. والنتايج بس لو وافقت على ده لوحده. وتقدر تخرج في أي وقت.`)}</p>;
}

const pad = (x: string) => x.padStart(2, '0');
/** Three short boxes: on a phone a calendar is a long way from the year of birth. */
function Birth({ onChange, bad }: { onChange(iso: string): void; bad: boolean }) {
  const { tr } = useStore();
  const [v, setV] = useState(['', '', '']);
  const box = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const set = (n: number, x: string) => {
    const t = plainDigits(x).replace(/\D/g, '').slice(0, n === 2 ? 4 : 2), w = v.map((y, k) => (k === n ? t : y));
    setV(w);
    if (n < 2 && (t.length === 2 || (t.length === 1 && +t > (n ? 1 : 3))) && t.length > v[n].length) box[n + 1].current?.focus();
    const iso = `${w[2]}-${pad(w[1])}-${pad(w[0])}`, at = new Date(`${iso}T12:00:00Z`);
    onChange(/^(19|20)\d\d-\d\d-\d\d$/.test(iso) && !isNaN(+at) && at.toISOString().slice(0, 10) === iso && at < new Date() ? iso : '');
  };
  const part = [tr('Day', 'اليوم'), tr('Month', 'الشهر'), tr('Year', 'السنة')];
  return <div className="wel-birth">{part.map((l, n) => <input key={n} ref={box[n]} className="in" inputMode="numeric" autoComplete={['bday-day', 'bday-month', 'bday-year'][n]} placeholder={l} aria-label={l} aria-invalid={bad} value={v[n]} onChange={(x) => set(n, x.target.value)} />)}</div>;
}
function Choice<T extends string>({ of, value, onChange, label, bad }: { of: [T, string][]; value: T | ''; onChange(x: T): void; label: string; bad?: boolean }) {
  return <div className="wel-choice" role="radiogroup" aria-label={label} aria-invalid={bad}>{of.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

/** Somebody new: the account, the passport and the request, in one page and one tap. */
function PersonForm({ i, code, name, onDone }: { i: LinkInfo; code: string; name: string; onDone(): void }) {
  const s = useStore(), { tr } = s;
  const me = s.db.accounts.find((a) => a.id === s.session?.accountId);
  const hasSelf = s.db.authorities.some((x) => x.controllerAccountId === me?.id && x.relationship === 'self' && !x.revokedAt);
  const only = i.sports?.length === 1 ? i.sports[0] : '';
  const [who, setWho] = useState<'self' | 'guardian'>(hasSelf || i.orgKind === 'academy' || i.orgKind === 'school' ? 'guardian' : 'self');
  const [mine, setMine] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<'F' | 'M' | ''>('');
  const [sp, setSp] = useState(only || (i.sports?.[0] ?? 'squash'));
  const [agree, setAgree] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const child = who === 'guardian', years = dob ? age(dob) : -1;
  const bad = {
    mine: !me && child && !nameOk(mine, 2), first: !nameOk(first, 1, 40), last: !nameOk(last, 1, 40),
    dob: child ? years < 4 || years > 17 : years < 18, sex: !sex, agree: !agree,
  };
  const why: [boolean, string][] = [
    [bad.mine, tr('Write your own name, in Arabic or English letters.', 'اكتب اسمك إنت، بحروف عربية أو إنجليزية.')],
    [bad.first || bad.last, child ? tr('Write the child’s first and family name, in Arabic or English letters.', 'اكتب الاسم الأول واسم العائلة للطفل، بحروف عربية أو إنجليزية.') : tr('Write your first and family name, in Arabic or English letters.', 'اكتب اسمك الأول واسم العائلة، بحروف عربية أو إنجليزية.')],
    [!dob, tr('Write the date of birth: day, month and year.', 'اكتب تاريخ الميلاد: يوم وشهر وسنة.')],
    [bad.dob, child ? tr('A parent adds children of 4 to 17. Adults open their own.', 'ولي الأمر بيضيف الأطفال من 4 لـ 17 سنة. والكبار بيفتحوا لنفسهم.') : tr('Under 18, a parent or guardian fills this in.', 'لو أقل من 18 سنة، ولي الأمر هو اللي بيملا ده.')],
    [bad.sex, child ? tr('Choose girl or boy.', 'اختار بنت أو ولد.') : tr('Choose female or male.', 'اختار أنثى أو ذكر.')],
    [bad.agree, tr('Tick the box to agree.', 'علّم على الموافقة.')],
  ];
  const wrong = tried ? why.find(([no]) => no)?.[1] : undefined;
  const submit = async () => {
    setTried(true);
    if (why.some(([no]) => no) || !sex) return;
    setBusy(true);
    const ok = await s.joinNew(code, { name: child ? mine.trim() : `${first.trim()} ${last.trim()}`, firstName: first, lastName: last, dob, sex, sport: sp, relationship: who });
    setBusy(false);
    if (ok) onDone();
  };
  const say = first.trim() || tr('the child', 'الطفل');
  return (
    <form className="wel-form" onSubmit={(x) => { x.preventDefault(); void submit(); }} noValidate>
      {!hasSelf && <Choice label={tr('Who is joining?', 'مين اللي هينضم؟')} value={who} onChange={(x) => setWho(x)} of={[['guardian', tr('My child', 'ابني أو بنتي')], ['self', tr('Me', 'أنا')]] as ['guardian' | 'self', string][]} />}
      {!me && child && <label className="wel-f"><span>{tr('Your name', 'اسمك إنت')}</span><input className="in" autoComplete="name" maxLength={80} aria-invalid={tried && bad.mine} value={mine} onChange={(x) => setMine(x.target.value)} /></label>}
      <div className="wel-two">
        <label className="wel-f"><span>{child ? tr('Child’s first name', 'اسم الطفل الأول') : tr('First name', 'الاسم الأول')}</span><input className="in" autoComplete={child ? 'off' : 'given-name'} maxLength={40} aria-invalid={tried && bad.first} value={first} onChange={(x) => setFirst(x.target.value)} /></label>
        <label className="wel-f"><span>{tr('Family name', 'اسم العائلة')}</span><input className="in" autoComplete="family-name" maxLength={40} aria-invalid={tried && bad.last} value={last} onChange={(x) => setLast(x.target.value)} /></label>
      </div>
      <div className="wel-f"><span>{tr('Date of birth', 'تاريخ الميلاد')}</span><Birth onChange={setDob} bad={tried && bad.dob} /></div>
      <Choice label={tr('Sex', 'النوع')} bad={tried && bad.sex} value={sex} onChange={(x) => setSex(x)} of={[['F', child ? tr('Girl', 'بنت') : tr('Female', 'أنثى')], ['M', child ? tr('Boy', 'ولد') : tr('Male', 'ذكر')]] as ['F' | 'M', string][]} />
      {!only && <label className="wel-f"><span>{tr('Sport', 'الرياضة')}</span><select className="in" value={sp} onChange={(x) => setSp(x.target.value)}>{Object.entries(SPORTS).sort(([a], [b]) => +!i.sports?.includes(a) - +!i.sports?.includes(b)).map(([k, v]) => <option key={k} value={k}>{tr(v.en, v.ar)}</option>)}</select></label>}
      <label className={`wel-agree ${tried && bad.agree ? 'bad' : ''}`}><input type="checkbox" checked={agree} onChange={() => setAgree(!agree)} /><span>{child
        ? tr(`I agree that Athlete 360° keeps and uses ${say}’s health and performance data for this passport: lab results, height and growth, and notes from the people who have access.`, `موافق إن Athlete 360° يحفظ ويستخدم بيانات صحة وأداء ${say} للجواز ده: نتايج المعمل، والطول والنمو، وملاحظات الناس اللي عندهم صلاحية.`)
        : tr('I agree that Athlete 360° keeps and uses my health and performance data for this passport: lab results, height, and notes from the people who have access.', 'موافق إن Athlete 360° يحفظ ويستخدم بيانات صحتي وأدائي للجواز ده: نتايج المعمل، والطول، وملاحظات الناس اللي عندهم صلاحية.')} <a href={siteLink('privacy', s.lang)} target="_blank" rel="noopener">{tr('Privacy', 'الخصوصية')}</a></span></label>
      {wrong && <div className="banner ac" role="alert">{wrong}</div>}
      <button className="btn pri" disabled={busy}>{busy ? tr('One moment…', 'لحظة…') : i.kind === 'group' ? tr('Ask to join', 'اطلب الانضمام') : tr('Accept the invitation', 'اقبل الدعوة')}</button>
      <Sees i={i} name={name} />
    </form>
  );
}

/** Work in an organisation: its administrator, its office, a coach. The number was confirmed, the role was chosen by whoever invited. */
function StaffForm({ i, code, name, onAnswer }: { i: LinkInfo; code: string; name: string; onAnswer(x: 'yes' | 'no'): void }) {
  const s = useStore(), { tr } = s;
  const [mine, setMine] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const answer = async (yes: boolean) => {
    if (yes && !s.session && !nameOk(mine, 2)) return setErr(tr('Write your name, in Arabic or English letters.', 'اكتب اسمك، بحروف عربية أو إنجليزية.'));
    setBusy(true);
    const ok = await s.answerStaffLink(code, yes, mine.trim());
    setBusy(false);
    if (ok) onAnswer(yes ? 'yes' : 'no');
  };
  const does = i.role === 'admin' || i.role === 'staff' ? tr('You invite players, approve the names of those who ask to join, and plan testing days.', 'هتدعو اللاعيبة، وتوافق على أسامي اللي بيطلبوا ينضموا، وترتب أيام القياس.')
    : i.role === 'coach' ? tr('You see your squads, and ask families for the results you need.', 'هتشوف فرقك، وتطلب من الأهالي النتايج اللي محتاجها.') : '';
  return <form className="wel-form" onSubmit={(x) => { x.preventDefault(); void answer(true); }} noValidate>
    <p className="wel-say">{tr(...ROLE_LABEL[i.role!])} · {name}. {does}</p>
    {!s.session && <label className="wel-f"><span>{tr('Your name', 'اسمك')}</span><input className="in" autoComplete="name" autoFocus maxLength={80} aria-invalid={!!err} value={mine} onChange={(x) => { setMine(x.target.value); setErr(''); }} /></label>}
    {err && <div className="banner ac" role="alert">{err}</div>}
    <button className="btn pri" disabled={busy}>{tr('Accept and start', 'اقبل وابدأ')}</button>
    <button type="button" className="btn ghost" disabled={busy} onClick={() => void answer(false)}>{tr('Decline', 'رفض')}</button>
  </form>;
}

/** Under the first screen, for somebody who has never heard of us. */
function About({ clinic }: { clinic?: boolean }) {
  const { tr } = useStore();
  const all: [string, string][] = [
    [tr('Measured in a lab', 'قياس في معمل'), tr('Speed, power, balance and strength, tested again each season.', 'السرعة والقدرة والتوازن والقوة، وبنقيسهم تاني كل موسم.')],
    [tr('One passport', 'جواز واحد'), tr('The results stay with the athlete when the team, the coach or the club changes.', 'النتايج بتفضل مع الرياضي لو الفريق أو المدرب أو النادي اتغير.')],
    [tr('You see who sees', 'بتشوف مين بيشوف'), clinic ? tr('The clinic sees only what you share, and you can end it at any time.', 'العيادة بتشوف بس اللي تشاركه، وتقدر تنهي ده في أي وقت.') : tr('Coaches see results only when you or our lab team lets them. You can end it at any time.', 'المدربين بيشوفوا النتايج بس لما إنت أو فريق المعمل يسمح. وتقدر تنهي ده في أي وقت.')],
  ];
  return <section className="wel-about">{all.map(([h, p]) => <div key={h}><h3>{h}</h3><p className="mu">{p}</p></div>)}</section>;
}
