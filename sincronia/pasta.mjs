/**
 * Mexer na pasta "backup-pessoal": criar pasta, renomear, mover, excluir para a lixeira e trazer de volta.
 * As mesmas regras valem no computador e no celular; muda só o "disco" (quem toca nos arquivos).
 * Cada mudança fica anotada em .orbe/diario.jsonl dentro da própria pasta. Quando dois ORBEs se encontram, um repete o que o outro fez.
 * Excluir nunca apaga: leva para .lixeira, onde fica 30 dias.
 *
 * Disco (caminhos a partir da pasta, com "/"):
 *   info(ps)  → [{ pasta, t, mt } | null]       lista(p) → [{ p, pasta, t, mt }] tudo abaixo de p, inclusive o que começa com ponto
 *   lote(ops) → ['' | 'motivo'], em ordem       le(p) → texto | null       acrescenta(p, s)       escreve(p, s)
 *   data(p, mt) → acerta a data do arquivo (só na própria pasta deste aparelho)
 *   ops: { o: 'cria', p } { o: 'move', de, para } (cria as pastas; recusa se já existir) { o: 'vazia', p } (tira só se vazia) { o: 'apaga', p } (só dentro de .lixeira)
 */
export const DIARIO = '.orbe/diario.jsonl', LIXEIRA = '.lixeira', ENTRADA = '.orbe/entrada', DIAS = 30;
export class ErroPasta extends Error {}
const DIA = 864e5, falha = (m) => { throw new ErroPasta(m); };
export const chaveDe = (p) => p.normalize('NFC').toLowerCase();
const nomeDe = (p) => p.slice(p.lastIndexOf('/') + 1), paiDe = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/'))), une = (a, b) => (a ? `${a}/${b}` : b);
const dentro = (p, pasta) => chaveDe(p).startsWith(chaveDe(pasta) + '/');
const VELHO = /^[0-9a-z]{6,12}-[0-9a-f]{8}$/, partes = (n) => { const j = n.lastIndexOf('.'); return j > 0 ? [n.slice(0, j), n.slice(j)] : [n, '']; };

