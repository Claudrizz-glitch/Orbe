/**
 * Sincronização de arquivos entre cópias do ORBE (computador, celular, pendrive). Sem internet e sem servidor.
 *
 * Cada cópia é uma pasta com um diretório .orbe-sync:
 *   copia.json    identidade da cópia e com quais outras ela já sincronizou
 *   indice.json   por arquivo: conteúdo (sha256) e versão ({ id da cópia: contador })
 *   lixeira/      o que foi excluído ou substituído, por 30 dias
 *
 * A versão diz se um lado apenas ficou para trás ou se os dois mudaram. Regras:
 *   - só um lado mudou: o outro recebe
 *   - os dois mudaram: ficam os dois arquivos; o mais recente mantém o nome
 *   - um editou e o outro excluiu: a edição vence
 *   - pasta ausente ou ilegível nunca conta como exclusão; exclusão em massa pede confirmação
 *   - primeiro encontro: o que tem o mesmo conteúdo é o mesmo arquivo, mesmo com outro nome
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

const META = '.orbe-sync';
const DIA = 864e5;
export const DIAS_LIXEIRA = 30;
const IGNORA = new Set([META, '$recycle.bin', 'system volume information', 'lost.dir', 'thumbs.db', 'desktop.ini', '.ds_store']);

/** Maiúsculas e acentos compostos não distinguem arquivos: Windows, Android e pendrive tratam como o mesmo nome. */
const chaveDe = (rel) => rel.normalize('NFC').toLowerCase();
const nomeDe = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
const existe = (p) => fs.lstat(p).then(() => true, (e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false; throw e; });

export class ErroSync extends Error {
  constructor(codigo, mensagem, dados = {}) { super(mensagem); this.codigo = codigo; Object.assign(this, dados); }
}

async function hashDe(arq) {
  const h = createHash('sha256');
  for await (const p of createReadStream(arq, { highWaterMark: 1 << 20 })) h.update(p);
  return h.digest('hex');
}
async function gravaJson(arq, dado) {
  const tmp = `${arq}.novo`;
  const f = await fs.open(tmp, 'w');
  try { await f.writeFile(JSON.stringify(dado)); await f.sync(); } finally { await f.close(); }
  await fs.rename(tmp, arq);
}

// ---------- versões ----------
const junta = (a, b) => { const r = { ...a }; for (const k in b) r[k] = Math.max(r[k] ?? 0, b[k]); return r; };
const cobre = (a, b) => Object.keys(b).every((k) => (a[k] ?? 0) >= b[k]);
/** Ordem total e igual em todas as cópias: decide quem mantém o nome. Excluído perde de qualquer conteúdo. */
const vence = (a, b) => (!a.h !== !b.h ? !!a.h : a.em !== b.em ? a.em > b.em : a.h !== b.h ? a.h > b.h : a.n >= b.n);

// ---------- cópia ----------
export async function criaCopia(raiz, nome) {
  if (!(await existe(raiz))) throw new ErroSync('sem-pasta', `A pasta não existe: ${raiz}`);
  if (await existe(path.join(raiz, META, 'copia.json'))) throw new ErroSync('ja-existe', 'Esta pasta já é uma cópia do ORBE.');
  await fs.mkdir(path.join(raiz, META), { recursive: true });
  await gravaJson(path.join(raiz, META, 'copia.json'), { id: randomUUID().slice(0, 8), nome, conhece: [] });
  return abre(raiz);
}

export async function abre(raiz) {
  raiz = path.resolve(raiz);
  const meta = path.join(raiz, META);
  let info;
  try { info = JSON.parse(await fs.readFile(path.join(meta, 'copia.json'), 'utf8')); } catch {
    // Cartão removido, pendrive trocado, pasta errada: para aqui, sem concluir que os arquivos foram excluídos
    throw new ErroSync('ausente', `Esta pasta não é uma cópia do ORBE, ou o cartão/pendrive não está conectado: ${raiz}`);
  }
  let indice = {};
  if (await existe(path.join(meta, 'indice.json'))) {
    try { indice = JSON.parse(await fs.readFile(path.join(meta, 'indice.json'), 'utf8')); } catch {
      throw new ErroSync('indice', `O índice desta cópia está danificado: ${path.join(meta, 'indice.json')}`);
    }
  }
  const c = { raiz, meta, ...info, indice: new Map(Object.entries(indice)) };
  c.abs = (rel) => {
    const p = path.resolve(raiz, rel);
    if (!p.startsWith(raiz.endsWith(path.sep) ? raiz : raiz + path.sep) || chaveDe(rel).split('/').includes(META)) throw new ErroSync('caminho', `Caminho inválido no índice: ${rel}`);
    return p;
  };
  c.salva = async () => {
    await gravaJson(path.join(meta, 'indice.json'), Object.fromEntries(c.indice));
    await gravaJson(path.join(meta, 'copia.json'), { id: c.id, nome: c.nome, conhece: c.conhece });
  };
  return c;
}

