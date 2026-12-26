/**
 * Sincroniza os dados de dois ORBEs, do começo ao fim:  sincronizaDados(A, B, { pasta })
 *
 * Em `pasta` ficam, por par de aparelhos, a base (como os dois ficaram da última vez) e a lixeira de 30 dias.
 * Cada lado guarda uma marca da última sincronização. Se a marca não bate (cópia restaurada, base perdida),
 * a base não vale e os dois lados só se somam. Se a energia cair entre um lado e outro, a próxima vez termina.
 */
import * as fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { junta, ErroDados } from './dados.mjs';

const h = (b) => createHash('sha256').update(b).digest('hex');
const leGz = (a) => (fs.existsSync(a) ? JSON.parse(gunzipSync(fs.readFileSync(a))) : null);
function gravaFirme(a, dados) { const f = fs.openSync(a + '.novo', 'w'); fs.writeFileSync(f, dados); fs.fsyncSync(f); fs.closeSync(f); fs.renameSync(a + '.novo', a); }
const ajuste = (e, k) => e.t.settings.find((s) => s.key === k)?.value;

async function umaVez(A, B, { pasta, confirma, soMostra, diz }) {
  const t0 = Date.now(), ea = await A.estado(), t1 = Date.now(), eb = await B.estado(), t2 = Date.now();
  const desvio = Math.abs((t1 + t2) / 2 - Date.parse(eb.agora)) > 3000 ? Math.round((t1 + t2) / 2 - Date.parse(eb.agora)) : 0; void t0;
  const ida = ajuste(ea, 'sincronia.id').id, idb = ajuste(eb, 'sincronia.id').id;
  if (ida === idb) throw new ErroDados('mesma-copia', 'Os dois aparelhos se apresentam como a mesma cópia. Nada foi feito.');
  const ka = `sincronia.com.${idb}`, kb = `sincronia.com.${ida}`, dir = path.join(pasta, `${ida}_${idb}`), arqBase = dir + '/base.json.gz', arqPend = dir + '/pendente.json.gz';
  fs.mkdirSync(dir, { recursive: true });
  const ma = ajuste(ea, ka)?.marca, mb = ajuste(eb, kb)?.marca; let base = leGz(arqBase); const pend = leGz(arqPend);
  if (pend && ma === pend.marca && mb === pend.marca) { gravaFirme(arqBase, gzipSync(JSON.stringify(pend))); base = pend; }
  const vale = (m) => m && (m === base?.marca || (pend?.de === base?.marca && [pend.marca, ...(pend.tentativas ?? [])].includes(m)));
  if (!base || !vale(ma) || !vale(mb)) { base = null; diz?.('primeiro encontro destes dois aparelhos: nada é excluído, os dois lados se somam'); }

  const la = { ...A, t: ea.t, files: ea.files }, lb = { ...B, t: eb.t, files: eb.files };
  const j = await junta(base, la, lb, { confirma, desvio, agora: new Date() }); j.par = dir;
  if (soMostra) return j;

  // Lixeira: o que vai sair de um dos lados fica guardado aqui antes
  const saem = Object.fromEntries([['A', j.paraA], ['B', j.paraB]].map(([k, o]) => [k, Object.fromEntries(Object.entries(o.apaga).filter(([, l]) => l.length))]));
  const mortos = [...j.arquivos.apagaA.map((f) => [A, f]), ...j.arquivos.apagaB.map((f) => [B, f])], lix = path.join(dir, 'lixeira', new Date().toISOString().replace(/[:.]/g, '-'));
  if (Object.values(saem).some((x) => Object.keys(x).length) || mortos.length) {
    fs.mkdirSync(lix, { recursive: true });
    for (const [l, o] of [[A, saem.A], [B, saem.B]]) if (o.page_history?.length) { const m = await l.itens(o.page_history.map((x) => x.id)); o.page_history = o.page_history.map((x) => ({ ...x, ...m.get(x.id) })); }
    gravaFirme(lix + '/linhas.json.gz', gzipSync(JSON.stringify({ [A.nome]: saem.A, [B.nome]: saem.B })));
    for (const [l, f] of mortos) { const d = await l.leArquivo(f.path), a = path.join(lix, 'arquivos', f.path); if (!d) continue; fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, d); }
  }

  // Arquivos primeiro: uma mensagem nunca chega antes do anexo dela
  const entram = { A: [], B: [] };
  for (const [k, de, para, l] of [['A', B, A, j.arquivos.paraA], ['B', A, B, j.arquivos.paraB]]) for (const f of l) {
    const d = await de.leArquivo(f.path); if (!d || d.length !== f.size_bytes) throw new ErroDados('arquivo', `Um arquivo não pôde ser lido em ${de.nome}. Nada foi alterado.`);
    if (para.gravaArquivo) { await para.gravaArquivo(f.path, d); const v = await para.leArquivo(f.path); if (!v || h(v) !== h(d)) throw new ErroDados('arquivo', `Um arquivo não chegou inteiro em ${para.nome}. Tente de novo.`); entram[k].push(f); }
    else entram[k].push({ ...f, data: d });
  }

  const nada = (o) => Object.values(o).every((x) => Object.values(x).every((l) => !l.length));
  const marca = randomUUID(), versoes = (l, o) => { const r = {}; for (const n of o.insere.page_history) { if (n.channel_id in r) continue; let u; for (const x of l.t.page_history) if (x.channel_id === n.channel_id && (!u || x.at > u.at)) u = x; r[n.channel_id] = u?.id ?? null; } return r; };
  const oa = { ...j.paraA, versoes: versoes(la, j.paraA), arquivos: { entram: entram.A, saem: j.arquivos.apagaA }, marcas: { [ka]: { marca } } };
  const ob = { ...j.paraB, versoes: versoes(lb, j.paraB), arquivos: { entram: entram.B, saem: j.arquivos.apagaB }, marcas: { [kb]: { marca } } };
  j.iguais = nada(j.paraA) && nada(j.paraB) && !Object.values(j.arquivos).some((l) => l.length);
  if (j.iguais && base && ma === base.marca && mb === base.marca) return j; // já estavam iguais
  gravaFirme(arqPend, gzipSync(JSON.stringify({ ...j.final, marca, de: base?.marca ?? null, tentativas: base && pend?.de === base.marca ? [...(pend.tentativas ?? []), pend.marca] : [] })));
  await B.aplica(ob); await A.aplica(oa);
  fs.renameSync(arqPend, arqBase);
  // Lixeira de 30 dias
  const l = path.join(dir, 'lixeira'); if (fs.existsSync(l)) for (const n of fs.readdirSync(l)) if (Date.now() - fs.statSync(path.join(l, n)).mtimeMs > 30 * 864e5) fs.rmSync(path.join(l, n), { recursive: true, force: true });
  return j;
}

/** Se alguém mexer num dos lados durante a sincronização, ela recomeça com o que passou a existir. */
export async function sincronizaDados(A, B, op) {
  for (let i = 1; ; i++) try { return await umaVez(A, B, op); } catch (e) { if (e.codigo !== 'mudou' || i === 6) throw e; op.diz?.('algo mudou no meio, lendo de novo'); await new Promise((r) => setTimeout(r, 400 * i)); }
}
