import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import type { DeletionPlan } from '../data/deletion';
import { siteLink } from '../data/links';
import { Icon, Logo, aName, go } from '../ui/ui';
import { ReportActions } from './ReportActions';
import { SignIn } from './SignIn';

// "Delete my account" (Apple guideline 5.1.1(v), Google User Data policy). In the app under Account, and at
// #/delete-account for people who come from the website or an app store and are not signed in.
export function DeleteAccount({ done }: { done: boolean }) {
  const s = useStore();
  const [signIn, setSignIn] = useState(false);
  if (s.session) return <Plan />;
  if (signIn) return <SignIn />;
  return (
    <div className="auth"><div className="auth-box col" style={{ maxWidth: 560 }}>
      <div className="row sb" style={{ marginBottom: 10 }}><Logo h={22} /><button className="btn ghost sm" onClick={() => s.setLang(s.lang === 'en' ? 'ar' : 'en')}>{s.lang === 'en' ? 'العربية' : 'English'}</button></div>
      {done ? <>
        <h1>{s.tr('Your account is deleted', 'حسابك اتمسح')}</h1>
        <p style={{ margin: 0 }}>{s.tr('Everything on the list is gone and you are signed out. You can open a new account with the same number at any time.', 'كل اللي كان في القايمة اتمسح، وخرجت من الحساب. تقدر تعمل حساب جديد بنفس الرقم في أي وقت.')}</p>
        <a className="btn" style={{ alignSelf: 'flex-start' }} href="#/">{s.tr('Go to the start page', 'صفحة البداية')}</a>
      </> : <>
        <h1>{s.tr('Delete my account', 'امسح حسابي')}</h1>
        <p style={{ margin: 0 }}>{s.tr('Sign in first, so nobody else can delete it. Then you see exactly what goes and what stays, and you confirm. It is deleted at once.', 'ادخل الأول، علشان محدش غيرك يقدر يمسحه. بعدها هتشوف بالظبط إيه اللي هيتمسح وإيه اللي هيفضل، وتأكد. المسح بيحصل فوراً.')}</p>
        <div className="row wrap"><button className="btn pri" onClick={() => setSignIn(true)}>{s.tr('Sign in to continue', 'ادخل علشان تكمل')}</button><a className="btn ghost" href={siteLink('delete-account', s.lang)} target="_blank" rel="noopener">{s.tr('Read more', 'اقرأ أكتر')}</a></div>
      </>}
    </div></div>
  );
}