async function trava(c) {
  const arq = path.join(c.meta, 'trava');
  const marca = randomUUID();
  const st = await fs.stat(arq).catch(() => null);
  if (st && Date.now() - st.mtimeMs < 2 * 60e3) throw new ErroSync('ocupada', `A cópia ${c.nome} já está sincronizando.`);
  if (st) await fs.rm(arq, { force: true });
  await fs.writeFile(arq, marca, { flag: 'wx' }).catch(() => { throw new ErroSync('ocupada', `A cópia ${c.nome} já está sincronizando.`); });
  const t = setInterval(() => { const d = new Date(); fs.utimes(arq, d, d).catch(() => {}); }, 20e3);
  t.unref();
  return async () => { clearInterval(t); await fs.rm(arq, { force: true }).catch(() => {}); };
}

// ---------- leitura do disco ----------
async function lista(c) {
  const achados = new Map(), avisos = [], ilegiveis = [];
  const anda = async (rel) => {
    let itens;
    try { itens = await fs.readdir(rel ? c.abs(rel) : c.raiz, { withFileTypes: true }); } catch (e) {
      if (!rel) throw new ErroSync('ausente', `Não consegui ler ${c.raiz}: ${e.code}`);
      ilegiveis.push(chaveDe(rel) + '/'); avisos.push(`Pasta ilegível, deixada como está: ${rel} (${e.code})`); return;
    }
    for (const d of itens) {
      if (IGNORA.has(d.name.toLowerCase())) continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) await anda(r);
      else if (d.isFile()) {
        const k = chaveDe(r);
        if (achados.has(k)) { avisos.push(`Dois arquivos com o mesmo nome (só mudam maiúsculas ou acentos), fica fora: ${r}`); continue; }
        achados.set(k, r);
      } else avisos.push(`Atalho de sistema, fica fora: ${r}`);
    }
  };
  await anda('');
  return { achados, avisos, ilegiveis };
}

/**
 * Atualiza o índice com o que mudou no disco.
 * opts.completo: relê o conteúdo de tudo, em vez de confiar em tamanho e data
 * opts.exclusoes: 'confirma' aceita uma exclusão em massa; 'restaura' traz os arquivos de volta da outra cópia
 */
export async function varre(c, opts = {}) {
  const { achados, avisos, ilegiveis } = await lista(c);
  const muda = new Map(), novosHash = new Set();
  for (const [k, rel] of achados) {
    const ant = c.indice.get(k), abs = c.abs(rel);
    let st, h;
    try {
      st = await fs.stat(abs);
      if (ant?.h && !opts.completo && ant.t === st.size && ant.m === st.mtimeMs && nomeDe(ant.n) === nomeDe(rel)) continue;
      h = await hashDe(abs);
      const st2 = await fs.stat(abs);
      if (st2.size !== st.size || st2.mtimeMs !== st.mtimeMs) throw Object.assign(new Error(), { code: 'mudando agora' });
    } catch (e) { avisos.push(`Não consegui ler, fica para a próxima: ${rel} (${e.code})`); continue; }
    if (ant?.h === h && nomeDe(ant.n) === nomeDe(rel)) { muda.set(k, { ...ant, m: st.mtimeMs }); continue; }
    if (ant?.h !== h) novosHash.add(h);
    muda.set(k, {
      n: rel, h, t: st.size, m: st.mtimeMs, por: c.nome,
      em: Math.max(Math.round(st.mtimeMs), (ant?.em ?? 0) + 1), v: { ...ant?.v, [c.id]: (ant?.v[c.id] ?? 0) + 1 },
    });
  }

  const vivos = [...c.indice].filter(([, e]) => e.h);
  const sumidos = vivos.filter(([k]) => !achados.has(k) && !ilegiveis.some((p) => k.startsWith(p)));
  // arquivo movido ou renomeado não é exclusão
  const excluidos = sumidos.filter(([, e]) => !novosHash.has(e.h));
  if (!opts.exclusoes && (excluidos.length > 25 || (vivos.length >= 4 && excluidos.length > vivos.length / 2))) {
    throw new ErroSync('exclusao-em-massa', `${excluidos.length} de ${vivos.length} arquivos sumiram da cópia ${c.nome}. Nada foi feito: confirme a exclusão ou restaure.`,
      { copia: c.nome, arquivos: excluidos.map(([, e]) => e.n) });
  }
  const agora = Date.now(), some = new Set(excluidos.map(([k]) => k));
  for (const [k, e] of sumidos) {
    if (opts.exclusoes === 'restaura' && some.has(k)) c.indice.delete(k);
    else c.indice.set(k, { n: e.n, h: null, em: Math.max(agora, e.em + 1), por: c.nome, v: { ...e.v, [c.id]: (e.v[c.id] ?? 0) + 1 } });
  }
  for (const [k, e] of muda) c.indice.set(k, e);
  return { avisos, excluidos: excluidos.length };
}

