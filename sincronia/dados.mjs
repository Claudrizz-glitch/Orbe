/**
 * Junta os dados (mensagens, canais, páginas…) de duas cópias do ORBE. Só decide: não lê nem grava em lugar nenhum.
 *
 * Compara cada lado com a última sincronização entre os dois (a base). Regras:
 *   - só um lado mudou: vale a mudança; mudanças em coisas ou campos diferentes se juntam
 *   - o mesmo campo mudou nos dois: vale o mais recente, e o outro fica registrado no #log
 *   - um lado editou e o outro excluiu: a edição vence, e volta tudo de que ela depende
 *   - sem base (primeiro encontro): nada é excluído, os dois lados se somam
 *   - exclusão em massa não acontece sem confirmação
 */
import { isDeepStrictEqual as igual } from 'node:util';
import { randomUUID } from 'node:crypto';

/** Tabelas que viajam, na ordem de criação. Acesso e senha são de cada aparelho. */
export const TABELAS = ['identities', 'spaces', 'categories', 'channels', 'messages', 'attachments', 'settings', 'page_history', 'import_map', 'import_jobs', 'escutas'];
const CHAVE = { settings: ['key'], import_map: ['source', 'kind', 'external_id'] };
export const chaveDe = (t, l) => (CHAVE[t] ?? ['id']).map((c) => l[c]).join('|');
export const colunasChave = (t) => CHAVE[t] ?? ['id'];

/** De quem cada linha depende: sem ele a linha não existe. */
const PAIS = { categories: { space_id: 'spaces' }, channels: { space_id: 'spaces' }, messages: { channel_id: 'channels' }, attachments: { message_id: 'messages' }, page_history: { channel_id: 'channels' } };
/** Ligações que podem ficar vazias. */
const LIGA = { categories: { parent_id: 'categories' }, channels: { category_id: 'categories' }, messages: { identity_id: 'identities', reply_to_id: 'messages' }, import_jobs: { space_id: 'spaces' } };
const FORA = new Set(['updated_at', 'is_owner']);
/** Mudar só isto não impede uma exclusão nem merece registro. */
const LEVE = new Set(['position', 'collapsed', 'updated_at', 'edited_at', 'is_owner']);
/** Se o primeiro campo mudou, os outros vão junto com ele. */
const GRUPOS = { categories: [['space_id', 'parent_id', 'position']], channels: [['space_id', 'category_id', 'position'], ['category_id', 'position'], ['page_path', 'kind']], messages: [['channel_id', 'position'], ['content', 'content_format', 'edited_at']] };
export const PREFIXO = 'sincronia.';
const ms = (d) => (d ? Date.parse(d) : 0);

export class ErroDados extends Error { constructor(codigo, m, dados = {}) { super(m); this.codigo = codigo; Object.assign(this, dados); } }

// ---------- dados das páginas ----------
const objeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const comId = (l) => Array.isArray(l) && l.every((x) => objeto(x) && (typeof x.id === 'string' || typeof x.id === 'number')) && new Set(l.map((x) => x.id)).size === l.length;
const simples = (l) => Array.isArray(l) && l.every((x) => typeof x === 'string' || typeof x === 'number') && new Set(l).size === l.length;

/** Ordem de um lado, com o que só existe no outro encaixado depois do vizinho que ele tinha. */
function encaixa(principal, outra, vale) {
  const r = principal.filter((k) => vale.has(k));
  outra.forEach((k, i) => {
    if (!vale.has(k) || r.includes(k)) return;
    let p = -1;
    for (let j = i - 1; j >= 0 && p < 0; j--) p = r.indexOf(outra[j]);
    r.splice(p + 1, 0, k);
  });
  return r;
}

/**
 * Junta um valor de página. b é o que havia na base (undefined = não existia); aVence diz qual lado é o mais recente.
 * avisa(caminho) é chamado quando o mesmo ponto mudou nos dois lados.
 */