function Plan() {
  const s = useStore();
  const [plan, setPlan] = useState<DeletionPlan | null>();
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const read = () => { setPlan(undefined); void s.deletionPlan().then(setPlan); };
  useEffect(read, []); // eslint-disable-line react-hooks/exhaustive-deps
  const title = <h1>{s.tr('Delete my account', 'امسح حسابي')}</h1>;
  if (!plan) return <div className="col" style={{ maxWidth: 680 }}>{title}{plan === null ? <button className="btn" onClick={read}>{s.tr('Try again', 'جرب تاني')}</button> : <p className="mu">{s.tr('Loading…', 'جاري التحميل…')}</p>}</div>;

  const p = plan;
  const person = (n: string) => aName(s.db.athletes.find((a) => `${a.firstName} ${a.lastName}` === n), s.lang) || n;
  const place = (n: string) => { const w = s.db.workspaces.find((x) => x.name === n); return (s.lang === 'ar' && w?.nameAr) || n; };
  const list = (names: string[], show: (n: string) => string) => names.map(show).join(s.tr(', ', '، '));
  const some = (n: number, one: string, more: string, ar: string) => (n ? s.tr(n === 1 ? one : `${n} ${more}`, `${ar}: ${n}`) : '');
  const goes = [
    s.tr('Your account, your phone number and your sign-in', 'حسابك ورقم موبايلك وتسجيل الدخول'),
    ...p.passports.map((x) => s.tr(`The passport of ${person(x.name)}${x.records ? `, with ${x.records === 1 ? 'the one result, goal or note' : `all ${x.records} results, goals and notes`} in it` : ''}`, `جواز ${person(x.name)}${x.records ? ` بكل اللي فيه (نتايج وأهداف وملاحظات: ${x.records})` : ''}`)),
    some(p.bookings, '1 coming session, cancelled', 'coming sessions, cancelled', 'جلسات جاية هتتلغي'),
    some(p.shares, '1 person you share with loses access', 'people you share with lose access', 'ناس بتشاركهم وصلاحيتهم هتنتهي'),
    some(p.access, 'Your access to 1 athlete', 'athletes you have access to: that access ends', 'رياضيين ليك صلاحية عليهم وهتنتهي'),
    some(p.notes, '1 private note you have not published', 'private notes you have not published', 'ملاحظات خاصة لسه مانشرتهاش'),
    p.practices.length ? s.tr(`Your own practice: ${list(p.practices, place)}`, `مساحة شغلك الخاصة: ${list(p.practices, place)}`) : '',
  ].filter(Boolean);
  const stays = [
    p.kept.length ? s.tr(`${list(p.kept, person)}: another parent or guardian controls this passport too, so it stays with them`, `${list(p.kept, person)}: فيه ولي أمر تاني مسؤول عن الجواز ده، فهيفضل معاه`) : '',
    some(p.signed, '1 result or note you wrote for someone else stays with them, without your name', 'results and notes you wrote for other people stay with them, without your name', 'نتايج وملاحظات كتبتها لناس تانية وهتفضل عندهم من غير اسمك'),
    p.noAdmin.length ? s.tr(`${list(p.noAdmin, place)} will have no administrator. Athlete 360° is told, so that someone takes over.`, `${list(p.noAdmin, place)} مش هيبقى ليها مسؤول. Athlete 360° هيتبلغ علشان حد يستلم.`) : '',
    p.passports.some((x) => s.db.identityLinks.some((l) => l.athleteId === x.id)) ? s.tr('Numbers collected for a university study, under a code that no longer leads to anyone', 'الأرقام اللي اتجمعت لدراسة جامعية، تحت كود مابقاش بيوصل لحد') : '',
    s.tr('Copies in our backups, until they are replaced: at most 30 days', 'نسخ في النسخ الاحتياطية بتاعتنا لحد ما تتبدل: 30 يوم بالكتير'),
  ].filter(Boolean);
  const reports = p.passports.map((x) => s.db.athletes.find((a) => a.id === x.id)).filter((a) => a && s.db.records.some((r) => r.athleteId === a.id && r.type === 'test_result' && r.visibility === 'published'));
  const sure = s.lang === 'ar' ? /^[اأإآ]مسح$/.test(word.trim()) : /^delete$/i.test(word.trim());
  const erase = async () => { setBusy(true); if (await s.deleteAccount()) go('/delete-account/done'); else setBusy(false); };
  const lines = (of: string[], icon: string) => of.map((x) => <div key={x} className="li" style={{ alignItems: 'flex-start' }}><Icon n={icon} /><div className="grow sm">{x}</div></div>);

  return (
    <div className="col" style={{ maxWidth: 680 }} data-plan>
      {title}
      {p.headOffice ? <>
        <div className="banner ac">{s.tr('You are the only person in head office. Put someone else in head office first, then come back here.', 'إنت الوحيد في الإدارة. ضيف حد تاني للإدارة الأول، وبعدها ارجع هنا.')}</div>
        <a className="btn" href="#/team">{s.tr('Open the team page', 'افتح صفحة الفريق')}</a>
      </> : <>
        <div className="card" style={{ padding: '4px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('Deleted at once, for good', 'هيتمسح فوراً ومش هيرجع')}</h3>{lines(goes, 'trash')}</div>
        <div className="card" style={{ padding: '4px 14px' }}><h3 style={{ marginTop: 10 }}>{s.tr('What stays', 'اللي هيفضل')}</h3>{lines(stays, 'check')}</div>
        {reports.length > 0 && <div className="card col"><h3 style={{ margin: 0 }}>{s.tr('Keep a copy of the reports first', 'احتفظ بنسخة من التقارير الأول')}</h3>{reports.map((a) => <div key={a!.id} className="row sb wrap"><span>{aName(a, s.lang)}</span><ReportActions a={a!} small save /></div>)}</div>}
        <div className="card col">
          <label className="f">{s.tr('To confirm, type DELETE', 'علشان تأكد، اكتب امسح')}<input className="in" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" autoCapitalize="characters" /></label>
          <div className="row wrap"><button className="btn pri bad" disabled={!sure || busy} onClick={() => void erase()}><Icon n="trash" s={16} />{busy ? s.tr('Deleting…', 'بيتمسح…') : s.tr('Delete my account', 'امسح حسابي')}</button><a className="btn ghost" href="#/account">{s.tr('Keep my account', 'خلي حسابي')}</a></div>
        </div>
      </>}
    </div>
  );
}
