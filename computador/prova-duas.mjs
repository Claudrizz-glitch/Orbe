// Duas pastas ORBE de TESTE ligadas neste computador: muda coisas nas duas, sincroniza e confere que ficaram iguais.
//   node computador/prova-duas.mjs <pasta ORBE A> <pasta ORBE B>     Grava nas duas: nunca use com a pasta de verdade.
import { createHash } from 'node:crypto'; import * as fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { isDeepStrictEqual } from 'node:util';
import { ladoCelular } from '../sincronia/lados.mjs'; import { sincronizaDados } from '../sincronia/juntar.mjs';
const fichas = process.argv.slice(2, 4).map((d) => JSON.parse(fs.readFileSync(path.join(os.homedir(), '.orbe', createHash('sha256').update(path.resolve(d).toLowerCase()).digest('hex').slice(0, 16) + '.json'), 'utf8')));
const L = await Promise.all(fichas.map(async (f, i) => {
  const e = `http://127.0.0.1:${f.porta}`, ck = (await fetch(e)).headers.get('set-cookie').split(';')[0];
  const pede = async (method, c, body) => { const r = await fetch(e + c, { method, body, headers: { 'x-sincronia': f.sincronia } }); return { status: r.status, corpo: Buffer.from(await r.arrayBuffer()) }; };
  const api = async (method, c, b) => { const r = await fetch(e + c, { method, headers: { cookie: ck, origin: e, 'content-type': 'application/json' }, body: b && (Buffer.isBuffer(b) ? b : JSON.stringify(b)) }); if (!r.ok) throw new Error(`${method} ${c}: ${r.status} ${await r.text()}`); return r.json(); };
  return { lado: ladoCelular(pede, 'AB'[i]), api };
}));
const [A, B] = L, pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'orbe-prova-')), sinc = () => sincronizaDados(A.lado, B.lado, { pasta, confirma: true, diz: (t) => console.log('  ', t) });
const estado = async (l) => { const e = await l.lado.estado(); e.t.settings = e.t.settings.filter((s) => !s.key.startsWith('sincronia.')); const o = (x) => x.map((y) => JSON.stringify(y, Object.keys(y).filter((k) => k !== 'updated_at' /* hora em que cada aparelho gravou */).sort())).sort(); return { ...Object.fromEntries(Object.entries(e.t).map(([k, v]) => [k, o(v)])), files: o(e.files) }; };
const confere = async (m) => { const [a, b] = [await estado(A), await estado(B)], d = Object.keys(a).filter((k) => !isDeepStrictEqual(a[k], b[k])); console.log(d.length ? 'DIFERENTE' : 'iguais', m, d.join(',')); if (d.length) { process.exitCode = 1; for (const k of d) { const f = (p, q) => p.filter((z) => !q.includes(z)).slice(0, 2).map((z) => z.slice(0, 900)); console.log('  A', f(a[k], b[k]), '\n  B', f(b[k], a[k])); } } return a; };
const id = (j) => j.id ?? Object.values(j).find((x) => x?.id)?.id;
try {
  await sinc(); await confere('depois do primeiro encontro');
  const w = await A.api('GET', '/api/workspace'), dono = w.identities.find((x) => x.is_owner).id, canal = w.channels.find((c) => c.kind === 'chat').id, msg = async (l, t) => id(await l.api('POST', `/api/channels/${canal}/messages`, { content: t, identity_id: dono }));
  const m1 = await msg(A, 'prova A'), m2 = await msg(B, 'prova B'), dado = Buffer.from('arquivo de prova '.repeat(5000));
  await A.api('POST', `/api/messages/${m1}/attachments?upload=${crypto.randomUUID()}&name=prova.txt&type=text/plain&size=${dado.length}&part=0&parts=1`, dado);
  await sinc(); const e = await confere('mensagem nova em cada um e um anexo'); console.log('  as duas chegaram:', [m1, m2].every((x) => e.messages.some((l) => l.includes(x))));
  const an = JSON.parse(e.attachments.find((x) => x.includes(m1))); const [x, y] = [await A.lado.leArquivo(an.storage_path), await B.lado.leArquivo(an.storage_path)]; console.log('  anexo igual nos dois:', x.equals(y) && y.equals(dado));
  await A.api('PATCH', '/api/messages/' + m2, { content: 'editada em A' }); await new Promise((r) => setTimeout(r, 1200)); await B.api('PATCH', '/api/messages/' + m2, { content: 'editada depois em B' }); await B.api('DELETE', '/api/messages/' + m1);
  await sinc(); const f = await confere('mesma mensagem editada nos dois e outra apagada'); console.log('  vale a mais recente:', f.messages.some((l) => l.includes(m2) && l.includes('editada depois em B')), '| apagada nos dois:', !f.messages.some((l) => l.includes(`"id":"${m1}"`)));
  await A.api('DELETE', '/api/messages/' + m2); await sinc(); await confere('limpeza');
} finally { fs.rmSync(pasta, { recursive: true, force: true }); }
