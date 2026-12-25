import test from 'node:test';
import assert from 'node:assert/strict';
import { junta, juntaPagina, juntaValor } from './dados.mjs';

const T0 = '2026-01-01T00:00:00.000Z', T1 = '2026-01-02T00:00:00.000Z', T2 = '2026-01-03T00:00:00.000Z';
const mens = (id, canal, content, mais = {}) => ({ id, channel_id: canal, identity_id: null, reply_to_id: null, content, content_format: 'markdown', display_at: T0, position: 1, pinned_at: null, edited_at: null, source_ref: null, extra: {}, created_at: T0, updated_at: T0, ...mais });
const canal = (id, mais = {}) => ({ id, space_id: 's', category_id: null, name: id, icon: null, color: null, topic: null, sort_mode: 'manual', position: 0, kind: 'chat', page_path: null, created_at: T0, updated_at: T0, ...mais });
const cat = (id, mais = {}) => ({ id, space_id: 's', name: id, icon: null, color: null, collapsed: false, position: 0, parent_id: null, created_at: T0, updated_at: T0, ...mais });
const anexo = (id, m, mais = {}) => ({ id, message_id: m, storage_path: 'attachments/' + id, file_name: id, mime_type: 'x/y', size_bytes: 1, width: null, height: null, position: 0, created_at: T0, ...mais });
const espaco = (id) => ({ id, name: id, icon: null, icon_path: null, color: null, appearance: {}, position: 0, created_at: T0, updated_at: T0 });
const arq = (p) => ({ path: p, content_type: 'x/y', size_bytes: 1, created_at: T0 });
function mundo() {
  return { identities: [{ id: 'eu', name: 'Eu', avatar_path: null, description: null, color: null, is_owner: true, position: 0, created_at: T0, updated_at: T0 }], spaces: [espaco('s')], categories: [cat('k')],
    channels: [canal('log', { sort_mode: 'chronological' }), canal('c'), canal('d'), canal('p', { kind: 'page', page_path: 'pages/p/0.html' })], messages: [mens('m1', 'c', 'um'), mens('m2', 'c', 'dois', { position: 2 }), mens('m3', 'd', 'três')],
    attachments: [anexo('a1', 'm1')], settings: [{ key: 'log.channel_id', value: { id: 'log' }, updated_at: T0 }], page_history: [{ id: 'h0', channel_id: 'p', at: T0 }], import_map: [], import_jobs: [], escutas: [] };
}
const DADOS = { h0: { nota: 'x', lista: JSON.stringify([{ id: 'a', t: 1 }, { id: 'b', t: 1 }]) } };
const lado = (nome, t, dados = {}, files = [arq('attachments/a1'), arq('pages/p/0.html')]) => ({ nome, t, files, itens: async (ids) => new Map(ids.map((i) => [i, { items: { ...DADOS, ...dados }[i], changes: [] }])) });
const base = () => ({ t: mundo(), paginas: { p: DADOS.h0 }, files: [arq('attachments/a1'), arq('pages/p/0.html')] });
const acha = (r, t, id) => r.final.t[t].find((x) => x.id === id);
const total = (o) => Object.values(o).flatMap((x) => Object.values(x)).flat().length;
/** Aplica o resultado num lado, para conferir que os dois terminam iguais. */
function depois(t, o) {
  const r = structuredClone(t);
  for (const [n, l] of Object.entries(r)) { const k = n === 'settings' ? 'key' : 'id'; r[n] = l.filter((x) => !o.apaga[n].some((y) => y[k] === x[k])).map((x) => ({ ...x, ...o.muda[n].find((m) => m.k[k] === x[k])?.campos })).concat(o.insere[n]).map(({ updated_at, items, changes, ...x }) => x).sort((a, b) => (a[k] < b[k] ? -1 : 1)); }
  return r;
}
async function roda(ma, mb, op = {}, b = base()) {
  const a = mundo(), c = mundo(), da = {}, dc = {}; ma?.(a, da); mb?.(c, dc);
  const r = await junta(b, lado('Notebook', a, da, op.fa), lado('Celular', c, dc, op.fb), { agora: new Date(T2), ...op });
  assert.deepEqual(depois(a, r.paraA), depois(c, r.paraB), 'os dois lados terminam iguais');
  for (const m of r.final.t.messages) assert.ok(acha(r, 'channels', m.channel_id)); for (const x of r.final.t.attachments) assert.ok(acha(r, 'messages', x.message_id));
  return r;
}