// ---------- plano ----------
function nomeConflito(e) {
  const d = new Date(e.em).toISOString().slice(0, 16).replace('T', ' ').replace(':', 'h');
  const i = e.n.lastIndexOf('/') + 1, base = e.n.slice(i), p = base.lastIndexOf('.');
  const [nome, ext] = p > 0 ? [base.slice(0, p), base.slice(p)] : [base, ''];
  const por = String(e.por).replace(/[^\p{L}\p{N} _-]/gu, '');
  return `${e.n.slice(0, i)}${nome} (versão de ${por}, ${d}, ${e.h.slice(0, 4)})${ext}`;
}

/** O que falta fazer para as duas cópias ficarem iguais. Não toca em nada. */
export function planeja(a, b) {
  const grupos = [], conflitos = [], so = [[], []];
  const primeiro = !a.conhece.includes(b.id) && !b.conhece.includes(a.id);
  for (const k of new Set([...a.indice.keys(), ...b.indice.keys()])) {
    const x = a.indice.get(k), y = b.indice.get(k);
    if (x && y) {
      const xy = cobre(x.v, y.v), yx = cobre(y.v, x.v), igual = x.h === y.h && nomeDe(x.n) === nomeDe(y.n);
      if (xy && yx && igual) continue;
      if (igual) { grupos.push([{ em: a, k, e: { ...x, v: junta(x.v, y.v) } }, { em: b, k, e: { ...x, v: junta(x.v, y.v) } }]); continue; }
      if (xy !== yx) { grupos.push([xy ? { em: b, k, e: x } : { em: a, k, e: y }]); continue; }
      const [g, p] = vence(x, y) ? [x, y] : [y, x], final = { ...g, v: junta(x.v, y.v) }, passos = [];
      if (g.h && p.h && g.h !== p.h) {
        const n = nomeConflito(p), kc = chaveDe(n), v = { ['c' + p.h.slice(0, 8)]: 1 }, copia = { ...p, n, v };
        for (const c of [a, b]) { const ja = c.indice.get(kc); if (!ja || !cobre(ja.v, v)) passos.push({ em: c, k: kc, e: copia }); }
        conflitos.push({ arquivo: g.n, outra: n });
      }
      grupos.push([...passos, { em: a, k, e: final }, { em: b, k, e: final }]);
    } else if (x) so[0].push([k, x]); else so[1].push([k, y]);
  }
  // Primeiro encontro: mesmo conteúdo com nomes diferentes é o mesmo arquivo; vale o nome da cópia "a"
  const pares = new Map();
  if (primeiro) {
    const porHash = new Map();
    for (const [k, e] of so[1]) if (e.h && e.t) porHash.set(e.h, [...(porHash.get(e.h) ?? []), k]);
    for (const [k, e] of so[0]) { const l = e.h && porHash.get(e.h); if (l?.length) pares.set(k, l.shift()); }
  }
  const usados = new Set(pares.values());
  const renomes = [];
  for (const [k, e] of so[0]) {
    if (!pares.has(k)) { grupos.push([{ em: b, k, e }]); continue; }
    renomes.push({ de: b.indice.get(pares.get(k)).n, para: e.n });
    grupos.push([{ em: b, k, e, move: pares.get(k) }]);
  }
  for (const [k, e] of so[1]) if (!usados.has(k)) grupos.push([{ em: a, k, e }]);
  // Exclusões antes: libera nomes e deixa o conteúdo à mão para os renomes
  grupos.sort((p, q) => (q[0].e.h ? 0 : 1) - (p[0].e.h ? 0 : 1));

  const lados = [a, b].map((c) => {
    const r = { copia: c.nome, recebe: 0, bytes: 0, exclui: 0, move: 0 };
    const saem = new Map(); // conteúdos que esta cópia só vai mudar de lugar
    for (const s of grupos.flat()) { const at = s.em === c && !s.e.h && c.indice.get(s.k); if (at?.h) { r.exclui++; saem.set(at.h, (saem.get(at.h) ?? 0) + 1); } }
    for (const s of grupos.flat()) if (s.em === c) {
      const at = c.indice.get(s.k);
      if (s.move) r.move++;
      else if (s.e.h && at?.h !== s.e.h) {
        if (saem.get(s.e.h)) { saem.set(s.e.h, saem.get(s.e.h) - 1); r.exclui--; r.move++; } else { r.recebe++; r.bytes += s.e.t; }
      }
    }
    return r;
  });
  return { grupos, conflitos, renomes, lados };
}

