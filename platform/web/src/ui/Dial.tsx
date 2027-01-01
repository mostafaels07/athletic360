import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { enamel, type Brand } from '../data/brand';
import { useStore } from '../data/store';
import { Logo, initials } from './ui';

// The double-signed dial. Watchmakers sign a dial together with the house that sells the watch: here the organisation's
// crest and colour sit on our instrument, one mark for every degree. It is also the progress: a quarter turn for the
// number, the code, the name, and the last one closes when the organisation says yes.

const C = 400, D = Math.PI / 180;
const f = (v: number) => v.toFixed(1);
const at = (a: number, r: number) => [C + r * Math.sin(a * D), C - r * Math.cos(a * D)];
const line = (a: number, r1: number, r2: number) => { const p = at(a, r1), q = at(a, r2); return `M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`; };
const marks = (step: number, skip: number, r1: number) => Array.from({ length: 360 / step }, (_, i) => i * step).filter((a) => !skip || a % skip).map((a) => line(a, r1, 389)).join('');
const M1 = marks(1, 5, 376), M5 = marks(5, 30, 368), M30 = marks(30, 0, 360), S5 = marks(6, 30, 352), S30 = marks(30, 0, 332);
const BATONS = [30, 60, 90, 120, 240, 270, 300, 330].map((a) => line(a, 246, 282)).join('');

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The enamel catches the light as the phone tilts, or as a mouse crosses the page. And from one step to the next it travels. */
function useLife(step?: string) {
  const box = useRef<HTMLDivElement>(null), last = useRef({ step, at: undefined as DOMRect | undefined });
  if (last.current.step !== step) last.current = { step, at: box.current?.getBoundingClientRect() }; // where it still is
  useEffect(() => {
    if (still()) return;
    let zero: number | undefined;
    const lit = (deg: number) => box.current?.style.setProperty('--tilt', `${Math.max(-38, Math.min(38, deg)).toFixed(1)}deg`);
    const tilt = (x: DeviceOrientationEvent) => { if (x.gamma === null) return; zero ??= x.gamma; lit((x.gamma - zero) * 1.3); };
    const move = (x: PointerEvent) => { if (x.pointerType === 'mouse') lit((x.clientX / innerWidth - 0.5) * 56); };
    addEventListener('deviceorientation', tilt); addEventListener('pointermove', move);
    return () => { removeEventListener('deviceorientation', tilt); removeEventListener('pointermove', move); };
  }, []);
  useLayoutEffect(() => {
    const el = box.current!, was = last.current.at, now = el.getBoundingClientRect();
    if (was?.width && now.width && Math.hypot(was.left - now.left, was.top - now.top) > 4 && !still()) el.animate([{ transform: `translate(${was.left - now.left}px,${was.top - now.top}px) scale(${was.width / now.width})` }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,0,.1,1)' });
  }, [step]);
  return box;
}

/** `name`: in English, for its first letters when there is no logo yet. `turn`: how far round, in degrees. `small`: beside a form. `wait`: the last quarter is somebody else's to close. `wake`: the hand goes round once.
 *  `step`: where on the page it stands; when that changes it moves there. */
export function Dial({ name, brand, turn, small, wait, wake, step, label }: { name: string; brand?: Brand; turn: number; small?: boolean; wait?: boolean; wake?: boolean; step?: string; label?: string }) {
  const e = enamel(brand?.colour), arc = useId(), box = useLife(step), ar = useStore().lang === 'ar';
  const [wide, setWide] = useState(false);
  const [now, setNow] = useState(turn >= 360 && !small ? 270 : turn); // somebody who comes back to a yes sees the circle close
  useEffect(() => { const t = setTimeout(() => setNow(turn), 90); return () => clearTimeout(t); }, [turn]);
  const vars = { '--face': e.face, '--hi': e.hi, '--lo': e.lo, '--own': e.own, '--turn': now } as CSSProperties;
  return (
    <div ref={box} className={`dial ${small ? 'small' : ''} ${wake ? 'wake' : ''} ${now >= 360 ? 'full' : ''}`} style={vars} role="img" aria-label={label} data-turn={turn}>
      <i className="d-case" /><i className="d-ring" /><i className="d-face" />
      <svg viewBox="0 0 800 800" aria-hidden="true">
        <mask id={arc} maskUnits="userSpaceOnUse"><circle className="d-lit" cx={C} cy={C} r={360} fill="none" stroke="#fff" strokeWidth={80} pathLength={360} strokeDasharray="360 360" transform={`rotate(-90 ${C} ${C})`} /></mask>
        {small
          ? <><path className="d-m5" d={S5} /><path className="d-m30" d={S30} /><g mask={`url(#${arc})`} className="d-on"><path className="d-m5" d={S5} /><path className="d-m30" d={S30} /></g></>
          : <><path className="d-m1" d={M1} /><path className="d-m5" d={M5} /><path className="d-m30" d={M30} />
            <g mask={`url(#${arc})`} className="d-on"><path className="d-m1" d={M1} /><path className="d-m5" d={M5} /><path className="d-m30" d={M30} /></g>
            {wait && <circle className="d-rest" cx={C} cy={C} r={389} pathLength={360} strokeDasharray="90 270" transform={`rotate(180 ${C} ${C})`} />}
            <circle className="d-hoop" cx={C} cy={C} r={303} /><path className="d-bat" d={BATONS} /><path className="d-bat" d={`M388 118V156M412 118V156`} /></>}
        <g className="d-hand"><path d={small ? 'M400 70L374 20H426Z' : 'M400 140L389 34H411Z'} /></g>
      </svg>
      <div className={`d-crest ${brand?.plate ? 'plate' : ''} ${brand?.logo && wide ? 'wide' : ''}`} style={brand?.plate ? { background: brand.plate } : undefined}>
        {brand?.logo ? <img src={brand.logo} alt="" draggable={false} onLoad={(x) => setWide(x.currentTarget.naturalWidth > x.currentTarget.naturalHeight * 1.5)} /> : name && <span>{initials(name.replace(/^(The|Al|El)[\s-]+/, ''))}</span>}
      </div>
      {!small && <div className={`d-sign ${ar ? 'ar' : ''}`}><Logo ar={ar} /></div>}
      <i className="d-glass" />
    </div>
  );
}
