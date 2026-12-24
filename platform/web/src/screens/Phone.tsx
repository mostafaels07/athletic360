import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { pushState, turnOff, turnOn, type PushState } from '../data/push';
import type { PushKind } from '../data/types';
import { useInstall } from '../pwa';
import { Icon } from '../ui/ui';

const KINDS: [PushKind, string, string][] = [
  ['results', 'New results and notes', 'نتايج وملاحظات جديدة'],
  ['booking', 'Changes to my sessions', 'تغييرات في الجلسات'],
  ['access', 'Sharing and requests', 'المشاركة والطلبات'],
  ['team', 'News for the team', 'أخبار الفريق'],
];

/** Notifications on this phone or computer; null until known. */
function usePush() {
  const s = useStore();
  const me = s.session!.accountId;
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => { let on = true; void pushState(s.mode, me).then((x) => { if (on) setState(x); }); return () => { on = false; }; }, [s.mode, me]);
  return [state, setState] as const;
}

/** Account: the platform on the home screen, and what may appear on the lock screen. */
export function OnThisPhone() {
  const s = useStore();
  const me = s.db.accounts.find((a) => a.id === s.session!.accountId)!;
  const roles = s.db.memberships.filter((m) => m.accountId === me.id && m.status === 'active').map((m) => m.role);
  const person = roles.some((r) => r === 'athlete' || r === 'guardian'), staff = roles.some((r) => r !== 'athlete' && r !== 'guardian');
  const { how, install } = useInstall();
  const [state, setState] = usePush();
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      if (state === 'on') { await turnOff(s.mode, me.id); setState('off'); } else setState(await turnOn(s.mode, me.id, s.lang));
    } catch { s.say(s.tr('That did not work. Please try again.', 'مانفعش. جرب تاني.')); }
    setBusy(false);
  };
  const about: Record<PushState, string> = {
    on: s.tr('On. The lock screen never shows a name or a result.', 'شغالة. شاشة القفل عمرها ما بتبين اسم ولا نتيجة.'),
    off: s.tr('When something new is waiting for you. The lock screen never shows a name or a result.', 'لما يكون فيه حاجة جديدة مستنياك. شاشة القفل عمرها ما بتبين اسم ولا نتيجة.'),
    refused: s.tr('Blocked in this phone’s settings. Allow notifications for this page there, then come back.', 'مقفولة من إعدادات الموبايل. اسمح بالإشعارات للصفحة دي من هناك وارجع.'),
    home: s.tr('An iPhone gives them only to apps on the home screen. Add it first, then open it from there.', 'الآيفون بيدي الإشعارات بس للتطبيقات اللي على الشاشة الرئيسية. ضيفه الأول، وبعدها افتحه من هناك.'),
    unsupported: window.top !== window.self ? s.tr('Not inside a preview like this. Open the platform at its own address.', 'مش جوه معاينة زي دي. افتح المنصة من عنوانها.') : s.tr('This browser cannot show them.', 'المتصفح ده مش بيعرف يظهرها.'),
  };
  if (!how && (!state || (state === 'unsupported' && s.mode === 'live'))) return null;
  return (
    <div className="card" style={{ padding: '4px 14px' }} data-phone={state ?? ''}>
      <h3 style={{ marginTop: 10 }}>{s.tr('On this phone', 'على الموبايل ده')}</h3>
      {how && <div className="li"><Icon n="mobile" /><div className="grow">{s.tr('Add to the home screen', 'ضيفه للشاشة الرئيسية')}<div className="xs mu">{how === 'button' ? s.tr('Opens like an app, also without a connection.', 'بيفتح زي أي تطبيق، حتى من غير نت.') : s.tr('In Safari tap Share (it can be behind the ••• button), then “Add to Home Screen”.', 'في سفاري دوس مشاركة (ممكن تكون ورا زرار •••)، وبعدها "إضافة إلى الشاشة الرئيسية".')}</div></div>{how === 'button' && <button className="btn sm" onClick={install}>{s.tr('Add', 'ضيفه')}</button>}</div>}
      {state && !(state === 'unsupported' && s.mode === 'live') && <div className="li"><Icon n="bell" /><div className="grow">{s.tr('Notifications', 'الإشعارات')}<div className="xs mu">{about[state]}</div></div>{(state === 'on' || state === 'off') && <button className={`btn sm ${state === 'off' ? 'pri' : ''}`} disabled={busy} onClick={() => void flip()}>{state === 'on' ? s.tr('Turn off', 'اقفلها') : s.tr('Turn on', 'شغلها')}</button>}</div>}
      {state === 'on' && <div className="row wrap" style={{ padding: '4px 0 12px' }}>{KINDS.filter(([k]) => (k === 'team' ? staff : k === 'access' || person)).map(([k, en, ar]) => { const on = !me.pushOff?.includes(k); return (
        <label key={k} className={`chk ${on ? 'on' : ''}`}><input type="checkbox" checked={on} onChange={() => s.setPushKind(k, !on)} />{s.tr(en, ar)}</label>
      ); })}</div>}
    </div>
  );
}

/** Notifications page: offered once there, until it is on. */
export function PhoneHint() {
  const s = useStore();
  const [state] = usePush();
  if (state !== 'off' && state !== 'home') return null;
  return <a className="banner" href="#/account" style={{ textDecoration: 'none' }}><Icon n="mobile" /><span className="grow">{s.tr('Get these on your phone too', 'خليها توصلك على الموبايل كمان')}</span><Icon n="arrow" s={16} /></a>;
}
