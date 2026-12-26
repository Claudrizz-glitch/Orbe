// Quando um celular com ORBE é ligado no cabo (ou um disco com a pasta ORBE, ver pastas.mjs), deixa os dois iguais, sozinho e nos dois sentidos. Enquanto o cabo está ligado, cada mudança vai em segundos.
// Roda dentro da pasta ORBE, aberto pelo servidor.mjs. Primeiro os dados (canais, mensagens, páginas, anexos), depois a pasta "backup-pessoal":
//   o que foi feito no Gerenciador é repetido no outro lado; arquivo novo é copiado; o que sumiu por fora do ORBE nunca é apagado no outro.
// O que os dois aparelhos sabem um do outro fica em ORBE/sincronia/<este>_<outro>/. Pastas em que troca de nome feita por fora também é seguida: ORBE/sincronia/pastas.json.
import { varre, planeja } from '../sincronia/nucleo.mjs'; import { ladoCelular } from '../sincronia/lados.mjs'; import { sincronizaDados } from '../sincronia/juntar.mjs';
import { ligaCabo, PACOTE } from '../sincronia/cabo.mjs'; import { sincronizaPasta } from '../sincronia/pasta.mjs'; import { discoPasta, discoCelular } from '../sincronia/disco.mjs';
import { spawnSync } from 'node:child_process'; import * as fs from 'node:fs'; import path from 'node:path'; import { ORBE } from './abre.mjs'; import { vigiaPastas } from './pastas.mjs';