export function juntaValor(b, x, y, aVence, avisa, onde = '') {
  if (igual(x, y)) return x;
  if (igual(x, b)) return y;
  if (igual(y, b)) return x;
  // Um excluiu e o outro editou: a edição vence
  if (x === undefined || y === undefined) return x ?? y;
  if (objeto(x) && objeto(y)) {
    const B = objeto(b) ? b : {}, r = {};
    const chaves = aVence ? [...Object.keys(x), ...Object.keys(y)] : [...Object.keys(y), ...Object.keys(x)];
    for (const k of new Set(chaves)) {
      const tem = (o) => (Object.hasOwn(o, k) ? o[k] : undefined), v = juntaValor(tem(B), tem(x), tem(y), aVence, avisa, `${onde}/${k}`);
      if (v !== undefined) Object.defineProperty(r, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    return r;
  }
  if (comId(x) && comId(y) && (b === undefined || comId(b)) && x.length + y.length) {
    const m = (l) => new Map((l ?? []).map((i) => [i.id, i])), B = m(b), X = m(x), Y = m(y), r = new Map(), extras = [];
    for (const id of new Set([...X.keys(), ...Y.keys()])) {
      const i = X.get(id), j = Y.get(id);
      // Itens numerados criados nos dois lados com o mesmo número são coisas diferentes
      if (typeof id === 'number' && !B.has(id) && i && j && !igual(i, j)) { r.set(id, aVence ? i : j); extras.push(aVence ? j : i); continue; }
      const v = juntaValor(B.get(id), i, j, aVence, avisa, `${onde}/${id}`);
      if (v !== undefined) r.set(id, v);
    }
    const ordemX = [...X.keys()], ordemY = [...Y.keys()], base = [...B.keys()];
    // A ordem é a de quem reordenou; se os dois, a do mais recente
    const reordenou = (o) => !igual(o.filter((k) => B.has(k)), base.filter((k) => o.includes(k)));
    const manda = reordenou(ordemX) === reordenou(ordemY) ? aVence : reordenou(ordemX);
    const l = encaixa(manda ? ordemX : ordemY, manda ? ordemY : ordemX, new Set(r.keys())).map((k) => r.get(k));
    for (const e of extras) { let n = Math.max(...l.map((i) => (typeof i.id === 'number' ? i.id : 0))) + 1; l.push({ ...e, id: n }); avisa(`${onde}/${e.id}`); }
    return l;
  }
  if (simples(x) && simples(y) && (b === undefined || simples(b))) {
    const B = new Set(b ?? []), X = new Set(x), Y = new Set(y), vale = new Set([...X, ...Y].filter((k) => (B.has(k) ? X.has(k) && Y.has(k) : true)));
    return encaixa(aVence ? x : y, aVence ? y : x, vale);
  }
  avisa(onde || '/');
  return aVence ? x : y;
}

/** Junta os dados salvos de uma página: { chave: texto }. O texto costuma ser JSON, e aí a junção é por dentro. */
export function juntaPagina(b, x, y, aVence, avisa) {
  const r = {}, le = (s) => { if (s === undefined) return undefined; const v = JSON.parse(s); return v; };
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const [bb, xx, yy] = [b?.[k], x[k], y[k]];
    let v;
    if (xx === yy || yy === bb) v = xx;
    else if (xx === bb) v = yy;
    else if (xx === undefined || yy === undefined) v = xx ?? yy;
    else {
      try {
        const [B, X, Y] = [le(bb), le(xx), le(yy)];
        if (typeof X !== 'object' || typeof Y !== 'object') throw 0;
        const j = juntaValor(B, X, Y, aVence, (o) => avisa(k + o));
        v = igual(j, X) ? xx : igual(j, Y) ? yy : JSON.stringify(j);
      } catch (e) { if (e instanceof RangeError) throw e; avisa(k); v = aVence ? xx : yy; }
    }
    if (v !== undefined) r[k] = v;
  }
  return r;
}

// ---------- linhas ----------
const indice = (t, l) => new Map((l ?? []).map((x) => [chaveDe(t, x), x]));
const campos = (l) => Object.keys(l).filter((c) => !FORA.has(c));
const mudou = (a, b) => campos(a).filter((c) => !igual(a[c], b[c]));

function juntaLinha(t, b, x, y, desvio, registra) {
  if (t === 'escutas') return { ...x, segundos: Math.max(x.segundos, y.segundos), duracao: Math.max(x.duracao, y.duracao), titulo: x.titulo || y.titulo, artista: x.artista || y.artista };
  const mx = new Set(b ? mudou(x, b) : mudou(x, y)), my = new Set(b ? mudou(y, b) : mudou(x, y));
  const hora = (l, c) => (c === 'content' ? ms(l.edited_at) || ms(l.updated_at) : ms(l.updated_at));
  const aVence = (c) => hora(x, c) >= hora(y, c) + desvio, r = { ...x }, feitos = new Set(), perdeu = { x: {}, y: {} };
  const decide = (c) => {
    if (igual(x[c], y[c])) return true;
    if (!my.has(c)) return true;
    if (!mx.has(c)) return false;
    const v = aVence(c); if (!LEVE.has(c)) perdeu[v ? 'y' : 'x'][c] = (v ? y : x)[c]; return v;
  };
  for (const g of GRUPOS[t] ?? []) {
    if (g.some((c) => feitos.has(c)) || (!mx.has(g[0]) && !my.has(g[0]))) continue;
    const l = decide(g[0]) ? (igual(x[g[0]], y[g[0]]) ? null : x) : y;
    if (!l) continue; // mudaram igual: cada campo segue sozinho
    for (const c of g) { r[c] = l[c]; feitos.add(c); }
  }
  for (const c of campos(x)) {
    if (feitos.has(c)) continue;
    if (objeto(x[c]) && objeto(y[c]) && !igual(x[c], y[c])) r[c] = juntaValor(b?.[c], x[c], y[c], aVence(c), () => {});
    else if (!decide(c)) r[c] = y[c];
  }
  for (const [lado, p] of Object.entries(perdeu)) if (Object.keys(p).length) registra(lado, p, r);
  return r;
}

/**
 * base: o `final` da última sincronização entre os dois, ou null.
 * A, B: { nome, t: { tabela: linhas }, files: [{path,…}], itens(ids) }. page_history vem sem os dados.
 * itens(ids) devolve Map(id → { items, changes }). desvio: quantos ms o relógio de B está atrasado em relação ao de A.
 */
export async function junta(base, A, B, { agora = new Date(), desvio = 0, confirma = false, minimoMassa = 20 } = {}) {
  const dono = (l) => l.t.identities.find((i) => i.is_owner)?.id;
  if (dono(A) !== dono(B)) throw new ErroDados('outro-orbe', 'Os dois aparelhos têm ORBEs diferentes. Nada foi feito.');
  for (const l of [A, B]) if (base && base.t.channels.length && !l.t.channels.length) throw new ErroDados('vazio', `O ORBE de ${l.nome} está vazio. Isso não conta como exclusão: nada foi feito.`);

  const I = {}, R = {}, conflitos = [], avisos = [];
  for (const t of TABELAS) {
    const limpa = (l) => (t === 'settings' ? (l ?? []).filter((x) => !x.key.startsWith(PREFIXO)) : l);
    I[t] = { b: base ? indice(t, limpa(base.t[t])) : new Map(), x: indice(t, limpa(A.t[t])), y: indice(t, limpa(B.t[t])) }; R[t] = new Map();
  }
  const pesada = (t, l, b) => (t === 'escutas' ? [] : mudou(l, b)).some((c) => !LEVE.has(c) && !(LIGA[t]?.[c] && l[c] === null));

  // Ligação que ficou vazia só porque o outro item foi excluído não é uma mudança feita aqui
  const semCorte = (t, b, l, s) => { let n = l; for (const [c, p] of Object.entries(LIGA[t] ?? {})) if (b?.[c] && l[c] === null && !I[p][s].has(b[c])) n = { ...n, [c]: b[c] }; return n; };

  // 1. Cada linha
  for (const t of TABELAS) for (const k of new Set([...I[t].x.keys(), ...I[t].y.keys()])) {
    const b = I[t].b.get(k), x = I[t].x.get(k), y = I[t].y.get(k);
    if (x && y) R[t].set(k, igual(x, y) ? x : t === 'page_history' ? x : juntaLinha(t, b, semCorte(t, b, x, 'x'), semCorte(t, b, y, 'y'), desvio, (lado, p, r) => conflitos.push({ t, k, lado: lado === 'x' ? A.nome : B.nome, perdeu: p, linha: r })));
    else { const l = x ?? y; if (!b || pesada(t, l, b)) R[t].set(k, l); if (b && R[t].has(k)) avisos.push({ tipo: 'edicao-vence', t, k }); }
  }
  // 2. O que ficou precisa de onde ficar; e o que volta traz junto o que era dele
  const filhos = {}; // tabela:chave do pai → [tabela, chave, linha] que ainda existem em algum lado
  for (const [t, ps] of Object.entries(PAIS)) for (const [c, p] of Object.entries(ps)) for (const l of new Set([...I[t].x.values(), ...I[t].y.values()])) (filhos[`${p}:${l[c]}`] ??= []).push([t, chaveDe(t, l), l]);
  const volta = (t, k, l) => { if (R[t].has(k) || !l) return; R[t].set(k, l); fila.push([t, k, true]); };
  const fila = TABELAS.flatMap((t) => [...R[t].keys()].map((k) => [t, k, false]));
  for (let q; (q = fila.pop()); ) {
    const [t, k, voltou] = q, l = R[t].get(k);
    for (const [c, p] of Object.entries(PAIS[t] ?? {})) if (!R[p].has(l[c])) {
      const pai = I[p].x.get(l[c]) ?? I[p].y.get(l[c]);
      if (!pai) throw new ErroDados('solto', `Há algo sem lugar em ${t}. Nada foi feito.`);
      volta(p, l[c], pai);
    }
    if (voltou) for (const [ft, fk, fl] of filhos[`${t}:${k}`] ?? []) if (Object.values(PAIS[ft]).length) volta(ft, fk, fl);
  }
  // Anexo que foi para o #log porque a mensagem foi excluída volta com ela
  for (const [k, a] of R.attachments) { const x = I.attachments.x.get(k), y = I.attachments.y.get(k); if (!x || !y || x.message_id === y.message_id) continue; for (const [l, s] of [[x, 'y'], [y, 'x']]) if (!I.messages[s].has(l.message_id) && I.messages.b.has(l.message_id) && R.messages.has(l.message_id)) R.attachments.set(k, { ...a, message_id: l.message_id }); }
  // 3. Ligações para o que não existe mais ficam vazias; categoria é sempre do mesmo espaço e sem voltas
  for (const [t, cs] of Object.entries(LIGA)) for (const [k, l] of R[t]) {
    const n = { ...l };
    for (const [c, p] of Object.entries(cs)) if (n[c] && (!R[p].has(n[c]) || (p === 'categories' && R[p].get(n[c]).space_id !== n.space_id))) n[c] = null;
    if (!igual(n, l)) R[t].set(k, n);
  }
  for (const [k, l] of R.categories) { const v = new Set([k]); for (let p = l.parent_id; p; p = R.categories.get(p)?.parent_id) { if (v.has(p)) { R.categories.set(k, { ...l, parent_id: null }); break; } v.add(p); } }

  // 4. Um arquivo pertence a um anexo só (o #log guarda os anexos do que foi excluído)
  const log = R.settings.get('log.channel_id')?.value?.id, noLog = (a) => R.messages.get(a.message_id)?.channel_id === log, porArquivo = new Map();
  for (const a of [...R.attachments.values()].sort((p, q) => noLog(p) - noLog(q) || (p.created_at < q.created_at ? -1 : p.created_at > q.created_at ? 1 : p.id < q.id ? -1 : 1))) { if (porArquivo.has(a.storage_path)) R.attachments.delete(a.id); else porArquivo.set(a.storage_path, a.id); }
  const refs = new Map();
  for (const m of [...R.messages.values()].sort((p, q) => I.messages.x.has(q.id) - I.messages.x.has(p.id))) if (m.source_ref) { if (refs.has(m.source_ref)) R.messages.set(m.id, { ...m, source_ref: null }); else refs.set(m.source_ref, m.id); }

  // 5. Dados das páginas: o que vale é a versão mais recente de cada canal
  const ultima = (ls, canal) => { let u; for (const l of ls) if (l.channel_id === canal && (!u || l.at > u.at || (l.at === u.at && l.id > u.id))) u = l; return u; };
  const hx = [...I.page_history.x.values()], hy = [...I.page_history.y.values()], novas = new Map(), dados = {};
  for (const canal of R.channels.keys()) {
    const ux = ultima(hx, canal), uy = ultima(hy, canal), bi = base?.paginas?.[canal]; if (!ux && !uy) continue;
    const ler = async (l, u) => (u ? (await l.itens([u.id])).get(u.id).items : {}), xi = await ler(A, ux);
    let certo = xi, disputa = [];
    if (ux?.id !== uy?.id) {
      const yi = await ler(B, uy);
      certo = !ux ? yi : !uy ? xi : juntaPagina(bi, xi, yi, ms(ux.at) >= ms(uy.at) + desvio, (o) => disputa.push(o));
      const fica = ultima(R.page_history.values(), canal), fi = fica && (fica.id === ux?.id ? xi : fica.id === uy?.id ? yi : null);
      if (!igual(fi, certo)) {
        const at = new Date(Math.max(+agora, ms(fica?.at) + 1)).toISOString();
        const n = { id: randomUUID(), channel_id: canal, at, items: certo, changes: [{ note: disputa.length ? `juntado de ${A.nome} e ${B.nome}; no que mudou nos dois, ficou o mais recente` : `juntado de ${A.nome} e ${B.nome}` }] };
        novas.set(n.id, n); R.page_history.set(n.id, { id: n.id, channel_id: canal, at });
      }
      if (disputa.length) avisos.push({ tipo: 'pagina', canal, pontos: disputa });
    } else if (!R.page_history.has(ux.id)) R.page_history.set(ux.id, ux);
    dados[canal] = certo;
  }

  // 6. O que perdeu uma disputa fica no #log, nos dois aparelhos
  if (log && R.channels.has(log)) for (const c of conflitos) {
    const id = randomUUID(), ts = agora.toISOString(), nome = { name: 'Nome', topic: 'Tópico', content: 'Texto', description: 'Descrição', color: 'Cor', icon: 'Ícone', page_path: 'Página' };
    const texto = Object.entries(c.perdeu).map(([k, v]) => (k === 'page_path' ? '**Página:** a outra versão está anexada' : `**${nome[k] ?? k}:**\n\`\`\`${String(v && typeof v === 'object' ? JSON.stringify(v) : v ?? '(vazio)').replace(/```/g, "'''").slice(0, 3800)}\`\`\``)).join('\n\n');
    R.messages.set(id, { id, channel_id: log, identity_id: null, reply_to_id: null, content: '', content_format: 'markdown', display_at: ts, position: +agora / 1000, pinned_at: null, edited_at: null, source_ref: null, created_at: ts, updated_at: ts,
      extra: { system: true, embeds: [{ color: 0xeef000, author: 'ORBE', description: `📝 **Mudança substituída na sincronização**\n\nO mesmo item mudou em ${A.nome} e em ${B.nome}. Ficou a mudança mais recente; esta é a que estava em ${c.lado}.\n\n${texto}`.slice(0, 12000), footer: `ID: ${c.k}` }], log: { at: ts, event: 'sync.conflict', table: c.t, key: c.k, lost: c.perdeu } } });
    const p = c.perdeu.page_path, f = p && [...A.files, ...B.files].find((x) => x.path === p);
    if (f && !porArquivo.has(p)) { const a = { id: randomUUID(), message_id: id, storage_path: p, file_name: `${(c.linha.name ?? 'pagina').slice(0, 200)}-outra-versao.html`, mime_type: 'text/html', size_bytes: f.size_bytes, width: null, height: null, position: 0, created_at: ts }; R.attachments.set(a.id, a); porArquivo.set(p, a.id); }
  }

  // 7. Arquivos: o que alguma linha usa tem de estar nos dois
  const usa = new Set([...porArquivo.keys()]); for (const c of R.channels.values()) if (c.page_path) usa.add(c.page_path); for (const i of R.identities.values()) if (i.avatar_path) usa.add(i.avatar_path); for (const s of R.spaces.values()) if (s.icon_path) usa.add(s.icon_path);
  const fx = new Map(A.files.map((f) => [f.path, f])), fy = new Map(B.files.map((f) => [f.path, f])), fb = new Set((base?.files ?? []).map((f) => f.path)), arquivos = { paraA: [], paraB: [], apagaA: [], apagaB: [] }, ficam = [];
  for (const p of new Set([...fx.keys(), ...fy.keys()])) {
    const x = fx.get(p), y = fy.get(p), f = x ?? y;
    if (x && y) { if (x.size_bytes !== y.size_bytes) { if (usa.has(p)) avisos.push({ tipo: 'arquivo-diferente', path: p }); continue; } ficam.push(f); continue; }
    if (!usa.has(p)) {
      if (fb.has(p)) { arquivos[x ? 'apagaA' : 'apagaB'].push(f); continue; }
      if (+agora - ms(f.created_at) < 36e5) continue; // pode ser um envio pela metade
    }
    arquivos[x ? 'paraB' : 'paraA'].push(f); ficam.push(f);
  }
  const falta = [...usa].filter((p) => !fx.has(p) && !fy.has(p)); if (falta.length) avisos.push({ tipo: 'sem-arquivo', n: falta.length });

  // 8. O que cada lado precisa fazer para chegar ao resultado
  const passos = (s) => {
    const o = { insere: {}, muda: {}, apaga: {} };
    for (const t of TABELAS) {
      const tem = I[t][s]; o.insere[t] = []; o.muda[t] = []; o.apaga[t] = [];
      for (const [k, l] of R[t]) {
        const a = tem.get(k); if (!a) { o.insere[t].push(l); continue; } if (t === 'page_history') continue;
        const m = mudou(l, a); if (m.length) o.muda[t].push({ k: Object.fromEntries(colunasChave(t).map((c) => [c, l[c]])), antes: a, campos: Object.fromEntries(m.map((c) => [c, l[c]])) });
      }
      for (const [k, l] of tem) if (!R[t].has(k)) o.apaga[t].push(l);
    }
    return o;
  };
  const paraA = passos('x'), paraB = passos('y');
  for (const [l, o, s] of [[A, paraA, 'x'], [B, paraB, 'y']]) {
    for (const t of ['spaces', 'channels', 'messages', 'attachments']) { const n = o.apaga[t].length; if (!confirma && n > minimoMassa && n > I[t][s].size / 10) throw new ErroDados('exclusao-em-massa', `A sincronização apagaria ${n} de ${I[t][s].size} itens (${t}) em ${l.nome}. Nada foi feito: confirme antes.`, { n, tabela: t }); }
    // As versões de página viajam com os dados
    const ids = o.insere.page_history.map((h) => h.id).filter((id) => !novas.has(id)), itens = ids.length ? await (l === A ? B : A).itens(ids) : new Map();
    o.insere.page_history = o.insere.page_history.map((h) => novas.get(h.id) ?? { ...h, ...itens.get(h.id) });
  }
  const conta = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.values(v).reduce((n, l) => n + l.length, 0)]));
  return {
    paraA, paraB, arquivos, conflitos, avisos,
    resumo: { [A.nome]: conta(paraA), [B.nome]: conta(paraB), conflitos: conflitos.length },
    final: { t: Object.fromEntries(TABELAS.map((t) => [t, [...R[t].values()]])), paginas: dados, files: ficam.map((f) => ({ path: f.path })) },
  };
}