test('nada mudou: nada a fazer', async () => { const r = await roda(); assert.equal(total(r.paraA) + total(r.paraB), 0); });
test('mensagens novas dos dois lados se juntam', async () => {
  const r = await roda((a) => a.messages.push(mens('n1', 'c', 'do notebook')), (c) => c.messages.push(mens('n2', 'c', 'do celular')));
  assert.equal(r.paraB.insere.messages[0].id, 'n1'); assert.equal(r.paraA.insere.messages[0].id, 'n2');
});
test('campos diferentes da mesma mensagem se juntam sem disputa', async () => {
  const r = await roda((a) => Object.assign(a.messages[0], { content: 'novo', edited_at: T1, updated_at: T1 }), (c) => Object.assign(c.messages[0], { pinned_at: T2, updated_at: T2 }));
  assert.equal(acha(r, 'messages', 'm1').content, 'novo'); assert.equal(acha(r, 'messages', 'm1').pinned_at, T2); assert.equal(r.conflitos.length, 0);
});
test('mesmo texto nos dois: vale o mais recente e o outro vai para o #log', async () => {
  const r = await roda((a) => Object.assign(a.messages[0], { content: 'A', edited_at: T1, updated_at: T2 }), (c) => Object.assign(c.messages[0], { content: 'B', edited_at: T2, updated_at: T2 }));
  assert.equal(acha(r, 'messages', 'm1').content, 'B'); const l = r.final.t.messages.find((m) => m.extra?.log?.event === 'sync.conflict'); assert.equal(l.extra.log.lost.content, 'A'); assert.equal(l.channel_id, 'log');
});
test('relógio atrasado do celular é corrigido', async () => {
  const r = await roda((a) => Object.assign(a.messages[0], { content: 'A', edited_at: T1, updated_at: T1 }), (c) => Object.assign(c.messages[0], { content: 'B', edited_at: T0, updated_at: T0 }), { desvio: 2 * 864e5 });
  assert.equal(acha(r, 'messages', 'm1').content, 'B');
});
test('exclusão passa para o outro; o anexo guardado no #log também', async () => {
  const r = await roda((a) => { a.messages.shift(); a.messages.push(mens('l1', 'log', '')); a.attachments[0].message_id = 'l1'; });
  assert.deepEqual(r.paraB.apaga.messages.map((m) => m.id), ['m1']); assert.equal(acha(r, 'attachments', 'a1').message_id, 'l1');
});
test('um exclui e o outro edita: a edição vence e o anexo volta', async () => {
  const r = await roda((a) => { a.messages.shift(); a.messages.push(mens('l1', 'log', '')); a.attachments[0].message_id = 'l1'; }, (c) => Object.assign(c.messages[0], { content: 'editada', edited_at: T1, updated_at: T1 }));
  assert.equal(acha(r, 'messages', 'm1').content, 'editada'); assert.equal(acha(r, 'attachments', 'a1').message_id, 'm1');
});
test('só reordenar não impede a exclusão', async () => { const r = await roda((a) => a.messages.pop(), (c) => { c.messages[2].position = 9; c.messages[2].updated_at = T1; }); assert.ok(!acha(r, 'messages', 'm3')); });
test('canal excluído num lado com mensagem nova no outro volta inteiro', async () => {
  const r = await roda((a) => { a.channels = a.channels.filter((x) => x.id !== 'c'); a.messages = a.messages.filter((m) => m.channel_id !== 'c'); a.attachments = []; }, (c) => c.messages.push(mens('n', 'c', 'nova')));
  assert.deepEqual(r.paraA.insere.messages.map((m) => m.id).sort(), ['m1', 'm2', 'n']); assert.ok(acha(r, 'attachments', 'a1'));
});
test('categoria excluída solta os canais; mover para outra categoria vence', async () => {
  const b = base(); b.t.channels[1].category_id = 'k'; b.t.categories.push(cat('k2'));
  const p = (t) => { t.channels[1].category_id = 'k'; t.categories.push(cat('k2')); };
  let r = await roda((a) => { p(a); a.categories.shift(); a.channels[1].category_id = null; a.channels[1].updated_at = T2; }, (c) => { p(c); c.channels[1].category_id = 'k2'; c.channels[1].updated_at = T1; }, {}, b);
  assert.equal(acha(r, 'channels', 'c').category_id, 'k2');
  r = await roda((a) => { p(a); a.categories.shift(); a.channels[1].category_id = null; }, p, {}, b); assert.equal(acha(r, 'channels', 'c').category_id, null);
});
test('categorias que formariam uma volta', async () => {
  const b = base(); b.t.categories.push(cat('k2')); const p = (t) => t.categories.push(cat('k2'));
  const r = await roda((a) => { p(a); a.categories[0].parent_id = 'k2'; }, (c) => { p(c); c.categories[1].parent_id = 'k'; }, {}, b);
  assert.equal(r.final.t.categories.filter((c) => c.parent_id).length, 1);
});
test('os dois excluem a mesma mensagem: um anexo só no #log', async () => {
  const f = (id) => (t) => { t.messages.shift(); t.messages.push(mens(id, 'log', '')); t.attachments[0].message_id = id; };
  const r = await roda(f('l1'), f('l2')); assert.equal(r.final.t.attachments.length, 1); assert.ok(acha(r, 'messages', 'l1') && acha(r, 'messages', 'l2'));
});
test('mover de canal num lado e editar o texto no outro', async () => {
  const r = await roda((a) => Object.assign(a.messages[0], { channel_id: 'd', position: 7, updated_at: T1 }), (c) => Object.assign(c.messages[0], { content: 'x', edited_at: T2, position: 3, updated_at: T2 }));
  const m = acha(r, 'messages', 'm1'); assert.equal(m.channel_id, 'd'); assert.equal(m.position, 7); assert.equal(m.content, 'x');
});
test('página: itens diferentes se juntam numa versão nova', async () => {
  const L = (l) => JSON.stringify(l);
  const r = await roda((a, d) => { a.page_history.push({ id: 'h1', channel_id: 'p', at: T1 }); d.h1 = { nota: 'x', lista: L([{ id: 'a', t: 2 }, { id: 'b', t: 1 }, { id: 'c', t: 1 }]) }; }, (c, d) => { c.page_history.push({ id: 'h2', channel_id: 'p', at: T2 }); d.h2 = { nota: 'y', lista: L([{ id: 'b', t: 1 }, { id: 'e', t: 1 }]) }; });
  // o celular excluiu "a", mas o notebook editou: fica
  assert.deepEqual(JSON.parse(r.final.paginas.p.lista).map((x) => x.id).sort(), ['a', 'b', 'c', 'e']); assert.equal(r.final.paginas.p.nota, 'y');
  const n = r.paraA.insere.page_history.find((x) => x.changes?.[0]?.note); assert.ok(n.at > T2); assert.equal(r.paraB.insere.page_history.length, 2);
});
test('versão antiga que chega depois não toma o lugar da atual', async () => {
  const r = await roda(null, (c, d) => { c.page_history.push({ id: 'h1', channel_id: 'p', at: '2025-12-01T00:00:00.000Z' }); d.h1 = { nota: 'nova', lista: DADOS.h0.lista }; });
  assert.equal(r.final.paginas.p.nota, 'x'); // a versão mais recente do celular também era a h0: nada foi editado depois dela
});
test('página HTML trocada nos dois: a outra fica anexada ao #log', async () => {
  const r = await roda((a) => Object.assign(a.channels[3], { page_path: 'pages/p/A.html', updated_at: T1 }), (c) => Object.assign(c.channels[3], { page_path: 'pages/p/B.html', updated_at: T2 }), { fa: [arq('attachments/a1'), arq('pages/p/A.html')], fb: [arq('attachments/a1'), arq('pages/p/B.html')] });
  assert.equal(acha(r, 'channels', 'p').page_path, 'pages/p/B.html'); assert.ok(r.final.t.attachments.some((a) => a.storage_path === 'pages/p/A.html')); assert.deepEqual([r.arquivos.paraA.length, r.arquivos.paraB.length], [1, 1]);
});
test('primeiro encontro: nada é excluído', async () => { const r = await roda((a) => a.messages.pop(), (c) => c.messages.shift(), {}, null).catch((e) => { throw e; }); assert.equal(Object.values(r.paraA.apaga).flat().length + Object.values(r.paraB.apaga).flat().length, 0); assert.equal(r.final.t.messages.length, 3); });
test('lado vazio e exclusão em massa são recusados', async () => {
  await assert.rejects(roda((a) => { for (const k of ['channels', 'messages', 'attachments', 'page_history']) a[k] = []; }), { codigo: 'vazio' });
  const b = base(), enche = (t) => { for (let i = 0; i < 50; i++) t.messages.push(mens('x' + i, 'c', 'x')); }; enche(b.t);
  await assert.rejects(roda(null, enche, {}, b), { codigo: 'exclusao-em-massa' }); await roda(null, enche, { confirma: true }, b);
});
test('outro ORBE é recusado', async () => { await assert.rejects(roda((a) => { a.identities[0].id = 'outro'; }), { codigo: 'outro-orbe' }); });
test('arquivos: excluído sai do outro, falta é reposta, envio pela metade espera', async () => {
  const velho = arq('avatars/v.png'), meio = { ...arq('attachments/meio'), created_at: T2 }, b = base(); b.files.push(velho);
  const r = await roda(null, null, { fa: [arq('pages/p/0.html'), velho], fb: [arq('attachments/a1'), arq('pages/p/0.html'), meio] }, b);
  assert.deepEqual(r.arquivos.paraA.map((f) => f.path), ['attachments/a1']); assert.deepEqual(r.arquivos.apagaA.map((f) => f.path), ['avatars/v.png']); assert.equal(r.arquivos.paraB.length, 0);
});
test('valores de página: ordem, listas simples e números repetidos', () => {
  const n = () => {};
  assert.deepEqual(juntaValor(['a', 'b'], ['b', 'a'], ['a', 'b', 'c'], false, n).sort(), ['a', 'b', 'c']);
  assert.deepEqual(juntaValor(['a', 'b'], ['b'], ['a', 'b', 'c'], true, n), ['b', 'c']);
  const r = juntaValor([{ id: 1 }], [{ id: 1 }, { id: 2, n: 'x' }], [{ id: 1 }, { id: 2, n: 'y' }], true, n); assert.deepEqual(r.map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(juntaValor([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ id: 'c' }, { id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'b' }, { id: 'c', k: 1 }], false, n), [{ id: 'c', k: 1 }, { id: 'a' }, { id: 'b' }]);
  assert.deepEqual(juntaPagina({ a: '{"x":1,"y":1}' }, { a: '{"x":2,"y":1}' }, { a: '{"x":1,"y":3}' }, true, n), { a: '{"x":2,"y":3}' });
  assert.deepEqual(juntaPagina({ a: '1', b: '2' }, { b: '2' }, { a: '1', b: '3' }, true, n), { b: '3' });
});
