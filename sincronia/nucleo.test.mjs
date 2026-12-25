// npm run test:sync
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { abre, criaCopia, limpaLixeira, novaChave, sincroniza } from './nucleo.mjs';

const novo = async (t, ...nomes) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orbe-sync-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const r = [];
  for (const n of nomes) { const p = path.join(base, n); await fs.mkdir(p); await criaCopia(p, n); r.push(p); }
  return r;
};
const poe = async (r, rel, txt, em) => { const p = path.join(r, rel); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, txt); if (em) await fs.utimes(p, new Date(em), new Date(em)); };
const tira = (r, rel) => fs.rm(path.join(r, rel));
async function ve(r, dentro = '') {
  const o = {};
  for (const d of await fs.readdir(path.join(r, dentro), { withFileTypes: true })) {
    const p = dentro ? `${dentro}/${d.name}` : d.name;
    if (d.name === '.orbe-sync') continue;
    if (d.isDirectory()) Object.assign(o, await ve(r, p)); else o[p] = await fs.readFile(path.join(r, p), 'utf8');
  }
  return Object.fromEntries(Object.entries(o).sort());
}
const lixeira = async (r) => Object.values(await ve(path.join(r, '.orbe-sync', 'lixeira')).catch(() => ({})));
const iguais = async (a, b) => { const x = await ve(a); assert.deepEqual(x, await ve(b)); return x; };
const quieto = async (a, b) => { const r = await sincroniza(a, b); assert.deepEqual(r.lados.map((l) => l.recebe + l.exclui + l.move), [0, 0]); assert.equal(r.conflitos.length, 0); };

test('coisas diferentes nos dois lados se juntam', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'Música/álbum ção/1.mp3', 'um'); await poe(b, 'Fotos/2.jpg', 'dois'); await poe(a, 'vazio.txt', '');
  await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { 'Fotos/2.jpg': 'dois', 'Música/álbum ção/1.mp3': 'um', 'vazio.txt': '' });
  await quieto(a, b);
});

test('edição passa para o outro lado e a versão antiga fica na lixeira', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'nota.txt', 'v1'); await sincroniza(a, b);
  await poe(b, 'nota.txt', 'versão 2'); await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { 'nota.txt': 'versão 2' });
  assert.deepEqual(await lixeira(a), ['v1']);
});

test('mudou nos dois: ficam os dois, o mais recente com o nome', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'nota.txt', 'v1', '2026-01-01'); await sincroniza(a, b);
  await poe(a, 'nota.txt', 'do pc', '2026-02-02'); await poe(b, 'nota.txt', 'do celular', '2026-02-01');
  const r = await sincroniza(a, b);
  assert.equal(r.conflitos.length, 1);
  const x = await iguais(a, b);
  assert.equal(x['nota.txt'], 'do pc');
  assert.match(Object.keys(x).find((k) => x[k] === 'do celular'), /^nota \(versão de Celular, 2026-02-01 .*\)\.txt$/);
  await quieto(a, b);
});

test('edição vence exclusão, nos dois sentidos', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'x', '1'); await poe(a, 'y', '1'); await poe(a, 'z', '1'); await sincroniza(a, b);
  await tira(a, 'x'); await poe(b, 'x', 'editado'); await poe(a, 'y', 'editado'); await tira(b, 'y');
  await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { x: 'editado', y: 'editado', z: '1' });
});

test('exclusão vai para a lixeira do outro lado e sai depois de 30 dias', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'x', 'conteúdo'); await poe(a, 'y', '1'); await poe(a, 'z', '1'); await sincroniza(a, b);
  await tira(a, 'x'); await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { y: '1', z: '1' });
  const c = await abre(b);
  await limpaLixeira(c, Date.now() + 29 * 864e5); assert.deepEqual(await lixeira(b), ['conteúdo']);
  await limpaLixeira(c, Date.now() + 33 * 864e5); assert.deepEqual(await lixeira(b), []);
});

