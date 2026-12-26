// Faz os mesmos pedidos de leitura a dois ORBEs ligados neste computador e compara tudo.  node compara.mjs <endereço A> <endereço B>
import { createHash } from 'node:crypto'; import { isDeepStrictEqual } from 'node:util'; import http from 'node:http';
const [A, B] = process.argv.slice(2), dif = [], conta = {}, tempo = { A: 0, B: 0 };
const ck = {}; for (const e of [A, B]) ck[e] = ((await fetch(e + '/', { redirect: 'manual' })).headers.get('set-cookie') ?? '').split(';')[0];
const agente = new http.Agent({ keepAlive: true, maxSockets: 8 });
/** Texto inteiro na memória; arquivo grande só o resumo do conteúdo. */
const pede = (e, c, cab = {}) => new Promise((ok, ruim) => { const r = http.get(e + c, { agent: agente, headers: { cookie: ck[e], ...cab } }, (s) => { const js = (s.headers['content-type'] ?? '').includes('json') && !c.startsWith('/api/files') && !c.startsWith('/api/cartao/arquivo'), pag = c.endsWith('/page/view'), h = createHash('sha1'), p = []; let n = 0; s.on('data', (d) => { n += d.length; if (!pag) h.update(d); if (js || pag) p.push(d); }); s.on('end', () => { if (pag) h.update(Buffer.concat(p).toString().replaceAll(e, '<orbe>')); ok({ s: s.statusCode, h: s.headers, n, d: h.digest('hex'), t: js ? Buffer.concat(p).toString().replaceAll(e, '<orbe>') : null }); }); s.on('error', ruim); }); r.on('error', ruim); });
const ord = (t) => { const o = (x) => (Array.isArray(x) ? x.map(o).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'storage').sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, o(v)])) : x); return o(JSON.parse(t)); };
async function ve(grupo, c, cab, soOnde) {
  let t = performance.now(); const a = await pede(A, c, cab); tempo.A += performance.now() - t; t = performance.now(); const b = await pede(B, c, cab); tempo.B += performance.now() - t;
  let igual = a.s === b.s && (a.t !== null && b.t !== null ? isDeepStrictEqual(ord(a.t), ord(b.t)) : a.d === b.d);
  if (a.t === null) for (const k of ['content-type', 'content-security-policy', 'content-disposition', 'content-range', 'cache-control', 'x-content-type-options', 'x-frame-options']) if (a.h[k] !== b.h[k]) { igual = false; soOnde = k + ': ' + a.h[k] + ' / ' + b.h[k]; }
  const g = (conta[grupo] ??= [0, 0]); g[igual ? 0 : 1]++; if (!igual) dif.push([c.slice(0, 120), a.s, b.s, a.n, b.n, soOnde ?? '']);
  return a.t === null ? null : JSON.parse(a.t);
}
async function lote(l, f, n = 6) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < l.length) await f(l[i++]); })); }
const w = await ve('geral', '/api/workspace'); for (const c of ['/api/export', '/api/discord/status', '/api/cartao/escutas', '/api/cartao/permitir', '/api/identities', '/api/copia']) await ve('geral', c);
const arq = new Set();
for (const c of w.channels) {
  const b = `/api/channels/${c.id}`, m = await ve('conversas', b + '/messages'); await ve('conversas', b + '/pins');
  await ve('conversas', b + '/attachments');
  const l = m.messages ?? []; if (l.length) { await ve('conversas', `/api/messages/${l[0].id}/locate`); await ve('conversas', `${b}/messages?before=${l[0].id}`); await ve('conversas', `${b}/messages?around=${l[0].id}`); }
  if (c.kind === 'page') { await ve('páginas', b + '/page/view'); await ve('páginas', b + '/page/files'); await ve('páginas', b + '/page/state'); const s = await ve('páginas', b + '/page/state?lista=1'); for (const x of s.history ?? []) await ve('versões de página', `${b}/page/state?versao=${x.id}`); }
}
const caminhos = JSON.parse(await (async () => { const { readFileSync } = await import('node:fs'); return process.env.CAMINHOS ? readFileSync(process.env.CAMINHOS, 'utf8') : '[]'; })());
await lote(caminhos, async (p) => { for (const q of ['', '?view=1', '?download=x.bin']) await ve('anexos', '/api/files/' + p.split('/').map(encodeURIComponent).join('/') + q); });
// A pasta pessoal: a lista e o conteúdo de cada arquivo ("sm" só diz se a miniatura já foi feita)
const tira = (t) => { const j = JSON.parse(t); return { pastas: [...j.pastas].sort(), canais: j.canais, itens: j.itens.map(({ sm: _s, ...x }) => x).sort((a, b) => (a.id < b.id ? -1 : 1)) }; };
const ca = tira((await pede(A, '/api/cartao')).t), cb = tira((await pede(B, '/api/cartao')).t); (conta['lista de arquivos pessoais'] = [0, 0])[isDeepStrictEqual(ca, cb) ? 0 : 1]++;
if (!isDeepStrictEqual(ca, cb)) { const m = new Map(cb.itens.map((x) => [x.id, x])); const d = ca.itens.filter((x) => !isDeepStrictEqual(x, m.get(x.id))); console.log('lista:', ca.itens.length, cb.itens.length, 'diferentes', d.length, d.slice(0, 3).map((x) => Object.keys(x).filter((k) => x[k] !== m.get(x.id)?.[k]))); }
if (!process.argv.includes('--sem-pessoal')) await lote(ca.itens, async (x) => { await ve('arquivos pessoais', '/api/cartao/arquivo/' + x.id); await ve('partes de arquivo', '/api/cartao/arquivo/' + x.id, { range: 'bytes=5-2000' }, 'parte'); if (x.tp === 'foto' || x.tp === 'audio') await ve('miniaturas', '/api/cartao/mini/' + x.id); });
console.log('[iguais, diferentes]', conta); dif.slice(0, 25).forEach((d) => console.log(' ', ...d)); console.log('tempo total', Object.entries(tempo).map(([k, v]) => k + ' ' + Math.round(v / 1000) + 's').join(' | ')); process.exit(dif.length ? 1 : 0);
