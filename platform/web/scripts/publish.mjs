// Puts the built app where GitHub Pages serves it. Run after `npm run build`:  node scripts/publish.mjs
//   platform/       the sample version: made-up data, kept in each visitor's browser
//   platform/live/  the same app connected to the database
// The address and the publishable key are public by design; the database rules protect the data. Never put a secret key here.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';

const LIVE = { supabaseUrl: 'https://zqshghqlzyyxyajllizh.supabase.co', supabaseAnonKey: 'sb_publishable_xyP8_J7ZK6r3xy-hOAuKzg_hu_vfOfS' };

const at = (p) => new URL(p, import.meta.url);
for (const to of ['../../', '../../live/']) cpSync(at('../dist/'), at(to), { recursive: true });
const page = readFileSync(at('../dist/index.html'), 'utf8');
const start = page.indexOf('<script');
if (start < 0) throw new Error('No script found in dist/index.html');
writeFileSync(at('../../live/index.html'), `${page.slice(0, start)}<script>window.A360_CONFIG=${JSON.stringify(LIVE)}</script>\n  ${page.slice(start)}`);