test('cartão ausente ou trocado não vira exclusão', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'x', '1'); await sincroniza(a, b);
  await fs.rename(b, b + '-fora');
  await assert.rejects(sincroniza(a, b), { codigo: 'ausente' });
  await fs.mkdir(b); // ponto de montagem vazio
  await assert.rejects(sincroniza(a, b), { codigo: 'ausente' });
  assert.deepEqual(await ve(a), { x: '1' });
});

test('exclusão em massa para e pergunta; dá para confirmar ou restaurar', async (t) => {
  for (const escolha of ['confirma', 'restaura']) {
    const [a, b] = await novo(t, 'PC' + escolha, 'Cel' + escolha);
    for (let i = 0; i < 40; i++) await poe(a, `f/${i}`, 'c' + i);
    await poe(a, 'fica', '1'); await sincroniza(a, b);
    await fs.rm(path.join(a, 'f'), { recursive: true });
    await assert.rejects(sincroniza(a, b), (e) => e.codigo === 'exclusao-em-massa' && e.arquivos.length === 40);
    assert.equal(Object.keys(await ve(b)).length, 41);
    await sincroniza(a, b, { exclusoes: escolha });
    assert.equal(Object.keys(await iguais(a, b)).length, escolha === 'confirma' ? 1 : 41);
  }
});

test('mover uma pasta inteira não é exclusão em massa', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  for (let i = 0; i < 40; i++) await poe(a, `f/${i}`, 'c' + i);
  await sincroniza(a, b);
  await fs.rename(path.join(a, 'f'), path.join(a, 'outra'));
  const r = await sincroniza(a, b);
  assert.deepEqual(r.lados[1], { copia: 'Celular', recebe: 0, bytes: 0, exclui: 0, move: 40 });
  assert.deepEqual(await lixeira(b), []); // não ocupa espaço em dobro
  assert.equal(Object.keys(await iguais(a, b)).filter((k) => k.startsWith('outra/')).length, 40);
});

test('primeiro encontro: mesmo conteúdo não duplica, mesmo com outro nome', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'igual.mp3', 'som'); await poe(b, 'igual.mp3', 'som');
  await poe(a, 'Canção.mp3', 'música'); await poe(b, 'Can__o.mp3', 'música');
  await poe(a, 'dif.txt', 'aa', '2026-01-02'); await poe(b, 'dif.txt', 'bb', '2026-01-01');
  const r = await sincroniza(a, b);
  assert.deepEqual(r.renomes, [{ de: 'Can__o.mp3', para: 'Canção.mp3' }]);
  const x = await iguais(a, b);
  assert.equal(Object.keys(x).length, 4);
  assert.equal(x['dif.txt'], 'aa');
  await quieto(a, b);
});

test('trocar só maiúsculas do nome', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'Pasta/foto.jpg', '1'); await sincroniza(a, b);
  await fs.rename(path.join(a, 'Pasta/foto.jpg'), path.join(a, 'Pasta/FOTO.jpg'));
  await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { 'Pasta/FOTO.jpg': '1' });
  await quieto(a, b);
});

test('pendrive leva de um para o outro, inclusive exclusões', async (t) => {
  const [a, b, p] = await novo(t, 'PC', 'Celular', 'Pendrive');
  await poe(a, 'x', '1'); await poe(b, 'y', '2'); await poe(a, 'w', '3');
  await sincroniza(a, p); await sincroniza(p, b); await sincroniza(a, p);
  assert.deepEqual(await iguais(a, b), { w: '3', x: '1', y: '2' });
  await tira(b, 'x'); await sincroniza(b, p); await sincroniza(p, a);
  assert.deepEqual(await iguais(a, b), { w: '3', y: '2' });
  await quieto(a, b);
});

test('simulação não altera arquivos', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'x', '1');
  const r = await sincroniza(a, b, { simula: true });
  assert.equal(r.lados[1].recebe, 1); assert.deepEqual(await ve(b), {});
});

