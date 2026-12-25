// Faz os mesmos pedidos de leitura ao ORBE do notebook e ao motor do celular e compara.  node compara.mjs <endereço> <pasta dos dados>
// Com CELULAR=http://127.0.0.1:47811 e CHAVE=…, compara com o aplicativo de verdade (adb forward).
import { createRequire } from 'node:module'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { isDeepStrictEqual } from 'node:util'; import { ponteNode } from './ponte-node.mjs';
const CEL = process.env.CELULAR, [end, dados] = process.argv.slice(2), M = createRequire(import.meta.url)('./motor-node.cjs'), P = ponteNode(dados, path.join(import.meta.dirname, '../../modelos')); M.ligaPonte(P); await M.prepara();
const ini = await fetch(end + '/', { redirect: 'manual' }), ck = (ini.headers.get('set-cookie') ?? '').split(';')[0], host = new URL(end).host, h = (b) => createHash('sha1').update(b).digest('hex');
// Empates de ordem não contam como diferença; o endereço de cada servidor vai escrito nas páginas
const ord = (t) => { const o = (x) => (Array.isArray(x) ? x.map(o).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'storage').sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, o(v)])) : x); return o(JSON.parse(t)); };
const end2 = (b) => (CEL && b.length < 3e6 && b.includes(CEL) ? Buffer.from(b.toString().replaceAll(CEL, end)) : b);
let ok = 0; const dif = [], tempo = [];
async function ve(c) {
  const a = await fetch(end + c, { headers: { cookie: ck } }), ab = Buffer.from(await a.arrayBuffer()), t = performance.now(), b = CEL ? await fetch(CEL + c, { headers: { cookie: 'orbe_session=' + process.env.CHAVE } }) : await M.atende('GET', end + c, { host }, new Uint8Array()), bb = end2(Buffer.from(await b.arrayBuffer())); tempo.push([performance.now() - t, c]);
  const js = (a.headers.get('content-type') ?? '').includes('json'); let igual = a.status === b.status && (js ? isDeepStrictEqual(ord(ab), ord(bb)) : h(ab) === h(bb));
  for (const k of ['content-type', 'content-security-policy', 'content-disposition', ...(CEL ? [] : ['etag']), 'cache-control']) if (!js && a.headers.get(k) !== b.headers.get(k)) igual = false;
  if (igual) ok++; else dif.push([c, a.status, b.status, ab.length, bb.length]);
  return js ? JSON.parse(ab) : ab;
}
const w = await ve('/api/workspace'); await ve('/api/export'); await ve('/api/discord/status'); await ve('/api/cartao/escutas');
for (const c of w.channels) {
  const b = `/api/channels/${c.id}`; const m = await ve(b + '/messages'); await ve(b + '/pins'); await ve(b + '/attachments');
  const l = m.messages ?? []; if (l.length) { await ve(`/api/messages/${l[0].id}/locate`); await ve(`${b}/messages?before=${l[0].id}`); await ve(`${b}/messages?around=${l[0].id}`); }
  if (c.kind === 'page') { await ve(b + '/page/view'); await ve(b + '/page/files'); await ve(b + '/page/state'); const s = await ve(b + '/page/state?lista=1'); for (const x of (s.history ?? []).slice(0, 15)) await ve(`${b}/page/state?versao=${x.id}`); }
}
for (const { path: p } of P.db.prepare('select path from files').all()) for (const q of ['', '?view=1', '?download=x.bin']) await ve('/api/files/' + p.split('/').map(encodeURIComponent).join('/') + q);
console.log('iguais', ok, 'diferentes', dif.length); dif.slice(0, 25).forEach((d) => console.log(' ', ...d)); tempo.sort((a, b) => b[0] - a[0]); console.log('mais lentos', tempo.slice(0, 4).map(([t, c]) => Math.round(t) + 'ms ' + c.slice(0, 80)));
P.fecha();