// ---------- execução ----------
async function paraLixeira(c, rel) {
  const dia = new Date().toISOString().slice(0, 10);
  let dest = path.join(c.meta, 'lixeira', dia, rel);
  if (await existe(dest)) { const p = path.parse(dest); dest = path.join(p.dir, `${p.name} ~${randomUUID().slice(0, 6)}${p.ext}`); }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.rename(c.abs(rel), dest);
  return dest;
}

async function copiaConferida(origem, destino, hash) {
  const h = createHash('sha256');
  await pipeline(createReadStream(origem, { highWaterMark: 1 << 20 }), new Transform({ transform(p, _, ok) { h.update(p); ok(null, p); } }), createWriteStream(destino, { highWaterMark: 1 << 20 }));
  if (h.digest('hex') !== hash) throw new ErroSync('conteudo', 'o conteúdo mudou ou veio com erro');
  const f = await fs.open(destino, 'r+'); try { await f.sync(); } finally { await f.close(); }
}

/** O arquivo no disco ainda é o que o índice diz? Se a pessoa mexeu agora há pouco, não toca. */
async function intacto(c, e) {
  const st = await fs.stat(c.abs(e.n)).catch((x) => { if (x.code === 'ENOENT') return null; throw x; });
  return !!st && st.size === e.t && st.mtimeMs === e.m;
}

async function passo(s, outro) {
  const c = s.em, at = c.indice.get(s.k), { m: _m, ...novo } = s.e;
  if (at?.h && !(await intacto(c, at))) throw new ErroSync('mudou', 'foi alterado durante a sincronização');
  if (!at?.h && s.e.h && (await existe(c.abs(s.e.n)))) throw new ErroSync('mudou', 'apareceu durante a sincronização');

  if (!novo.h) {
    if (at?.h) c.lixo.set(at.h, await paraLixeira(c, at.n));
    c.indice.set(s.k, novo);
    return;
  }
  const alvo = c.abs(novo.n);
  if (s.move) {
    const v = c.indice.get(s.move);
    if (!(await intacto(c, v))) throw new ErroSync('mudou', 'foi alterado durante a sincronização');
    await fs.mkdir(path.dirname(alvo), { recursive: true });
    await fs.rename(c.abs(v.n), alvo);
    c.indice.set(s.move, { n: v.n, h: null, em: v.em + 1, por: c.nome, v: { ...v.v, [c.id]: (v.v[c.id] ?? 0) + 1 } });
  } else if (at?.h === novo.h) {
    if (nomeDe(at.n) !== nomeDe(novo.n)) await fs.rename(c.abs(at.n), path.join(path.dirname(c.abs(at.n)), nomeDe(novo.n)));
    novo.n = path.posix.join(path.posix.dirname(at.n), nomeDe(novo.n));
  } else {
    const tmp = path.join(c.meta, 'tmp', randomUUID());
    await fs.mkdir(path.dirname(tmp), { recursive: true });
    try {
      // Conteúdo que já está nesta cópia (renome, conflito) não atravessa o cabo de novo
      const fontes = function* () {
        yield* [c.porHash.get(novo.h), outro.porHash.get(novo.h), outro.lixo.get(novo.h)].filter(Boolean);
        // o caminho conhecido pode ter sido movido nesta mesma rodada: procura outro arquivo com o mesmo conteúdo
        for (const x of [c, outro]) for (const e of x.indice.values()) if (e.h === novo.h) yield x.abs(e.n);
      };
      let ultimo = new ErroSync('conteudo', 'conteúdo não encontrado');
      let ok = false;
      // Movido ou renomeado: tira da lixeira em vez de copiar, para não ocupar o espaço duas vezes
      const velho = c.lixo.get(novo.h);
      if (velho) { c.lixo.delete(novo.h); ok = await fs.rename(velho, tmp).then(() => true, () => false); }
      if (!ok) for (const f of fontes()) { try { await copiaConferida(f, tmp, novo.h); ok = true; break; } catch (e) { if (e.code === 'ENOSPC') throw e; ultimo = e; } }
      if (!ok) throw ultimo;
      const d = new Date(novo.em); await fs.utimes(tmp, d, d).catch(() => {});
      await fs.mkdir(path.dirname(alvo), { recursive: true });
      if (at?.h) { if (!(await intacto(c, at))) throw new ErroSync('mudou', 'foi alterado durante a sincronização'); c.lixo.set(at.h, await paraLixeira(c, at.n)); }
      if (await existe(alvo)) throw new ErroSync('mudou', 'apareceu durante a sincronização');
      await fs.rename(tmp, alvo);
    } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
  }
  novo.m = (await fs.stat(c.abs(novo.n))).mtimeMs;
  c.indice.set(s.k, novo);
  c.porHash.set(novo.h, c.abs(novo.n));
}