test('arquivo alterado no meio da sincronização não é sobrescrito', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular');
  await poe(a, 'x', '1'); await sincroniza(a, b);
  await poe(a, 'x', 'novo');
  const r = await sincroniza(a, b, { antesDoPasso: () => poe(b, 'x', 'escrito agora') });
  assert.equal(r.falhas.length, 1); assert.equal((await ve(b)).x, 'escrito agora');
  await sincroniza(a, b);
  assert.deepEqual(Object.values(await iguais(a, b)).sort(), ['escrito agora', 'novo']);
});

test('pasta copiada à mão precisa de chave própria', async (t) => {
  const [a] = await novo(t, 'PC'); const b = a + '-2';
  await poe(a, 'x', '1'); await fs.cp(a, b, { recursive: true });
  await assert.rejects(sincroniza(a, b), { codigo: 'mesma-chave' });
  await novaChave(b, 'Pendrive'); await sincroniza(a, b);
  assert.deepEqual(await iguais(a, b), { x: '1' });
});

test('duas sincronizações ao mesmo tempo: a segunda espera', async (t) => {
  const [a, b] = await novo(t, 'PC', 'Celular'); await poe(a, 'x', '1');
  let erro; await sincroniza(a, b, { antesDoPasso: async () => { erro ??= await sincroniza(a, b).catch((e) => e.codigo); } });
  assert.equal(erro, 'ocupada'); await iguais(a, b);
});

// Uso aleatório em 3 cópias, com quedas no meio. A cada sincronização, nenhum conteúdo pode desaparecer.
const RODADAS = Number(process.env.RODADAS || 25);
test(`uso aleatório com quedas (${RODADAS} rodadas)`, { timeout: Infinity }, async (t) => {
  for (let semente = 1; semente <= RODADAS; semente++) {
    let s = semente * 7919; const rnd = (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
    const c = await novo(t, 'A', 'B', 'C'); let serie = 0;
    const nomes = ['a.txt', 'A.txt', 'b.txt', 'p/a.txt', 'p/c', 'q/r/d.bin', 'é.txt'];
    const guarda = async (x, y) => new Set([...Object.values(await ve(x)), ...Object.values(await ve(y)), ...await lixeira(x), ...await lixeira(y)]);
    for (let passo = 0; passo < 30; passo++) {
      const r = c[rnd(3)], atuais = Object.keys(await ve(r)), qual = atuais[rnd(atuais.length || 1)];
      const op = rnd(10);
      if (op < 4) await poe(r, nomes[rnd(nomes.length)], rnd(4) ? `c${++serie}` : 'repetido');
      else if (op < 5 && qual) await tira(r, qual);
      else if (op < 6 && qual) { const d = path.join(r, `mov${rnd(4)}`); if (!(await fs.stat(d).catch(() => 0))) await fs.rename(path.join(r, qual), d); }
      else {
        const i = rnd(3), x = c[i], y = c[(i + 1 + rnd(2)) % 3], antes = await guarda(x, y), quando = rnd(3) ? 0 : 1 + rnd(4);
        let caiu = false;
        await sincroniza(x, y, { exclusoes: 'confirma', antesDoPasso: (n) => { if (n === quando) throw Object.assign(new Error('queda'), { queda: 1 }); } }).catch((e) => { if (!e.queda) throw e; caiu = true; });
        const depois = await guarda(x, y);
        for (const v of antes) assert.ok(depois.has(v), `semente ${semente}: sumiu ${v}`);
        if (!caiu) await iguais(x, y);
      }
    }
    for (const [i, j] of [[0, 1], [1, 2], [2, 0], [0, 1]]) { const r = await sincroniza(c[i], c[j], { exclusoes: 'confirma' }); assert.deepEqual(r.falhas, [], `semente ${semente}`); }
    await iguais(c[0], c[1]); await iguais(c[1], c[2]);
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) await quieto(c[i], c[j]);
    await fs.rm(path.dirname(c[0]), { recursive: true, force: true });
  }
});
