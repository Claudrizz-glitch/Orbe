import test from 'node:test'; import assert from 'node:assert/strict'; import * as fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { mexe, sincronizaPasta, idDe, venceLixeira, lixeira } from './pasta.mjs'; import { discoPasta } from './disco.mjs';
function par(arqs) {
  const l = ['a', 'b'].map((n) => { const r = fs.mkdtempSync(path.join(os.tmpdir(), `orbe-${n}-`)); for (const [p, c] of Object.entries(arqs)) { fs.mkdirSync(path.dirname(path.join(r, p)), { recursive: true }); fs.writeFileSync(path.join(r, p), c); } return r; });
  const ve = (r) => Object.fromEntries(fs.readdirSync(r, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.relative(r, path.join(d.parentPath, d.name)).replaceAll('\\', '/')).filter((p) => !p.startsWith('.')).sort().map((p) => [p, fs.readFileSync(path.join(r, p), 'utf8')]));
  const A = discoPasta(l[0]), B = discoPasta(l[1]); let marca;
  return { A, B, a: () => ve(l[0]), b: () => ve(l[1]), raiz: l, sync: async () => { const r = await sincronizaPasta(A, B, marca); marca = r.marca; return r; }, fim: () => l.forEach((x) => fs.rmSync(x, { recursive: true, force: true })) };
}
const BASE = { 'Mp3/uma.mp3': 'um', "Mp3/d'água é 🎵.mp3": 'dois', 'Fotos/x/1.jpg': 'foto1', 'Fotos/x/2.jpg': 'foto2', 'solto.pdf': 'pdf' };
const caso = (n, f) => test(n, async () => { const p = par(BASE); try { await f(p); } finally { p.fim(); } });

caso('renomear, mover, criar e excluir chegam ao outro lado; repetir não faz nada', async (p) => {
  const r = await mexe(p.A, { acao: 'renomeia', p: 'Mp3/uma.mp3', nome: 'Outra.mp3' });
  assert.equal(r.ids[await idDe('Mp3/uma.mp3')], await idDe('Mp3/Outra.mp3'));
  await mexe(p.A, { acao: 'cria', em: '', nome: 'Nova' }); await mexe(p.A, { acao: 'move', itens: ['Fotos/x', 'solto.pdf'], para: 'Nova' }); await mexe(p.B, { acao: 'exclui', itens: ["Mp3/d'água é 🎵.mp3"] });
  const s = await p.sync(); assert.deepEqual(s.avisos, []); assert.deepEqual(p.a(), p.b());
  assert.deepEqual(Object.keys(p.a()), ['Mp3/Outra.mp3', 'Nova/solto.pdf', 'Nova/x/1.jpg', 'Nova/x/2.jpg']);
  const d = await p.sync(); assert.equal(d.feitosA + d.feitosB, 0);
  // o excluído está na lixeira dos dois e volta nos dois
  const [i] = await lixeira(p.A); await mexe(p.A, { acao: 'restaura', ks: [i.k] }); await p.sync(); assert.deepEqual(p.a(), p.b()); assert.equal(p.b()["Mp3/d'água é 🎵.mp3"], 'dois');
});
caso('excluir pasta: o que só o outro tem fica; volta inteira', async (p) => {
  fs.writeFileSync(path.join(p.raiz[1], 'Fotos/x/só aqui.jpg'), 'extra'); fs.writeFileSync(path.join(p.raiz[1], 'Fotos/x/2.jpg'), 'editada aqui');
  await mexe(p.A, { acao: 'exclui', itens: ['Fotos'] }); const s = await p.sync();
  assert.equal(p.a()['Fotos/x/1.jpg'], undefined); assert.equal(p.b()['Fotos/x/1.jpg'], undefined); assert.equal(p.b()['Fotos/x/só aqui.jpg'], 'extra'); assert.equal(p.b()['Fotos/x/2.jpg'], 'editada aqui'); assert.equal(s.avisos.length, 1);
  const [i] = await lixeira(p.A); await mexe(p.A, { acao: 'restaura', ks: [i.k] }); await p.sync(); assert.equal(p.a()['Fotos/x/2.jpg'], 'foto2'); assert.equal(p.b()['Fotos/x/1.jpg'], 'foto1'); assert.equal(p.b()['Fotos/x/2.jpg'], 'editada aqui');
});
caso('mesmo arquivo com dois nomes novos: nenhum se perde', async (p) => {
  await mexe(p.A, { acao: 'renomeia', p: 'solto.pdf', nome: 'um.pdf' }); await mexe(p.B, { acao: 'renomeia', p: 'solto.pdf', nome: 'dois.pdf' });
  const s = await p.sync(); assert.equal(p.a()['um.pdf'], 'pdf'); assert.equal(p.b()['dois.pdf'], 'pdf'); assert.deepEqual(s.livres.sort(), ['dois.pdf', 'um.pdf']);
});
caso('só maiúsculas, destino ocupado e nomes proibidos', async (p) => {
  await mexe(p.A, { acao: 'renomeia', p: 'Mp3/uma.mp3', nome: 'UMA.mp3' }); assert.ok('Mp3/UMA.mp3' in p.a());
  await p.sync(); assert.ok('Mp3/UMA.mp3' in p.b());
  await assert.rejects(mexe(p.A, { acao: 'renomeia', p: 'Fotos/x/1.jpg', nome: '2.jpg' }), /já existe/); assert.equal(p.a()['Fotos/x/2.jpg'], 'foto2');
  await assert.rejects(mexe(p.A, { acao: 'move', itens: ['Fotos'], para: 'Fotos/x' }), /dentro dela/);
  for (const nome of ['', 'a/b', 'a:b', '.oculto', 'con', 'fim.']) await assert.rejects(mexe(p.A, { acao: 'renomeia', p: 'solto.pdf', nome }));
  for (const c of ['../fora', '.lixeira', 'C:/x', 'a//b', 'Mp3/../..', '']) await assert.rejects(mexe(p.A, { acao: 'exclui', itens: [c] }));
});
caso('lixeira vence em 30 dias, e não antes', async (p) => {
  await mexe(p.A, { acao: 'exclui', itens: ['solto.pdf'] }); assert.equal(await venceLixeira(p.A, Date.now() + 29 * 864e5), 0); assert.equal(await venceLixeira(p.A, Date.now() + 31 * 864e5), 1); assert.equal((await lixeira(p.A)).length, 0);
});
caso('diário cortado ou com caminho de fora não estraga nada', async (p) => {
  await mexe(p.A, { acao: 'cria', nome: 'ok' }); fs.appendFileSync(path.join(p.raiz[0], '.orbe/diario.jsonl'), '{"id":"x","acao":"move","de":"solto.pdf","para":"../../fora.pdf"}\n{"id":"y","acao":"excl');
  const s = await p.sync(); assert.equal(s.avisos.length, 1); assert.equal(p.b()['solto.pdf'], 'pdf');
});
