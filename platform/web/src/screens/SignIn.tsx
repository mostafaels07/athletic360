import { useState } from 'react';
import { useStore } from '../data/store';
import { ROLE_LABEL } from '../data/access';
import { joinCode, siteLink } from '../data/links';
import { nameOk, normalisePhone, plainDigits, samePhone } from '../data/text';
import { Av, Icon, Logo, NameHint, Steps, age, go, aName } from '../ui/ui';
import { SPORTS } from '../data/metrics';
import { SiteLinks } from './Common';
import { JoinIntro } from './Join';

const PERSONAS: { id: string; en: string; ar: string }[] = [
  { id: 'acc_salma', en: 'Adult athlete, squash. Physio-to-coach handoff (A360-0125).', ar: 'رياضية بالغة، إسكواش. انتقال من العلاج الطبيعي للمدرب (A360-0125).' },
  { id: 'acc_mona', en: 'Parent of two: Youssef (academy) and Laila (school invitation).', ar: 'ولية أمر لطفلين: يوسف (أكاديمية) وليلى (دعوة من المدرسة).' },
  { id: 'acc_omar', en: 'Adult sprinter at a club, in rehab for a hamstring strain.', ar: 'عداء بالغ في نادي، في تأهيل لإصابة في العضلة الخلفية.' },
  { id: 'acc_maya', en: 'Coach: own coaching plus a club squad (two workspaces).', ar: 'مدربة: تدريب خاص وفريق في نادي (مساحتين عمل).' },
  { id: 'acc_karim', en: 'Club administrator.', ar: 'مسؤول نادي.' },
  { id: 'acc_hany', en: 'Academy director and coach.', ar: 'مدير أكاديمية ومدرب.' },
  { id: 'acc_rania', en: 'School PE lead running a testing day.', ar: 'مسؤولة التربية الرياضية في مدرسة تنظم يوم قياس.' },
  { id: 'acc_tarek', en: 'Physiotherapist.', ar: 'أخصائي علاج طبيعي.' },
  { id: 'acc_dina', en: 'Rehab centre reception (logistics only).', ar: 'استقبال مركز تأهيل (المواعيد فقط).' },
  { id: 'acc_sherif', en: 'Rehab centre clinician.', ar: 'أخصائي في مركز تأهيل.' },
  { id: 'acc_aya', en: 'Researcher (coded study data only).', ar: 'باحثة (بيانات دراسة مُرمزة فقط).' },
  { id: 'acc_hesham', en: 'University and study coordinator.', ar: 'منسق الجامعة والدراسة.' },
  { id: 'acc_nadia', en: 'Head of technology. Decides who runs each location’s schedule.', ar: 'مسؤولة التكنولوجيا. بتحدد مين مسؤول عن مواعيد كل مكان.' },
  { id: 'acc_khaled', en: 'In charge of the New Cairo lab: opens and blocks times.', ar: 'مسؤول معمل القاهرة الجديدة: بيفتح ويقفل المواعيد.' },
  { id: 'acc_ahmed', en: 'Athlete 360° lab tester: imports and publishes results.', ar: 'أخصائي قياس في معمل Athlete 360°: بيستورد وينشر النتايج.' },
];

