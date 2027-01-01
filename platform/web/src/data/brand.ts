// An organisation's own look: its logo and one colour. Everything else on the shared page is ours.
// Any colour and any logo has to work, so the page never uses the colour as it comes: it makes an enamel from it.

import type { OrgBrand } from './types';

export type Brand = Omit<OrgBrand, 'workspaceId'>;
/** For an organisation without a colour of its own: graphite. */
export const GRAPHITE = '#4a505a';
export const isColour = (x: string | undefined) => !!x && /^#[0-9a-fA-F]{6}$/.test(x);

// sRGB to OKLCH and back: lightness can change while the colour stays the same one.
export interface Lch { l: number; c: number; h: number }
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex2 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
export const toHex = (r: number, g: number, b: number) => `#${hex2(r / 255)}${hex2(g / 255)}${hex2(b / 255)}`;
export function toLch(hex: string): Lch {
  const [r, g, b] = rgb(hex).map((v) => lin(v / 255));
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, k = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S;
  return { l: 0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, c: Math.hypot(a, k), h: Math.atan2(k, a) };
}
/** The nearest colour a screen can show: less colourful if it must be, never another hue. */
export function fromLch({ l, c, h }: Lch): string {
  for (let k = c; ; k -= 0.004) {
    const a = Math.max(0, k) * Math.cos(h), b = Math.max(0, k) * Math.sin(h);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
    if (k <= 0 || v.every((x) => x > -0.0004 && x < 1.0004)) return `#${v.map((x) => hex2(gam(Math.max(0, x)))).join('')}`;
  }
}
const light = (hex: string) => { const [r, g, b] = rgb(hex).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export const IVORY = '#f3f3f0', NIGHT = '#0b0c0f';
export interface Enamel { face: string; hi: string; lo: string; own: string; glow: string }
/** The dial in their colour: deep enough for ivory print on it, whatever they chose. `own` is their exact colour, for the thin line around it. */
export function enamel(colour?: string): Enamel {
  const own = isColour(colour) ? colour! : GRAPHITE, x = toLch(own), deg = ((x.h * 180) / Math.PI + 360) % 360;
  const h = deg > 76 && deg < 122 && x.c > 0.05 ? 1.17 : x.h; // a deep yellow is olive; on a watch it is tobacco brown
  const l = Math.min(0.4, Math.max(0.28, x.l > 0.7 ? 0.4 : x.l - 0.03)), c = Math.min(x.c, 0.15);
  const face = fromLch({ l, c, h }), [r, g, b] = rgb(face);
  return { face, hi: fromLch({ l: l + 0.12, c: c * 0.92, h }), lo: fromLch({ l: l - 0.15, c: c * 0.7, h }), own, glow: `rgba(${r},${g},${b},.34)` };
}
