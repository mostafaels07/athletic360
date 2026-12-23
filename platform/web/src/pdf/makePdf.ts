// Makes the report PDF on the person's own phone or computer. No server, no cost, works offline.
// The browser draws each page itself (so Arabic letters join correctly) and the two drawings
// become the two A4 pages of the file.

const W = 794, H = 1123, MARGIN = 38; // A4 at 96 px per inch, 10 mm margins (see .pdfpage in styles.css)
const SCALE = 2.5;                    // 240 dots per inch: sharp in print, about half a megabyte a page
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The app's own rules with the fonts inside. Screen-size and print rules are left out: the page is always A4. */
let cssText = '';
function css(): string {
  if (cssText) return cssText;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const r of Array.from(sheet.cssRules)) if (!(r instanceof CSSMediaRule)) cssText += r.cssText + '\n';
    } catch { /* a stylesheet from another site, not ours */ }
  }
  return cssText;
}

const wrap = (card: string, dir: string, lang: string) =>
  `<div xmlns="http://www.w3.org/1999/xhtml" dir="${dir}" lang="${lang}">${card}</div>`;

/** How much each page must shrink to fit on one A4 page (1 = fits as it is). */
async function fitPages(cards: string[], dir: string, lang: string): Promise<number[]> {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.tabIndex = -1;
  f.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:${H}px;border:0;visibility:hidden`;
  document.body.appendChild(f);
  try {
    const d = f.contentDocument!;
    const st = d.createElement('style');
    st.textContent = css();
    d.head.appendChild(st);
    d.body.innerHTML = cards.map((c) => wrap(`<div class="pdfpage">${c}</div>`, dir, lang)).join('');
    void d.body.offsetHeight; // start loading the fonts
    await d.fonts.ready;
    return Array.from(d.querySelectorAll<HTMLElement>('.pdfpage > .card')).map((c) => Math.min(1, (H - 2 * MARGIN) / c.scrollHeight));
  } finally { f.remove(); }
}

async function drawPage(card: string, fit: number, dir: string, lang: string): Promise<Blob> {
  const symbols = document.getElementById('a3wm')?.closest('svg');
  const sym = symbols ? new XMLSerializer().serializeToString(symbols) : '';
  const style = new XMLSerializer().serializeToString(document.createTextNode(css() + `:root{color-scheme:light}.pdfpage>.card{transform:scale(${fit})}`));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}"><style>${style}</style>`
    + `<foreignObject x="0" y="0" width="${W}" height="${H}">${wrap(`${sym}<div class="pdfpage">${card}</div>`, dir, lang)}</foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.round(W * SCALE); c.height = Math.round(H * SCALE);
  const g = c.getContext('2d')!;
  // Safari can report the drawing as ready before its fonts are; a second pass fixes that.
  const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iPhone|iPad/.test(navigator.userAgent);
  for (let i = 0; i < (safari ? 2 : 1); i++) {
    if (safari) await wait(120);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
  }
  const jpg = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
  c.width = c.height = 0; // give the memory back at once on small phones
  if (!jpg) throw new Error('This browser could not draw the page');
  return jpg;
}

/** A minimal PDF file: one full-page picture per A4 page. */
async function toPdf(pages: Blob[], title: string): Promise<Blob> {
  const parts: BlobPart[] = [], at: number[] = [];
  let pos = 0;
  const text = (t: string) => { const b = new TextEncoder().encode(t); parts.push(b); pos += b.length; };
  const obj = (n: number, body: string) => { at[n] = pos; text(`${n} 0 obj\n${body}\nendobj\n`); };
  const utf16 = '<FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('') + '>';
  text('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${utf16} /Creator (Athlete 360) >>`);
  for (let i = 0; i < pages.length; i++) {
    const n = 4 + i * 3, draw = 'q 595.28 0 0 841.89 0 0 cm /P Do Q';
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    at[n + 2] = pos;
    text(`${n + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(W * SCALE)} /Height ${Math.round(H * SCALE)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pages[i].size} >>\nstream\n`);
    parts.push(pages[i]); pos += pages[i].size;
    text('\nendstream\nendobj\n');
  }
  const xref = pos, count = 4 + pages.length * 3;
  text(`xref\n0 ${count}\n0000000000 65535 f \n` + Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
  text(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export interface PdfInput { cards: string[]; dir: 'ltr' | 'rtl'; lang: string; title: string; fileName: string }

// One at a time, and the last few are kept, so a second tap is instant.
const made = new Map<string, Promise<File>>();
let queue: Promise<unknown> = Promise.resolve();

export function makePdf(i: PdfInput): Promise<File> {
  const key = [i.lang, i.fileName, ...i.cards].join('\n');
  const hit = made.get(key);
  if (hit) return hit;
  const job = queue.then(async () => {
    const fits = await fitPages(i.cards, i.dir, i.lang);
    const pages: Blob[] = [];
    for (let n = 0; n < i.cards.length; n++) pages.push(await drawPage(i.cards[n], fits[n], i.dir, i.lang));
    return new File([await toPdf(pages, i.title)], i.fileName, { type: 'application/pdf' });
  });
  queue = job.catch(() => undefined);
  made.set(key, job);
  job.catch(() => made.delete(key));
  if (made.size > 6) made.delete(made.keys().next().value!);
  return job;
}

export function download(f: File) {
  const u = URL.createObjectURL(f);
  const l = document.createElement('a');
  l.href = u; l.download = f.name;
  document.body.appendChild(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