/** `join`: the code of an invitation link that was opened before signing in. */
export function SignIn({ join }: { join?: string }) {
  const s = useStore();
  const live = s.mode === 'live';
  const [mode, setMode] = useState<'demo' | 'phone' | 'new'>(live || join ? 'phone' : 'demo');
  const [needsAccount, setNeedsAccount] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'self' | 'guardian'>(join ? 'guardian' : 'self');
  const [err, setErr] = useState('');

  const send = async () => {
    setErr('');
    if (live && !(await s.sendCode(phone))) return;
    setSent(true);
  };
  const verify = async () => {
    if (!/^\d{6}$/.test(code)) { setErr(s.tr('Enter the 6-digit code.', 'اكتب الكود المكون من 6 أرقام.')); return; }
    if (live) {
      if (needsAccount || mode === 'new') {
        if (!nameOk(name, 2)) { setErr(s.tr('Enter your full name, in Arabic or English letters.', 'اكتب اسمك بالكامل، بحروف عربية أو إنجليزية.')); return; }
        if (!needsAccount) { const r = await s.verifyCode(phone, code); if (r === 'wrong_code') return; if (r === 'signed_in') return; }
        s.createAccount({ name: name.trim(), phone, kind }); return;
      }
      const r = await s.verifyCode(phone, code);
      if (r === 'needs_account') { setNeedsAccount(true); setErr(s.tr('No account uses this number yet. Add your name to create one.', 'مفيش حساب بالرقم ده لسه. اكتب اسمك علشان نعمله.')); }
      return;
    }
    if (mode === 'new' || needsAccount) { if (!nameOk(name, 2)) { setErr(s.tr('Enter your full name, in Arabic or English letters.', 'اكتب اسمك بالكامل، بحروف عربية أو إنجليزية.')); return; } s.createAccount({ name: name.trim(), phone, kind }); return; }
    const acc = s.db.accounts.find((a) => samePhone(a.phone, phone));
    if (!acc) { setNeedsAccount(true); setErr(s.tr('No account uses this number yet. Add your name to create one.', 'مفيش حساب بالرقم ده لسه. اكتب اسمك علشان نعمله.')); return; }
    s.signIn(acc.id);
  };

  return (
    <div className="auth">
      <div className="auth-box">
        <div className="row sb" style={{ marginBottom: 22 }}>
          <Logo h={22} />
          <button className="btn ghost sm" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}><Icon n="globe" s={14} />{s.lang === 'en' ? 'العربية' : 'English'}</button>
        </div>
        <div className="grid g2 st" style={{ alignItems: 'start', gap: 22 }}>
          <div className="col">
            {join ? <JoinIntro code={join} /> : <><h1>{s.tr('One athlete. One passport.', 'رياضي واحد. جواز واحد.')}</h1>
            <p className="mu" style={{ margin: 0 }}>{s.tr('Sign in with your phone. Your Athlete ID stays the same as you change teams, coaches or finish rehabilitation.', 'ادخل برقم موبايلك. رقم الرياضي بتاعك ثابت مهما غيرت الفريق أو المدرب أو خلصت التأهيل.')}</p></>}
            {!live && <div className="seg" role="tablist">
              <button className={mode === 'demo' ? 'on' : ''} onClick={() => { setMode('demo'); setErr(''); }}>{s.tr('Preview as…', 'جرّب بدور…')}</button>
              <button className={mode === 'phone' ? 'on' : ''} onClick={() => { setMode('phone'); setSent(false); setNeedsAccount(false); setErr(''); }}>{s.tr('Sign in', 'تسجيل الدخول')}</button>
              <button className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setSent(false); setNeedsAccount(false); setErr(''); }}>{s.tr('Create account', 'حساب جديد')}</button>
            </div>}
            {mode !== 'demo' && (
              <div className="card col">
                {((mode === 'new' && !sent) || needsAccount) && (
                  <>
                    <label className="f">{s.tr('Full name', 'الاسم بالكامل')}<input className="in" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
                    <div className="f" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span className="sm mu" style={{ fontWeight: 600 }}>{s.tr('I am signing up', 'أنا بسجل')}</span>
                      <div className="seg">
                        <button className={kind === 'self' ? 'on' : ''} onClick={() => setKind('self')}>{s.tr('For me', 'لنفسي')}</button>
                        <button className={kind === 'guardian' ? 'on' : ''} onClick={() => setKind('guardian')}>{s.tr('For my child', 'لابني أو بنتي')}</button>
                      </div>
                    </div>
                  </>
                )}
                {!sent ? (
                  <>
                    <label className="f">{s.tr('Mobile number', 'رقم الموبايل')}<input className="in" inputMode="tel" dir="ltr" placeholder="+20 1xx xxx xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" /></label>
                    <button className="btn pri" disabled={!normalisePhone(phone)} onClick={send}>{s.tr('Send code by WhatsApp or SMS', 'ابعت الكود على واتساب أو SMS')}</button>
                    {!live && <p className="xs mu" style={{ margin: 0 }}>{s.tr('Preview: no message is sent. Any 6 digits work. Try 100 555 0125.', 'تجربة: مفيش رسالة بتتبعت. أي 6 أرقام تنفع. جرب 100 555 0125.')}</p>}
                  </>
                ) : (
                  <>
                    <p className="sm" style={{ margin: 0 }}>{s.tr('We sent a code to', 'بعتنالك كود على')} <b dir="ltr">{normalisePhone(phone)}</b></p>
                    <label className="f">{s.tr('6-digit code', 'الكود (6 أرقام)')}<input className="in num" style={{ fontSize: 24, letterSpacing: '.3em' }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(plainDigits(e.target.value).replace(/\D/g, ''))} autoComplete="one-time-code" /></label>
                    <button className="btn pri" onClick={verify}>{s.tr('Verify and continue', 'تأكيد ومتابعة')}</button>
                    <button className="btn ghost sm" onClick={() => { setSent(false); setNeedsAccount(false); setErr(''); setCode(''); }}>{s.tr('Change number', 'غيّر الرقم')}</button>
                  </>
                )}
                {err && <div className="banner ac" role="alert">{err}</div>}
                {(mode === 'new' || needsAccount || live) && <p className="xs mu" style={{ margin: 0 }}>{s.tr('Accounts are for adults of 18 and over; a parent or guardian adds a child. By creating an account you accept the Terms of use and the Privacy page below.', 'الحسابات للكبار من 18 سنة، وولي الأمر بيضيف طفله. لما تعمل حساب إنت موافق على شروط الاستخدام وصفحة الخصوصية اللي تحت.')}</p>}
              </div>
            )}
            {!live && <div className="banner sp xs">{s.tr('Front-end preview with fictional sample data, saved only in this browser. The real database and sign-in come in the next step.', 'نسخة تجريبية للواجهة ببيانات وهمية، محفوظة في المتصفح ده بس. قاعدة البيانات وتسجيل الدخول الحقيقيين في الخطوة الجاية.')}</div>}
          </div>
          {!live && mode === 'demo' && (
            <div className="col">
              <h3 className="mu">{s.tr('Choose a person to preview their screens', 'اختار شخص علشان تشوف شاشاته')}</h3>
              <div className="col" style={{ gap: 8 }}>
                {PERSONAS.map((p) => {
                  const acc = s.db.accounts.find((a) => a.id === p.id);
                  const mem = s.db.memberships.filter((m) => m.accountId === p.id && m.status === 'active');
                  if (!acc) return null;
                  return (
                    <button key={p.id} className="persona" onClick={() => s.signIn(p.id)}>
                      <Av name={acc.name} />
                      <div className="grow">
                        <div style={{ fontWeight: 700 }}>{acc.name} <span className="xs mu">· {mem.map((m) => s.tr(...ROLE_LABEL[m.role])).join(', ')}</span></div>
                        <div className="xs mu">{s.tr(p.en, p.ar)}</div>
                      </div>
                      <Icon n="arrow" s={16} />
                    </button>
                  );
                })}
              </div>
              <button className="btn ghost sm" onClick={() => { if (confirmReset()) { s.reset(); s.say(s.tr('Sample data reset.', 'رجعت البيانات التجريبية.')); } else s.say(s.tr('Tap again to reset all sample data.', 'اضغط تاني علشان ترجع كل البيانات التجريبية.')); }}>{s.tr('Reset sample data', 'رجّع البيانات التجريبية')}</button>
            </div>
          )}
        </div>
        <div className="row wrap xs mu" style={{ gap: 16, marginTop: 22 }}><SiteLinks /><a href="#/delete-account">{s.tr('Delete my account', 'امسح حسابي')}</a></div>
      </div>
    </div>
  );
}