/** Caminho que já existe na pasta. Nada fora dela, nem as áreas do ORBE. */
export function caminho(p, raizVale = false) {
  if (typeof p !== 'string' || p.length > 2000 || p.includes('\\') || p.includes('\0') || /^[a-z]:/i.test(p)) falha('Caminho inválido.');
  if (!p) return raizVale ? '' : falha('Escolha um arquivo ou uma pasta.');
  if (p.split('/').some((s) => !s || s.startsWith('.'))) falha('Caminho inválido.');
  return p;
}
/** Nome novo: só o que Windows e Android aceitam. */
export function nomeNovo(n) {
  n = String(n ?? '').normalize('NFC').trim();
  if (!n) falha('Escreva um nome.');
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) falha('O nome não pode ter \\ / : * ? " < > |');
  if (n.startsWith('.') || n.endsWith('.')) falha('O nome não pode começar nem terminar com ponto.');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) falha('O Windows não aceita esse nome.');
  if (new TextEncoder().encode(n).length > 200) falha('O nome é grande demais.');
  return n;
}
/** O mesmo id que a leitura da pasta dá a cada arquivo. */
export async function idDe(p) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(chaveDe(p))));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const arquivosDe = async (d, p) => (await d.lista(p)).filter((x) => !x.pasta);
const novaChave = () => `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const anota = (d, l) => d.acrescenta(DIARIO, l.map((x) => JSON.stringify({ id: crypto.randomUUID(), em: Date.now(), ...x }) + '\n').join(''));
async function um(d, op) { const [e] = await d.lote([op]); if (e) falha(e); }
/** Sem os que já vão junto com uma pasta escolhida. */
function escolhidos(l) {
  if (!Array.isArray(l) || !l.length || l.length > 20000) falha('Escolha um arquivo ou uma pasta.');
  const u = [...new Map(l.map((p) => [chaveDe(caminho(p)), p])).values()];
  const ks = new Set(u.map(chaveDe));
  return u.filter((p) => { for (let a = paiDe(chaveDe(p)); a; a = paiDe(a)) if (ks.has(a)) return false; return true; });
}

async function troca(d, pares) {
  const ids = {}, caminhos = {}, feitos = [], erros = [];
  const de = await d.info(pares.map((x) => x[0]));
  for (let i = 0; i < pares.length; i++) {
    const [a, b] = pares[i], x = de[i];
    if (a === b) continue;
    if (!x) { erros.push(`${nomeDe(a)}: não está mais na pasta.`); continue; }
    if (x.pasta && dentro(b, a)) { erros.push(`${nomeDe(a)}: uma pasta não cabe dentro dela mesma.`); continue; }
    const arqs = x.pasta ? await arquivosDe(d, a) : [{ p: a }];
    const [e] = await d.lote([{ o: 'move', de: a, para: b }]);
    if (e) { erros.push(`${nomeDe(a)}: ${e}`); continue; }
    caminhos[a] = b;
    for (const f of arqs) { const n = b + f.p.slice(a.length), [v, w] = [await idDe(f.p), await idDe(n)]; if (v !== w) ids[v] = w; }
    feitos.push({ acao: 'move', de: a, para: b, pasta: x.pasta ? 1 : 0, t: x.pasta ? 0 : x.t });
  }
  if (feitos.length) await anota(d, feitos);
  if (!feitos.length && erros.length) falha(erros[0]);
  return { ids, caminhos, feitos: feitos.length, erros };
}

export async function lixeira(d) {
  const l = await d.lista(LIXEIRA), saida = [];
  for (const k of new Set(l.map((x) => x.p.split('/')[1]))) {
    if (!VELHO.test(k)) continue;
    let i; try { i = JSON.parse(await d.le(`${LIXEIRA}/${k}/info.json`)); } catch { continue; }
    if (i && typeof i.p === 'string' && Number(i.quando) > 0) saida.push({ k, p: i.p, pasta: !!i.pasta, quando: Number(i.quando), n: Number(i.n) || 0, t: Number(i.t) || 0 });
  }
  return saida.sort((a, b) => b.quando - a.quando);
}
/** Depois de 30 dias o que está na lixeira sai de vez. */
export async function venceLixeira(d, agora = Date.now()) {
  const v = (await lixeira(d)).filter((x) => agora - x.quando > DIAS * DIA);
  if (v.length) await d.lote(v.map((x) => ({ o: 'apaga', p: `${LIXEIRA}/${x.k}` })));
  return v.length;
}

export async function mexe(d, b) {
  switch (b?.acao) {
    case 'cria': {
      const p = une(caminho(b.em ?? '', true), nomeNovo(b.nome));
      if ((await d.info([p]))[0]) falha('Já existe algo com esse nome aqui.');
      await um(d, { o: 'cria', p }); await anota(d, [{ acao: 'cria', p }]);
      return { p };
    }
    case 'renomeia': {
      const a = caminho(b.p), n = une(paiDe(a), nomeNovo(b.nome));
      return { ...(await troca(d, [[a, n]])), p: n };
    }
    case 'move': {
      const para = caminho(b.para ?? '', true);
      if (para && !(await d.info([para]))[0]?.pasta) falha('A pasta de destino não existe mais.');
      return troca(d, escolhidos(b.itens).map((p) => [p, une(para, nomeDe(p))]));
    }
    case 'exclui': {
      const l = escolhidos(b.itens), de = await d.info(l), feitos = [], erros = [];
      for (let i = 0; i < l.length; i++) {
        const p = l[i], x = de[i]; if (!x) continue;
        const arqs = x.pasta ? await arquivosDe(d, p) : [{ p, t: x.t }], k = novaChave(), info = { p, pasta: x.pasta ? 1 : 0, quando: Date.now(), n: arqs.length, t: arqs.reduce((a, f) => a + f.t, 0) };
        await d.escreve(`${LIXEIRA}/${k}/info.json`, JSON.stringify(info));
        const [e] = await d.lote([{ o: 'move', de: p, para: `${LIXEIRA}/${k}/c/${nomeDe(p)}` }]);
        if (e) { await d.lote([{ o: 'apaga', p: `${LIXEIRA}/${k}` }]); erros.push(`${nomeDe(p)}: ${e}`); continue; }
        feitos.push({ acao: 'exclui', k, p, pasta: info.pasta, arquivos: arqs.map((f) => [f.p, f.t]) });
      }
      if (feitos.length) await anota(d, feitos);
      if (!feitos.length && erros.length) falha(erros[0]);
      await venceLixeira(d).catch(() => {});
      return { feitos: feitos.length, ks: feitos.map((x) => x.k), erros };
    }
    // Arquivo editado no ORBE. Já chegou inteiro em .orbe/entrada; aqui ele vira uma cópia ao lado ou toma o lugar do original, que vai para a lixeira
    case 'salva': {
      const p = caminho(b.p), [x] = await d.info([p]), de = `${ENTRADA}/${b.de}`, [ini, ext0] = partes(nomeDe(p)), ext = b.ext ? `.${b.ext}` : ext0;
      if (!x || x.pasta) falha('O original não está mais na pasta.');
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(b.de) || (ext && !/^\.[a-z0-9]{1,8}$/i.test(ext))) falha('Pedido inválido.');
      const [e] = await d.info([de]); if (!e || e.pasta) falha('O arquivo editado não chegou. Tente de novo.');
      if (Number(b.mt) > 0) await d.data(de, Number(b.mt)); // continua no lugar dele na linha do tempo
      if (b.modo === 'substitui') {
        if (ext.toLowerCase() !== ext0.toLowerCase()) falha('Este formato só pode ser salvo como cópia.');
        const r = await mexe(d, { acao: 'exclui', itens: [p] }); if (!r.feitos) falha(r.erros[0] ?? 'Não consegui guardar o original.');
        const [m] = await d.lote([{ o: 'move', de, para: p }]);
        if (m) { await mexe(d, { acao: 'restaura', ks: r.ks }); falha(m); }
        await anota(d, [{ acao: 'salva', p, t: e.t }]);
        return { p, id: await idDe(p), t: e.t, ks: r.ks };
      }
      let base = ini.replace(/ \(editado( \d+)?\)$/, '') || ini; while (new TextEncoder().encode(base).length > 170) base = [...base].slice(0, -1).join('');
      let para; for (let v = 1; ; v++) { para = une(paiDe(p), `${base.trimEnd()} (editado${v > 1 ? ' ' + v : ''})${ext}`); if (!(await d.info([para]))[0]) break; }
      await um(d, { o: 'move', de, para }); await anota(d, [{ acao: 'salva', p: para, t: e.t }]);
      return { p: para, id: await idDe(para), t: e.t };
    }
    case 'restaura': {
      const l = (await lixeira(d)).filter((x) => (b.ks ?? []).includes(x.k)), feitos = [], erros = [];
      for (const x of l) {
        let para = x.p; const n = nomeDe(para), [ini, ext] = x.pasta ? [n, ''] : partes(n);
        for (let v = 1; (await d.info([para]))[0]; v++) para = une(paiDe(x.p), `${ini} (restaurado${v > 1 ? ' ' + v : ''})${ext}`);
        const [e] = await d.lote([{ o: 'move', de: `${LIXEIRA}/${x.k}/c/${n}`, para }]);
        if (e) { erros.push(`${n}: ${e}`); continue; }
        await d.lote([{ o: 'apaga', p: `${LIXEIRA}/${x.k}` }]);
        feitos.push({ acao: 'restaura', k: x.k, para });
      }
      if (feitos.length) await anota(d, feitos);
      if (!feitos.length) falha(erros[0] ?? 'Isso não está mais na lixeira.');
      return { feitos: feitos.length, erros };
    }
    case 'lixeira': await venceLixeira(d).catch(() => {}); return { itens: await lixeira(d) };
    // De vez, só neste aparelho: no outro, a cópia vence sozinha
    case 'esvazia': {
      const l = (await lixeira(d)).filter((x) => (b.ks ?? []).includes(x.k));
      if (l.length) await d.lote(l.map((x) => ({ o: 'apaga', p: `${LIXEIRA}/${x.k}` })));
      return { feitos: l.length };
    }
    case 'propriedades': {
      const p = caminho(b.p), [x] = await d.info([p]); if (!x) falha('Não está mais na pasta.');
      if (!x.pasta) return { p, pasta: false, t: x.t, mt: x.mt };
      const l = await d.lista(p), f = l.filter((y) => !y.pasta);
      return { p, pasta: true, t: f.reduce((a, y) => a + y.t, 0), n: f.length, pastas: l.length - f.length, mt: x.mt };
    }
    default: falha('Pedido desconhecido.');
  }
}

// ---------- entre dois ORBEs ----------
async function pendentes(d, ultimo) {
  const l = ((await d.le(DIARIO)) ?? '').split('\n').flatMap((s) => { try { return s ? [JSON.parse(s)] : []; } catch { return []; } }); // linha cortada por falta de energia: ignora
  const i = ultimo ? l.findIndex((x) => x.id === ultimo) : -1;
  return { novas: l.slice(i + 1), todas: new Set(l.map((x) => x.id)), ultimo: l.at(-1)?.id ?? ultimo ?? null };
}
/** Repete em "d" o que foi feito no outro. O que não bate (mudou aqui também) fica como está e volta no aviso. */
async function repete(d, l) {
  const r = { feitos: 0, avisos: [], livres: [] };
  for (const x of l) try {
    if (x.acao === 'cria') { caminho(x.p); if (!(await d.info([x.p]))[0]) { await um(d, { o: 'cria', p: x.p }); r.feitos++; } }
    else if (x.acao === 'move') {
      caminho(x.de); caminho(x.para);
      const [a, b] = await d.info([x.de, x.para]), mesma = chaveDe(x.de) === chaveDe(x.para);
      if (a && a.pasta === !!x.pasta && (a.pasta || a.t === x.t) && (!b || mesma)) { await um(d, { o: 'move', de: x.de, para: x.para }); r.feitos++; }
      else if (a) r.avisos.push(`${x.de} → ${x.para}: mudou nos dois lados, deixei como estava`);
      else if (!b) r.livres.push(x.para); // não existe aqui com nenhum nome: pode vir como arquivo novo
    } else if (x.acao === 'exclui') {
      if (!VELHO.test(x.k)) throw new ErroPasta('Lixeira inválida.');
      caminho(x.p); const l2 = x.arquivos.filter(([p]) => (p === x.p || dentro(p, x.p)) && !p.includes('\\') && !p.split('/').some((n) => !n || n === '.' || n === '..'));
      const i = await d.info(l2.map((f) => f[0])), vao = l2.filter((f, j) => i[j] && !i[j].pasta && i[j].t === f[1]), dif = l2.filter((f, j) => i[j] && i[j].t !== f[1]);
      if (vao.length) {
        await d.escreve(`${LIXEIRA}/${x.k}/info.json`, JSON.stringify({ p: x.p, pasta: x.pasta, quando: x.em, n: vao.length, t: vao.reduce((a, f) => a + f[1], 0) }));
        const c = `${LIXEIRA}/${x.k}/c/`, corta = paiDe(x.p) ? paiDe(x.p).length + 1 : 0, e = await d.lote(vao.map(([p]) => ({ o: 'move', de: p, para: c + p.slice(corta) })));
        e.forEach((m, j) => m && r.avisos.push(`${vao[j][0]}: ${m}`)); r.feitos++;
      }
      for (const f of dif) r.avisos.push(`${f[0]}: excluído no outro aparelho, mas mudou aqui; ficou`);
      if (x.pasta && (await d.info([x.p]))[0]) await d.lote([...(await d.lista(x.p)).filter((y) => y.pasta).map((y) => y.p).sort((a, b) => b.length - a.length), x.p].map((p) => ({ o: 'vazia', p })));
    } else if (x.acao === 'salva') {
      caminho(x.p); const [b] = await d.info([x.p]);
      if (!b) r.livres.push(x.p); // o conteúdo novo vem como arquivo
      else if (b.pasta || b.t !== x.t) r.avisos.push(`${x.p}: editado no outro aparelho, mas mudou aqui também; deixei como estava`);
    } else if (x.acao === 'restaura') {
      if (!VELHO.test(x.k)) throw new ErroPasta('Lixeira inválida.');
      caminho(x.para); const c = `${LIXEIRA}/${x.k}/c`, l2 = await arquivosDe(d, c);
      if (l2.length) {
        const e = await d.lote(l2.map((f) => ({ o: 'move', de: f.p, para: x.para + f.p.slice(c.length + 1).replace(/^[^/]+/, '') })));
        if (e.every((m) => !m)) await d.lote([{ o: 'apaga', p: `${LIXEIRA}/${x.k}` }]); else r.avisos.push(`${x.para}: parte continua na lixeira`);
        r.feitos++;
      }
    }
  } catch (e) { if (!(e instanceof ErroPasta)) throw e; r.avisos.push(`${x.p ?? x.para ?? x.acao}: ${e.message}`); }
  return r;
}
/** marca: { a, b } = até onde o diário de cada lado já foi repetido no outro. */
export async function sincronizaPasta(A, B, marca = {}) {
  const pa = await pendentes(A, marca.a), pb = await pendentes(B, marca.b);
  // O que o outro já tem no diário já aconteceu lá (é cópia desta pasta, ou veio por um terceiro aparelho)
  pa.novas = pa.novas.filter((x) => !pb.todas.has(x.id)); pb.novas = pb.novas.filter((x) => !pa.todas.has(x.id));
  const emB = await repete(B, pa.novas), emA = await repete(A, pb.novas);
  // Cada um passa a contar também o que recebeu: assim a mudança segue adiante para um terceiro aparelho
  for (const [d, l] of [[B, pa.novas], [A, pb.novas]]) if (l.length) await d.acrescenta(DIARIO, l.map((x) => JSON.stringify(x) + '\n').join(''));
  return { marca: { a: pa.ultimo, b: pb.ultimo }, feitosA: emA.feitos, feitosB: emB.feitos, avisos: [...emA.avisos, ...emB.avisos], livres: [...emA.livres, ...emB.livres] };
}
