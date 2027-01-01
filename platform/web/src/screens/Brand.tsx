import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { activeMembership, KIND_LABEL } from '../data/access';
import { GRAPHITE, IVORY, NIGHT, type Brand } from '../data/brand';
import { linkOpen, ORG_KINDS, sameOrg, type NewOrg } from '../data/invites';
import { plateFor, PRESETS, readLogo, type ReadLogo } from '../data/logo';
import { SPORTS } from '../data/metrics';
import { canMessage, nameOk, normalisePhone } from '../data/text';
import type { Workspace, WorkspaceKind } from '../data/types';
import { Icon, NameHint } from '../ui/ui';
import { Dial } from '../ui/Dial';
import { Send, useAbout } from './Invite';

// An organisation's own look on the page it shares with us, and how the lab team adds an organisation.

/** undefined: still asking. */
export function useBrand(workspaceId: string): Brand | null | undefined {
  const s = useStore();
  const [got, setGot] = useState<{ id: string; brand: Brand | null }>();
  useEffect(() => { let on = true; void s.brandOf(workspaceId).then((brand) => { if (on) setGot({ id: workspaceId, brand }); }); return () => { on = false; }; }, [workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps
  return got?.id === workspaceId ? got.brand : undefined;
}

/** Logo, colour and background, with the dial that their people will see. */
function Fields({ name, value, onChange }: { name: string; value: Brand; onChange(b: Brand): void }) {
  const s = useStore(), { tr } = s;
  const file = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<ReadLogo | null>(null);
  const [own, setOwn] = useState(false); // the background was chosen by hand
  const [err, setErr] = useState(false);
  useEffect(() => { // a saved logo is looked at again, for its colours
    if (!value.logo || read) return;
    let on = true;
    void readLogo(value.logo).then((x) => { if (on) setRead(x); });
    return () => { on = false; };
  }, [value.logo, read]);
  const pick = async (f?: File) => {
    if (!f) return;
    const x = await readLogo(f);
    setErr(!x);
    if (!x) return;
    const colour = x.colours[0] ?? value.colour;
    setRead(x); setOwn(false);
    onChange({ logo: x.logo, colour, plate: plateFor(x, colour) });
  };
  const paint = (colour: string) => onChange({ ...value, colour, plate: own || !read || !value.logo ? value.plate : plateFor(read, colour) });
  const swatches = [...new Set([...(read?.colours ?? []), ...(value.colour ? [value.colour] : []), ...PRESETS])].slice(0, 7);
  const plates: [string | undefined, string][] = [[undefined, tr('None', 'من غير')], ...(read?.back && read.back !== IVORY ? [[read.back, tr('From the logo', 'من اللوجو')] as [string, string]] : []), [IVORY, tr('Light', 'فاتح')], [NIGHT, tr('Dark', 'غامق')]];
  return (
    <div className="bf" data-brand-fields>
      <Dial name={name} brand={value} turn={0} label={tr('How your people will see it', 'زي ما ناسك هيشوفوه')} />
      <div className="col" style={{ gap: 16 }}>
        <div className="col" style={{ gap: 6 }}><span className="bf-l">{tr('Logo', 'اللوجو')}</span>
          <div className="row wrap"><button type="button" className="btn" onClick={() => file.current?.click()}><Icon n="plus" s={16} />{value.logo ? tr('Another logo', 'لوجو تاني') : tr('Choose a logo', 'اختار اللوجو')}</button>
            {value.logo && <button type="button" className="btn ghost" onClick={() => { setRead(null); onChange({ colour: value.colour }); }}>{tr('Remove', 'شيله')}</button>}</div>
          <input ref={file} type="file" accept="image/*" hidden onChange={(x) => { void pick(x.target.files?.[0]); x.target.value = ''; }} data-logo-file />
          <p className="xs mu" style={{ margin: 0 }}>{tr('Any picture of it works. We trim it and find its colours.', 'أي صورة ليه تنفع. بنقصها ونطلع ألوانها.')}</p>
          {err && <div className="banner ac" role="alert">{tr('This phone cannot open that file. Try a PNG or JPG.', 'الموبايل مش قادر يفتح الملف ده. جرب PNG أو JPG.')}</div>}
        </div>
        <div className="col" style={{ gap: 6 }}><span className="bf-l">{tr('Colour', 'اللون')}</span>
          <div className="bf-s">{swatches.map((c) => <button key={c} type="button" style={{ background: c }} className={value.colour === c ? 'on' : ''} aria-pressed={value.colour === c} aria-label={c} onClick={() => paint(c)} />)}
            <label className="bf-any"><input type="color" value={value.colour ?? GRAPHITE} onChange={(x) => paint(x.target.value)} /><Icon n="plus" s={16} /><span>{tr('Another', 'تاني')}</span></label></div>
        </div>
        {value.logo && <div className="col" style={{ gap: 6 }}><span className="bf-l">{tr('Behind the logo', 'ورا اللوجو')}</span>
          <div><div className="seg">{plates.map(([c, l]) => <button key={l} type="button" className={value.plate === c ? 'on' : ''} onClick={() => { setOwn(true); onChange({ ...value, plate: c }); }}>{l}</button>)}</div></div></div>}
      </div>
    </div>
  );
}

/** One organisation's page in both brands: see it, and change its logo and colour. */
export function BrandCard({ w }: { w: Workspace }) {
  const s = useStore(), { tr } = s;
  const saved = useBrand(w.id);
  const [now, setNow] = useState<Brand | null>(null); // while it is being changed
  const [kept, setKept] = useState<Brand | null>(null);
  const [busy, setBusy] = useState(false);
  const brand = kept ?? saved ?? {};
  const link = s.db.inviteLinks.find((l) => l.workspaceId === w.id && linkOpen(l)), ours = activeMembership(s.db, s.session)?.workspaceId === w.id;
  return (
    <div className="card col" data-brand-card={w.id}>
      {!now ? <div className="row wrap"><Dial name={w.name} brand={brand} turn={360} small label="" />
        <div className="grow"><h3 style={{ margin: 0 }}>{ours ? tr('Your page with Athlete 360°', 'صفحتكم مع Athlete 360°') : tr('Their page with Athlete 360°', 'صفحتهم مع Athlete 360°')}</h3><p className="sm mu" style={{ margin: '4px 0 0' }}>{ours ? tr('Your invitation link opens it, with your logo and colour.', 'لينك الدعوة بيفتحها، باللوجو واللون بتوعكم.') : tr('Their invitations open it, with their logo and colour.', 'دعواتهم بتفتحها، باللوجو واللون بتوعهم.')}</p></div>
        <div className="row wrap">{link && <a className="btn sm" href={`#/join/${link.id}`} data-see-page>{tr('See it', 'شوفها')}</a>}<button className="btn sm" disabled={saved === undefined} onClick={() => setNow(brand)}>{tr('Logo and colour', 'اللوجو واللون')}</button></div></div>
        : <><h3 style={{ margin: 0 }}>{tr('Logo and colour', 'اللوجو واللون')}</h3><Fields name={w.name} value={now} onChange={setNow} />
          <div className="row wrap"><button className="btn ghost" onClick={() => setNow(null)}>{tr('Cancel', 'إلغاء')}</button>
            <button className="btn pri" disabled={busy} onClick={async () => { setBusy(true); const ok = await s.saveBrand(w.id, now); setBusy(false); if (ok) { setKept(now); setNow(null); s.say(tr('Saved. New visitors see it now.', 'اتحفظ. اللي هيفتح اللينك هيشوفه دلوقتي.')); } }}>{tr('Save', 'حفظ')}</button></div></>}
    </div>
  );
}

const Part = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => <div className="col"><h3 className="row" style={{ margin: 0, gap: 10 }}><span className="num mu">{n}</span>{title}</h3>{children}</div>;
/** Lab team: a new academy, club, school or group, ready to share, with a private link for the person who runs it. */
export function AddOrganisation({ onAdded }: { onAdded(workspaceId: string): void }) {
  const s = useStore(), { tr } = s;
  const about = useAbout();
  const blank: NewOrg = { kind: 'academy', name: '', nameAr: '', sports: [], brand: {}, adminName: '', adminPhone: '' };
  const [open, setOpen] = useState(false);
  const [o, setO] = useState(blank);
  const [made, setMade] = useState('');
  const [busy, setBusy] = useState(false);
  const put = (x: Partial<NewOrg>) => setO({ ...o, ...x });
  const i = s.db.invitations.find((x) => x.id === made);
  if (!open) return <button className="btn pri" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)} data-add-org><Icon n="plus" s={16} />{tr('Add an academy, club or group', 'ضيف أكاديمية أو نادي أو مجموعة')}</button>;
  if (i) return <div className="card hi col" data-org-added={i.fromWorkspaceId}>
    <div><h3 style={{ margin: 0 }}>{tr(`${o.name} is ready`, `${o.nameAr} جاهزة`)}</h3><p className="sm mu" style={{ margin: '4px 0 0' }}>{tr(`Now send ${o.adminName} this private link. After that they share the page and approve their own people.`, `ابعت لـ ${o.adminName} اللينك الخاص ده. بعدها يشاركوا الصفحة ويوافقوا على ناسهم بنفسهم.`)}</p></div>
    <Send code={i.id} phone={i.recipientContact} group={false} about={about(i)} />
    <button className="btn ghost sm" onClick={() => { setO(blank); setMade(''); setOpen(false); }}>{tr('Done', 'تم')}</button>
  </div>;
  const phone = normalisePhone(o.adminPhone), here = sameOrg(s.db, o), ok = !here && nameOk(o.name, 2, 80) && nameOk(o.nameAr, 2, 80) && o.sports.length > 0 && nameOk(o.adminName, 2, 80) && canMessage(phone);
  return <div className="card col" style={{ gap: 26 }} data-org-form>
    <Part n={1} title={tr('Who they are', 'هما مين')}>
      <div><div className="seg">{ORG_KINDS.map((k) => <button key={k} className={o.kind === k ? 'on' : ''} onClick={() => put({ kind: k as WorkspaceKind })}>{tr(...KIND_LABEL[k])}</button>)}</div></div>
      <div className="grid g2 st"><label className="f">{tr('Name in English', 'الاسم بالإنجليزي')}<input className="in" dir="ltr" maxLength={80} value={o.name} onChange={(x) => put({ name: x.target.value })} /></label><label className="f">{tr('Name in Arabic', 'الاسم بالعربي')}<input className="in" dir="rtl" maxLength={80} value={o.nameAr} onChange={(x) => put({ nameAr: x.target.value })} /></label></div>
      {here && <div className="banner ac" role="alert">{tr(`${here.name} is already here. Open it in the list below.`, `${here.nameAr ?? here.name} موجودة بالفعل. افتحها من القائمة تحت.`)}</div>}
      <div className="col" style={{ gap: 6 }}><span className="bf-l">{tr('Sports', 'الرياضات')}</span><div className="row wrap" style={{ gap: 6 }}>{Object.entries(SPORTS).map(([k, v]) => <button key={k} className={`bf-c ${o.sports.includes(k) ? 'on' : ''}`} aria-pressed={o.sports.includes(k)} onClick={() => put({ sports: o.sports.includes(k) ? o.sports.filter((x) => x !== k) : [...o.sports, k] })}>{tr(v.en, v.ar)}</button>)}</div></div>
    </Part>
    <Part n={2} title={tr('Their look', 'شكلهم')}><Fields name={o.name} value={o.brand} onChange={(brand) => put({ brand })} /></Part>
    <Part n={3} title={tr('Who runs it', 'مين المسؤول')}>
      <p className="sm mu" style={{ margin: 0 }}>{tr('They approve the people who ask to join, and can invite the rest of their staff.', 'هو اللي بيوافق على اللي بيطلبوا ينضموا، ويقدر يدعو باقي فريقه.')}</p>
      <div className="grid g2 st"><label className="f">{tr('Name', 'الاسم')}<input className="in" maxLength={80} value={o.adminName} onChange={(x) => put({ adminName: x.target.value })} /></label><label className="f">{tr('Mobile', 'الموبايل')}<input className="in" dir="ltr" inputMode="tel" placeholder="010 1234 5678" value={o.adminPhone} onChange={(x) => put({ adminPhone: x.target.value })} /></label></div>
    </Part>
    <NameHint names={[o.name, o.nameAr, o.adminName]} lang={s.lang} />
    <div className="row wrap"><button className="btn ghost" onClick={() => setOpen(false)}>{tr('Cancel', 'إلغاء')}</button><button className="btn pri" disabled={!ok || busy} onClick={async () => { setBusy(true); const r = await s.addOrganisation({ ...o, adminPhone: phone }); setBusy(false); if (r) { setMade(r.invitationId); onAdded(r.workspaceId); } }}>{tr('Add and make their link', 'ضيف واعمل اللينك بتاعهم')}</button></div>
  </div>;
}