export async function limpaLixeira(c, agora = Date.now()) {
  const dir = path.join(c.meta, 'lixeira');
  for (const d of await fs.readdir(dir).catch(() => [])) {
    if (/^\d{4}-\d\d-\d\d$/.test(d) && agora - Date.parse(d) > (DIAS_LIXEIRA + 1) * DIA) await fs.rm(path.join(dir, d), { recursive: true, force: true });
  }
}

/** Deixa duas cópias iguais. opts: simula, completo, exclusoes, antesDoPasso(n) */
export async function sincroniza(raizA, raizB, opts = {}) {
  const a = await abre(raizA), b = await abre(raizB);
  if (a.raiz === b.raiz) throw new ErroSync('mesma', 'As duas pastas são a mesma.');
  if (a.id === b.id) throw new ErroSync('mesma-chave', `${b.nome} foi copiada à mão de ${a.nome} e tem a mesma chave. Gere uma nova para ela antes de sincronizar.`);
  const solta = [];
  try {
    for (const c of [a, b]) solta.push(await trava(c));
    const avisos = [];
    // As duas leituras terminam antes de qualquer mudança: se uma parar, nada foi feito
    for (const c of [a, b]) avisos.push(...(await varre(c, opts)).avisos.map((t) => `${c.nome}: ${t}`));
    const plano = planeja(a, b);
    const rel = { lados: plano.lados, conflitos: plano.conflitos, renomes: plano.renomes, avisos, falhas: [] };
    if (opts.simula) return { ...rel, simulado: true };
    for (const [i, c] of [a, b].entries()) {
      const { bavail, bsize } = await fs.statfs(c.raiz), folga = 200 * 1024 ** 2;
      if (plano.lados[i].bytes && plano.lados[i].bytes + folga > bavail * bsize) throw new ErroSync('espaco', `Falta espaço em ${c.nome}: precisa de ${Math.ceil((plano.lados[i].bytes + folga) / 1024 ** 2)} MB livres.`);
    }
    for (const c of [a, b]) {
      await fs.rm(path.join(c.meta, 'tmp'), { recursive: true, force: true });
      c.lixo = new Map(); // hash → onde o conteúdo foi parar na lixeira nesta rodada
      c.porHash = new Map([...c.indice.values()].filter((e) => e.h).map((e) => [e.h, c.abs(e.n)]));
      await c.salva();
    }
    let n = 0, salvo = Date.now();
    for (const g of plano.grupos) {
      for (const s of g) {
        await opts.antesDoPasso?.(++n);
        try { await passo(s, s.em === a ? b : a); } catch (e) {
          if (e.code === 'ENOSPC') throw new ErroSync('espaco', `Acabou o espaço em ${s.em.nome}. O que já foi copiado está certo; libere espaço e sincronize de novo.`);
          if (!(await existe(s.em.meta))) throw new ErroSync('ausente', `${s.em.nome} foi desconectada no meio. Reconecte e sincronize de novo.`);
          rel.falhas.push(`${s.em.nome}: ${s.e.n}: ${e.message}`);
          break; // o resto deste arquivo espera a próxima vez
        }
      }
      if (Date.now() - salvo > 3000) { await a.salva(); await b.salva(); salvo = Date.now(); }
    }
    if (!rel.falhas.length) for (const [c, o] of [[a, b], [b, a]]) if (!c.conhece.includes(o.id)) c.conhece.push(o.id);
    await a.salva(); await b.salva();
    for (const c of [a, b]) await limpaLixeira(c);
    return rel;
  } finally { for (const f of solta) await f(); }
}

/** Para uma pasta copiada à mão: chave nova e índice do zero (os arquivos ficam; a próxima vez compara pelo conteúdo). */
export async function novaChave(raiz, nome) {
  const c = await abre(raiz);
  Object.assign(c, { id: randomUUID().slice(0, 8), nome, conhece: [], indice: new Map() });
  await c.salva();
  return c;
}
