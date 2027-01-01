// Reads any logo somebody picks on their phone and makes the small picture the shared page needs. All of it happens on the
// device: the file itself is never sent. Only a PNG or WebP that this page has drawn leaves it, so nothing hidden in the file does.

import { contrast, enamel, fromLch, IVORY, NIGHT, toHex, toLch } from './brand';

export interface ReadLogo {
  logo: string;             // data:image/webp or png: the logo alone, without the empty margin
  back?: string;            // the one colour behind it in the file
  ink: [string, number][];  // its main colours and how much of each, 0 to 1
  colours: string[];        // the ones a dial could take
}
/** The most the database keeps, in characters. app.logo_ok() */
const MOST = 120_000;
const open = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const sheet = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; return x; };

/** `null`: not a picture this phone can open. */
export async function readLogo(file: Blob | string): Promise<ReadLogo | null> {
  const src = typeof file === 'string' ? file : URL.createObjectURL(file);
  try {
    const img = await open(src), w0 = img.naturalWidth || 600, h0 = img.naturalHeight || 600, k = 600 / Math.max(w0, h0);
    const W = Math.max(1, Math.round(w0 * k)), H = Math.max(1, Math.round(h0 * k)), x = sheet(W, H);
    x.drawImage(img, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, at = (n: number) => [d[n], d[n + 1], d[n + 2]] as const;
    const far = (n: number, c: readonly number[]) => Math.hypot(d[n] - c[0], d[n + 1] - c[1], d[n + 2] - c[2]);

    // What is behind it: nothing, one colour, or a picture that fills its frame.
    let holes = 0;
    for (let n = 3; n < d.length; n += 4) if (d[n] < 20) holes++;
    const clear = holes > W * H * 0.005;
    let back: readonly number[] | undefined;
    if (!clear) {
      const edge: number[] = [], seen = new Map<number, number[]>();
      for (let i = 0; i < W; i++) edge.push(i * 4, ((H - 1) * W + i) * 4);
      for (let i = 0; i < H; i++) edge.push(i * W * 4, (i * W + W - 1) * 4);
      edge.forEach((n) => { const c = at(n), q = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4); seen.set(q, [...(seen.get(q) ?? []), n]); });
      const most = [...seen.values()].sort((a, b) => b.length - a.length)[0], c = at(most[most.length >> 1]);
      if (edge.filter((n) => far(n, c) < 34).length > edge.length * 0.45) back = c;
    }
    const inside = (n: number) => d[n + 3] > 40 && (!back || far(n, back) > 34);

    // Its edges, row by row, then the smallest circle around them.
    const rim: [number, number][] = [], tall: number[] = [];
    for (let y = 0; y < H; y++) {
      let a = -1, b = -1, c = 0;
      for (let i = 0; i < W; i++) if (inside((y * W + i) * 4)) { if (a < 0) a = i; b = i; c++; }
      if (c > 1) { rim.push([a, y], [b + 1, y + 1]); tall.push(y); }
    }
    if (!rim.length) return null;
    const x0 = Math.min(...rim.map((p) => p[0])), x1 = Math.max(...rim.map((p) => p[0])), y0 = tall[0], y1 = tall[tall.length - 1] + 1;
    let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const reach = (p: [number, number]) => Math.hypot(p[0] - cx, p[1] - cy);
    for (let n = 1; n < 400; n++) { const p = rim.reduce((a, b) => (reach(b) > reach(a) ? b : a)); cx += (p[0] - cx) / (n + 1); cy += (p[1] - cy) / (n + 1); }
    let r = Math.max(...rim.map(reach)) + 1;
    if (!clear && !back) { cx = W / 2; cy = H / 2; r = Math.min(W, H) / 2; } // a photograph: its middle fills the circle

    // Its colours: near ones together, the largest first.
    const bins = new Map<number, [number, number, number, number]>();
    let all = 0;
    const count = (flat: boolean) => {
      bins.clear(); all = 0;
      for (let n = 0; n < d.length; n += 4) if (d[n + 3] > 200 && inside(n)) {
        if (flat && (n < W * 4 || far(n - 4, at(n)) > 24 || far(n - W * 4, at(n)) > 24)) continue;
        const q = ((d[n] >> 3) << 10) | ((d[n + 1] >> 3) << 5) | (d[n + 2] >> 3), o = bins.get(q) ?? [0, 0, 0, 0];
        o[0] += d[n]; o[1] += d[n + 1]; o[2] += d[n + 2]; o[3]++; bins.set(q, o); all++;
      }
      return all;
    };
    const every = count(false); // the soft edge of a letter is a mix of two colours, so only even places count, if there are any
    if (count(true) < every * 0.1) count(false);
    const like = (a: string, b: string) => { const p = toLch(a), q = toLch(b); return Math.hypot(p.l - q.l, p.c * Math.cos(p.h) - q.c * Math.cos(q.h), p.c * Math.sin(p.h) - q.c * Math.sin(q.h)); };
    const ink: [string, number][] = [];
    [...bins.values()].sort((a, b) => b[3] - a[3]).slice(0, 400).forEach(([R, G, B, n]) => {
      const c = toHex(R / n, G / n, B / n), near = ink.find((y) => like(y[0], c) < 0.09);
      if (near) near[1] += n / all; else if (ink.length < 12) ink.push([c, n / all]);
    });
    const main = ink.filter((y) => y[1] > 0.02).sort((a, b) => b[1] - a[1]).slice(0, 6), behind = back && toHex(back[0], back[1], back[2]);
    const lively = (c: string) => toLch(c).c > 0.045;
    const colours = [...(behind && lively(behind) ? [behind] : []), ...main.map((y) => y[0]).filter(lively)].filter((c, n, l) => !l.slice(0, n).some((y) => like(y, c) < 0.12)).slice(0, 4);

    // Drawn again from the file, as small as it has to be. A wide logo keeps its width.
    const wide = (x1 - x0) / (y1 - y0) > 1.8 && !(!clear && !back), w = wide ? (x1 - x0) * 1.02 : r * 2, h = wide ? w / 2 : r * 2;
    if (wide) { cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; }
    for (const [size, q] of [[wide ? 440 : 320, 0.92], [320, 0.8], [256, 0.8], [200, 0.7], [140, 0.6]]) {
      const o = sheet(size, wide ? size / 2 : size);
      if (behind) { o.fillStyle = behind; o.fillRect(0, 0, size, size); }
      o.drawImage(img, 0, 0, w0, h0, (-(cx - w / 2) * size) / w, (-(cy - h / 2) * size) / w, (W * size) / w, (H * size) / w);
      const logo = o.canvas.toDataURL('image/webp', q); // a phone that cannot write WebP answers with a PNG
      if (logo.length <= MOST) return { logo, back: behind, ink: main, colours };
    }
    return null;
  } catch { return null; } finally { if (typeof file !== 'string') URL.revokeObjectURL(src); }
}

/** What goes behind the logo on the dial: its own background, nothing when it reads on the enamel, or light or dark. */
export function plateFor(x: Pick<ReadLogo, 'back' | 'ink'>, colour?: string): string | undefined {
  if (x.back) return x.back;
  const lost = (on: string) => x.ink.reduce((t, [c, n]) => t + (contrast(c, on) < 2 ? n : 0), 0);
  if (lost(enamel(colour).face) < 0.2) return undefined;
  return lost(IVORY) <= lost(NIGHT) ? IVORY : NIGHT;
}
/** When the logo has no colour of its own to offer. */
export const PRESETS = [[0.45, 0.16, 262], [0.45, 0.12, 155], [0.48, 0.17, 25], [0.5, 0.12, 55], [0.42, 0.13, 305], [0.45, 0.03, 250]].map(([l, c, h]) => fromLch({ l, c, h: (h * Math.PI) / 180 }));