// Inline confirmation without a browser dialog: a second tap within 3 s confirms.
let armedAt = 0;
function confirmReset(): boolean {
  const now = Date.now();
  if (now - armedAt < 3000) { armedAt = 0; return true; }
  armedAt = now;
  return false;
}

/** After a new account: follow an invitation, or create a passport. Inside an invitation: only the passport, for `who`, then back. */
export function Onboard({ who, onMade, onCancel }: { who?: 'self' | 'guardian'; onMade?(athleteId: string): void; onCancel?(): void }) {
  const s = useStore();
  const me = s.db.accounts.find((a) => a.id === s.session?.accountId);
  const mem = s.db.memberships.find((m) => m.id === s.session?.membershipId);
  const guardian = who ? who === 'guardian' : mem?.role === 'guardian';
  const [step, setStep] = useState(who ? 1 : 0);
  const [first, setFirst] = useState(guardian ? '' : me?.name.split(' ')[0] ?? '');
  const [last, setLast] = useState(guardian ? me?.name.split(' ').slice(1).join(' ') ?? '' : me?.name.split(' ').slice(1).join(' ') ?? '');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<'F' | 'M'>('F');
  const [sp, setSp] = useState('squash');
  const [invite, setInvite] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);

  const years = dob ? age(dob) : -1;
  const ageOk = guardian ? years >= 4 && years < 18 : years >= 18;

  return (
    <div className="col" style={{ maxWidth: 560 }}>
      <Steps n={3} at={step} />
      {step === 0 && (
        <>
          <h1>{guardian ? s.tr('Find or create your child’s passport', 'دوّر على جواز ابنك أو اعمل واحد') : s.tr('Find my passport', 'دوّر على جوازي')}</h1>
          <p className="mu">{s.tr('If a club, academy, school or clinic sent you a link on WhatsApp, open it, or paste it here. Then your passport is linked to them.', 'لو نادي أو أكاديمية أو مدرسة أو عيادة بعتلك لينك على واتساب، افتحه أو الصقه هنا. كده جوازك بيتربط بيهم.')}</p>
          <label className="f">{s.tr('Invitation link (optional)', 'لينك الدعوة (اختياري)')}<input className="in" dir="ltr" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="…/#/join/…" /></label>
          <div className="row wrap">
            <button className="btn" disabled={!joinCode(invite)} onClick={() => go(`/join/${joinCode(invite)}`)}>{s.tr('Open the invitation', 'افتح الدعوة')}</button>
            <button className="btn pri" onClick={() => setStep(1)}>{s.tr('I have no invitation: create a new passport', 'معنديش دعوة: اعمل جواز جديد')}</button>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h1>{guardian ? s.tr('Your child', 'ابنك أو بنتك') : s.tr('About you', 'عنك')}</h1>
          <div className="grid g2">
            <label className="f">{s.tr('First name', 'الاسم الأول')}<input className="in" maxLength={40} value={first} onChange={(e) => setFirst(e.target.value)} /></label>
            <label className="f">{s.tr('Family name', 'اسم العائلة')}<input className="in" maxLength={40} value={last} onChange={(e) => setLast(e.target.value)} /></label>
            <label className="f">{s.tr('Date of birth', 'تاريخ الميلاد')}<input className="in" type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></label>
            <label className="f">{s.tr('Sex', 'النوع')}<select className="in" value={sex} onChange={(e) => setSex(e.target.value as 'F' | 'M')}><option value="F">{s.tr('Female', 'أنثى')}</option><option value="M">{s.tr('Male', 'ذكر')}</option></select></label>
            <label className="f" style={{ gridColumn: '1/-1' }}>{s.tr('Main sport', 'الرياضة الأساسية')}<select className="in" value={sp} onChange={(e) => setSp(e.target.value)}>{Object.entries(SPORTS).map(([k, v]) => <option key={k} value={k}>{s.lang === 'ar' ? v.ar : v.en}</option>)}</select></label>
          </div>
          <NameHint names={[first, last]} lang={s.lang} />
          {dob && !ageOk && <div className="banner ac">{guardian ? s.tr('A child profile is for ages 4 to 17. Adults create their own account.', 'ملف الطفل للأعمار من 4 لـ 17. الكبار بيعملوا حساب لنفسهم.') : s.tr('You must be 18 or older. A parent or guardian signs up for younger athletes.', 'لازم تكون 18 سنة أو أكتر. ولي الأمر بيسجل للأصغر.')}</div>}
          <div className="row"><button className="btn ghost" onClick={() => (onCancel ? onCancel() : setStep(0))}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" disabled={!nameOk(first, 1, 40) || !nameOk(last, 1, 40) || !ageOk} onClick={() => setStep(2)}>{s.tr('Continue', 'متابعة')}</button></div>
        </>
      )}
      {step === 2 && !made && (
        <>
          <h1>{s.tr('Confirm and create', 'أكد واعمل الجواز')}</h1>
          <div className="card">
            <dl className="kv">
              <dt>{s.tr('Name', 'الاسم')}</dt><dd>{first} {last}</dd>
              <dt>{s.tr('Born', 'تاريخ الميلاد')}</dt><dd>{dob}</dd>
              <dt>{s.tr('Sport', 'الرياضة')}</dt><dd>{s.lang === 'ar' ? SPORTS[sp].ar : SPORTS[sp].en}</dd>
              <dt>{s.tr('Controlled by', 'المسؤول')}</dt><dd>{me?.name} ({guardian ? s.tr('guardian', 'ولي أمر') : s.tr('self', 'نفسه')})</dd>
            </dl>
          </div>
          <p className="sm mu">{s.tr('The Athlete 360° lab team sees the whole passport. Coaches, clubs and clinics see it only when you or the lab team gives them access, for chosen items and dates. You see who has access, and can end it at any time.', 'فريق معمل Athlete 360° بيشوف الجواز كله. المدربين والنوادي والعيادات بيشوفوا بس لما إنت أو فريق المعمل يديهم صلاحية، على عناصر ومواعيد محددة. وبتشوف مين عنده صلاحية، وتقدر تنهيها في أي وقت.')}</p>
          <label className={`chk ${agree ? 'on' : ''}`}><input type="checkbox" checked={agree} onChange={() => setAgree(!agree)} /><span>{guardian
            ? s.tr(`I agree that Athlete 360° keeps and uses ${first}’s health and performance data for this passport: lab results, height and growth, and notes from the people who have access.`, `موافق إن Athlete 360° يحفظ ويستخدم بيانات صحة وأداء ${first} للجواز ده: نتايج المعمل، والطول والنمو، وملاحظات الناس اللي عندهم صلاحية.`)
            : s.tr('I agree that Athlete 360° keeps and uses my health and performance data for this passport: lab results, height, and notes from the people who have access.', 'موافق إن Athlete 360° يحفظ ويستخدم بيانات صحتي وأدائي للجواز ده: نتايج المعمل، والطول، وملاحظات الناس اللي عندهم صلاحية.')}</span></label>
          <p className="xs mu" style={{ margin: 0 }}>{s.tr('You can take this back at any time under Account, Consents.', 'تقدر تسحب الموافقة دي في أي وقت من الحساب، الموافقات.')} <a href={siteLink('privacy', s.lang)} target="_blank" rel="noopener">{s.tr('Privacy', 'الخصوصية')}</a></p>
          <div className="row wrap"><button className="btn ghost" onClick={() => setStep(1)}>{s.tr('Back', 'رجوع')}</button><button className="btn pri" disabled={!agree || saving} onClick={async () => { setSaving(true); const a = await s.createPassport({ firstName: first, lastName: last, dob, sex, sport: sp, relationship: guardian ? 'guardian' : 'self' }); setSaving(false); if (a) { if (onMade) onMade(a.id); else setMade(a.code); } }}>{s.tr('Create passport', 'اعمل الجواز')}</button></div>
        </>
      )}
      {made && (
        <div className="card hi col">
          <div className="xs mu">{s.tr('Athlete ID', 'رقم الرياضي')}</div>
          <div className="num" style={{ fontSize: 44 }}>{made}</div>
          <p style={{ margin: 0 }}>{s.tr('Passport created for', 'تم عمل الجواز لـ')} {aName(s.db.athletes.find((a) => a.code === made), s.lang)}. {s.tr('Book a first assessment to fill it with lab results.', 'احجز أول تقييم علشان يتملي بنتايج المعمل.')}</p>
          <div className="row wrap"><button className="btn pri" onClick={() => go('/book')}>{s.tr('Book an assessment', 'احجز تقييم')}</button><button className="btn" onClick={() => go('/')}>{s.tr('Go to home', 'الرئيسية')}</button></div>
        </div>
      )}
    </div>
  );
}