process.on('disconnect', () => process.exit(0)); // o ORBE fechou
const ADB = path.join(import.meta.dirname, 'adb/adb.exe'), RN = path.join(ORBE, 'backup-pessoal'), GUARDA = path.join(ORBE, 'sincronia'), MEU = `http://127.0.0.1:${process.env.ORBE_AQUI}`, CHAVE = process.env.ORBE_CHAVE;
fs.mkdirSync(GUARDA, { recursive: true });
const LOG = path.join(GUARDA, 'conexoes.log'), leJ = (a, d) => { try { return JSON.parse(fs.readFileSync(a, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
const poeJ = (a, x) => { fs.writeFileSync(a + '.novo', JSON.stringify(x)); fs.renameSync(a + '.novo', a); };
const diz = (...a) => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 2e6) fs.renameSync(LOG, LOG + '.antigo'); fs.appendFileSync(LOG, `${z(d.getDate())}/${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())} ${a.join(' ')}\n`); } catch { /* disco ocupado */ } };
const q = (s) => `'${s.replaceAll("'", `'\\''`)}'`, chave = (r) => r.normalize('NFC').toLowerCase(), linhas = (s) => s.trim().split('\n').filter(Boolean), PULA = /(^|\/)(\.(lixeira|orbe|thumbnails|nomedia|trashed-[^/]*|pending-[^/]*)|desktop\.ini|thumbs\.db)(\/|$)|\.orbe-parcial$/i;
const FORA = () => Object.assign(new Error('celular desconectado'), { fora: true });
let serie = '';
const adb = (...a) => spawnSync(ADB, a, { timeout: 15e3, windowsHide: true }).stdout?.toString('utf8').trim() ?? '';
function roda(script, de) {
  const r = spawnSync(ADB, ['-s', serie, 'shell', 'sh'], { input: `${de ? `cd ${q(de)} || { echo FIM:9; exit; }\n` : ''}(\n${script}\n)\necho FIM:$?\nexit\n`, maxBuffer: 1e8, timeout: 3e5, windowsHide: true });
  const s = r.stdout?.toString('utf8').replaceAll('\r', '') ?? '', m = /FIM:(\d+)\s*$/.exec(s); if (!m || m[1] === '9') throw FORA();
  if (m[1] !== '0') throw new Error('celular respondeu ' + m[1] + ': ' + s.slice(-200)); return s.slice(0, m.index);
}
const copia = (...a) => { const r = spawnSync(ADB, ['-s', serie, ...a], { timeout: 6e5, windowsHide: true }); if (r.status !== 0) throw new Error('cópia falhou: ' + String(r.stderr).slice(0, 200)); };

// ---------- dados do ORBE ----------
let par = null, RC = '', aviso = '';
const pede = async (method, c, body) => { const r = await fetch(MEU + c, { method, body, headers: { 'x-sincronia': CHAVE } }); return { status: r.status, corpo: Buffer.from(await r.arrayBuffer()) }; };
const plural = (n, um, uns) => `${n} ${n === 1 ? um : uns}`, soma = (r) => (r ? r.insere + r.muda + r.apaga : 0);
async function dados(quieto) {
  let c;
  try {
    c = await ligaCabo(ADB, serie, { diz }); const j = await sincronizaDados(ladoCelular(pede, 'computador'), c.lado, { pasta: GUARDA, diz }); par = j.par;
    const n = soma(j.resumo.computador) + j.arquivos.paraA.length, m = soma(j.resumo.celular) + j.arquivos.paraB.length;
    if (!quieto || n + m || j.conflitos.length) diz(`dados: computador recebe ${JSON.stringify(j.resumo.computador)} + ${j.arquivos.paraA.length} arquivos | celular recebe ${JSON.stringify(j.resumo.celular)} + ${j.arquivos.paraB.length} arquivos | mudados nos dois: ${j.conflitos.length + j.avisos.filter((a) => a.tipo === 'pagina').length}`);
    if (!quieto || m) await c.avisa(quieto ? '' : n + m ? `Sincronizado com o computador: ${plural(m, 'mudança recebida', 'mudanças recebidas')}, ${plural(n, 'enviada', 'enviadas')}.` : '');
  } catch (e) { if (!e.codigo || e.codigo === 'desligado') throw e; if (e.message !== aviso) diz('dados do ORBE ficaram como estavam: ' + e.message); aviso = e.message; } finally { c?.fecha(); }
}

// ---------- arquivos novos da "backup-pessoal" ----------
// Compara título e tamanho. No primeiro encontro não copia: só anota o que é igual. Nunca apaga, nunca troca um arquivo por outro.
function novos(quieto, livres) {
  const estado = path.join(par, 'arquivos.json'), solto = new Set(livres.map(chave));
  const celular = new Map(linhas(roda(`find . -type f -printf '%s %P\\n'`, RC)).map((l) => /^(\d+) (.+)$/.exec(l)).filter((m) => m && !PULA.test(m[2])).map((m) => [chave(m[2]), { n: m[2], t: +m[1] }]));
  const note = new Map(); for (const d of fs.readdirSync(RN, { recursive: true, withFileTypes: true })) if (d.isFile()) { const a = path.join(d.parentPath, d.name), n = path.relative(RN, a).replaceAll('\\', '/'); if (!PULA.test(n)) note.set(chave(n), { n, t: fs.statSync(a).size }); }
  const antes = leJ(estado, null), conhecidos = new Map(Object.entries(antes ?? {}));
  if ((!celular.size || !note.size) && conhecidos.size) throw new Error('pasta vazia: não conta como exclusão');
  const so = (x, y) => [...x].filter(([k]) => !y.has(k)).map(([k, v]) => ({ k, ...v })), soNote = so(note, celular), soCel = so(celular, note), igual = [...note].filter(([k, v]) => celular.get(k)?.t === v.t).map(([k, v]) => [k, v.t]), outro = [...note].filter(([k, v]) => celular.has(k) && celular.get(k).t !== v.t);
  let nc = 0, nn = 0; const novo = (l, aqui) => l.filter((x) => solto.has(x.k) || conhecidos.has(x.k) && conhecidos.get(x.k) !== x.t || !conhecidos.has(x.k) && ![...conhecidos].some(([k, t]) => t === x.t && !aqui.has(k))); // mesmo tamanho de um que sumiu: é troca de nome, não arquivo novo
  if (antes) {
    const vaiCel = novo(soNote, note), vaiNote = novo(soCel, celular), livre = +roda('df -k . | tail -1', RC).trim().split(/\s+/)[3] * 1024; if (vaiCel.reduce((a, x) => a + x.t, 0) > livre - 5e8) throw new Error('não cabe no cartão do celular');
    const tenta = (x, f) => { try { f(); igual.push([x.k, x.t]); return 1; } catch (e) { if (e.fora) throw e; diz(`  não copiei ${x.n.slice(0, 80)}: ${e.message.slice(0, 120)}`); return 0; } };
    for (const x of vaiCel) nc += tenta(x, () => { const p = `${RC}/${x.n}`, tmp = `${path.posix.dirname(p)}/copiando.orbe-parcial`; roda(`mkdir -p ${q(path.posix.dirname(p))}`); copia('push', path.join(RN, x.n), tmp); roda(`[ "$(stat -c %s ${q(tmp)})" = ${x.t} ] && [ ! -e ${q(p)} ] && mv ${q(tmp)} ${q(p)}`); diz('novo no celular: ' + x.n); });
    for (const x of vaiNote) nn += tenta(x, () => { const p = path.resolve(RN, x.n), tmp = path.join(path.dirname(p), 'copiando.orbe-parcial'); if (!p.startsWith(RN + path.sep)) throw new Error('fora da pasta'); fs.mkdirSync(path.dirname(p), { recursive: true }); copia('pull', '-a', `${RC}/${x.n}`, tmp); if (fs.statSync(tmp).size !== x.t || fs.existsSync(p)) throw new Error('não chegou inteiro'); fs.renameSync(tmp, p); diz('novo no computador: ' + x.n); });
  }
  // O que sumiu de um lado continua anotado: aparece no aviso e não volta sozinho. O que já era diferente no primeiro encontro não é novidade.
  const m = new Map(igual); if (!antes) for (const x of [...soNote, ...soCel]) m.set(x.k, x.t); for (const [k, t] of conhecidos) if (!m.has(k) && !solto.has(k) && (note.has(k) || celular.has(k))) m.set(k, t); poeJ(estado, Object.fromEntries(m));
  if (!quieto || nc + nn) diz(`pasta backup-pessoal: ${igual.length} iguais, ${nc + nn} copiados, ${soNote.length - nc} só no computador, ${soCel.length - nn} só no celular, ${outro.length} com tamanho diferente`);
}

// ---------- troca de nome feita por fora do ORBE (só nas pastas de pastas.json) ----------
async function nomes(p, quieto) {
  const NOTE = path.join(RN, p), CEL = `${RC}/${p}`, estado = path.join(par, `nomes-${p.replace(/\//g, '__')}.json`); if (!fs.existsSync(NOTE)) return;
  const cel = (s) => roda(s, CEL), hashes = (n) => { const r = new Map(); for (let i = 0; i < n.length; i += 40) for (const l of linhas(cel('sha256sum ' + n.slice(i, i + 40).map((x) => q('./' + x)).join(' ')))) r.set(l.slice(66).replace(/^\.\//, ''), l.slice(0, 64)); return r; };
  const lista = () => linhas(cel(`find . -type f -printf '%s %T@ %P\\n'`)).map((l) => /^(\d+) (\S+) (.+)$/.exec(l)).map((m) => ({ n: m[3], t: +m[1], m: Math.round(m[2] * 1000) }));
  const lidos = lista(), salvo = leJ(estado, null);
  const lado = (id, nome) => ({ id, nome, raiz: path.resolve(NOTE), conhece: salvo ? ['notebook', 'celular'] : [], indice: new Map(Object.entries(salvo?.[id] ?? {})), abs: (r) => path.join(NOTE, r) }), A = lado('notebook', 'computador'), B = lado('celular', 'celular');
  await varre(A);
  const mexidos = lidos.filter((x) => { const a = B.indice.get(chave(x.n)); return !(a?.h && a.t === x.t && a.m === x.m && a.n === x.n); });
  // Mesmo título e mesmo tamanho nos dois lados é o mesmo arquivo; só lê por dentro o que tem título diferente
  const mesmo = (x) => { const e = A.indice.get(chave(x.n)); return e?.h && e.t === x.t && e.n === x.n ? e.h : null; };
  const hs = new Map(mexidos.map((x) => [x.n, mesmo(x)]).filter((x) => x[1])); for (const [n, h] of hashes(mexidos.filter((x) => !hs.has(x.n)).map((x) => x.n))) hs.set(n, h);
  const vistos = new Set(lidos.map((x) => chave(x.n)));
  for (const [k, e] of B.indice) if (e.h && !vistos.has(k)) B.indice.set(k, { n: e.n, h: null, em: Date.now(), por: B.nome, v: { ...e.v, celular: (e.v.celular ?? 0) + 1 } });
  for (const x of mexidos) { const k = chave(x.n), a = B.indice.get(k); if (!hs.get(x.n)) throw new Error('não li no celular: ' + x.n); B.indice.set(k, { ...x, h: hs.get(x.n), por: B.nome, em: Math.max(x.m, (a?.em ?? 0) + 1), v: { ...a?.v, celular: (a?.v.celular ?? 0) + 1 } }); }
  const pl = planeja(A, B), emConflito = new Set(pl.conflitos.map((c) => chave(c.arquivo))), passos = pl.grupos.filter((g) => !g.some((s) => emConflito.has(s.k))).flat(), mov = [];
  for (const c of pl.conflitos) diz(`conteúdo diferente nos dois lados, deixei como está: ${c.arquivo}`);
  const recusa = (t) => diz(`há mais do que troca de nome, não mexi em nada em ${path.basename(NOTE)}: ${t}`);
  for (const c of [A, B]) {
    const saem = passos.filter((s) => s.em === c && !s.e.h && c.indice.get(s.k)?.h).map((s) => c.indice.get(s.k));
    for (const s of passos) if (s.em === c && s.e.h && c.indice.get(s.k)?.h !== s.e.h) {
      const i = c.indice.get(s.k)?.h ? -1 : saem.findIndex((x) => x.h === s.e.h); if (!s.move && i < 0) return recusa('novo ou alterado: ' + s.e.n);
      mov.push({ c, de: s.move ? c.indice.get(s.move).n : saem.splice(i, 1)[0].n, para: s.e.n, h: s.e.h });
    }
    if (saem.length) return recusa('excluído: ' + saem[0].n);
  }
  for (const m of mov.filter((m) => m.c === A)) { if (fs.existsSync(A.abs(m.para))) throw new Error('já existe: ' + m.para); fs.renameSync(A.abs(m.de), A.abs(m.para)); }
  const b = mov.filter((m) => m.c === B);
  if (b.length) {
    cel(b.map((m) => `[ -f ${q('./' + m.de)} ] && [ ! -e ${q('./' + m.para)} ] || exit 7`).join('\n') + '\n' + b.map((m) => `mv -n ${q('./' + m.de)} ${q('./' + m.para)} || exit 8`).join('\n'));
    const h = hashes(b.map((m) => m.para)); for (const m of b) if (h.get(m.para) !== m.h) throw new Error('conteúdo não confere: ' + m.para);
  }
  const datas = new Map(lista().map((x) => [chave(x.n), x.m]));
  for (const c of [A, B]) for (const s of passos) if (s.em === c && s.move) { const v = c.indice.get(s.move); c.indice.set(s.move, { n: v.n, h: null, em: v.em + 1, por: c.nome, v: { ...v.v, [c.id]: (v.v[c.id] ?? 0) + 1 } }); }
  for (const s of passos) s.em.indice.set(s.k, s.e.h ? { ...s.e, m: s.em === B ? datas.get(s.k) : fs.statSync(A.abs(s.e.n)).mtimeMs } : s.e);
  for (const k of emConflito) { A.indice.delete(k); B.indice.delete(k); }
  poeJ(estado, { notebook: Object.fromEntries(A.indice), celular: Object.fromEntries(B.indice) });
  for (const m of mov) diz(`mudou sozinho no ${m.c.nome}: ${m.de}  →  ${m.para}`); if (!mov.length && !emConflito.size && !quieto) diz(`${p}: ${datas.size} arquivos, nomes iguais`);
}

async function arquivos(quieto) {
  if (!par) return; const marca = path.join(par, 'diario.json');
  const r = await sincronizaPasta(discoPasta(RN), discoCelular((x) => roda(x), RC), leJ(marca, {}));
  if (r.feitosA + r.feitosB) diz(`Gerenciador: ${r.feitosB} mudanças repetidas no celular, ${r.feitosA} no computador`); for (const a of r.avisos) diz('  ' + a);
  novos(quieto, r.livres); poeJ(marca, r.marca); // só depois de tudo certo: se cair no meio, repete sem efeito
  for (const p of leJ(path.join(GUARDA, 'pastas.json'), [])) await nomes(p, quieto);
}

// ---------- gatilho: a conexão ----------
const DIARIO = '.orbe/diario.jsonl';
/** O que muda quando alguém usa o ORBE: [dados, arquivos] */
const olha = async () => [`${(await (await fetch(MEU + '/__orbe', { headers: { 'x-orbe': CHAVE } })).json()).marca}|${roda(`stat -c '%Y %s' ${q(path.posix.dirname(RC) + '/dados/orbe.db')}`).trim()}`, `${fs.statSync(path.join(RN, DIARIO), { throwIfNoEntry: false })?.size ?? 0}|${roda(`stat -c %s ${q(`${RC}/${DIARIO}`)} 2>/dev/null || echo 0`).trim()}`];
const TEM_CABO = fs.existsSync(ADB), pastas = vigiaPastas({ ORBE, pede, diz, leJ, poeJ, marca: async () => (await (await fetch(MEU + '/__orbe', { headers: { 'x-orbe': CHAVE } })).json()).marca });
diz('esperando um aparelho com ORBE');
let ligado = false, visto = null, antes = null, varrido = 0, procurado = 0;
for (;;) {
  if (Date.now() - procurado > 5000) { await pastas().catch((e) => diz('discos: ' + e.message)); procurado = Date.now(); }
  const s = TEM_CABO && /^(\S+)\s+device$/m.exec(adb('devices').split('\n').slice(1).join('\n').replaceAll('\r', ''))?.[1] || '';
  if (!s || s !== serie) { if (ligado) diz('desconectado'); ligado = false; if (!s) aviso = ''; serie = s; par = null; }
  if (s) try {
    if (!ligado) {
      // Do primeiro cartão que tiver a pasta ORBE com banco
      const cartao = adb('-s', serie, 'shell', `pm path ${PACOTE}`).startsWith('package:') && linhas(roda('for d in /storage/*-*/ORBE; do [ -f "$d/dados/orbe.db" ] && [ -d "$d/backup-pessoal" ] && echo "$d"; done; true'))[0];
      if (!cartao) { if (aviso !== 'sem') diz('aparelho conectado, mas sem ORBE: não faço nada'); aviso = 'sem'; }
      else { RC = cartao + '/backup-pessoal'; diz('conectou um aparelho com ORBE: sincronizando'); visto = await olha(); await dados(false); await arquivos(false); varrido = Date.now(); ligado = true; antes = null; diz('fim desta conexão: enquanto o cabo estiver ligado, sigo olhando'); }
    } else {
      // Espera a mudança assentar (duas olhadas iguais) para não pegar uma edição no meio
      const agora = await olha(), mudou = agora.map((x, i) => x !== visto[i]);
      if ((mudou[0] || mudou[1]) && antes && agora.every((x, i) => x === antes[i])) {
        if (mudou[0]) await dados(true); if (mudou[1]) { await arquivos(true); varrido = Date.now(); }
        visto = agora; antes = null; // o que a própria sincronização gravou provoca mais uma olhada, que não acha nada e não grava nada
      } else antes = agora;
      if (Date.now() - varrido > 6e5) { await arquivos(true); varrido = Date.now(); } // foto ou música que chegou por fora do ORBE
    }
  } catch (e) { if (e.message !== aviso) diz('não terminou, vou tentar de novo: ' + e.message); aviso = e.message; }
  await new Promise((r) => setTimeout(r, ligado ? 3000 : 1500));
}
