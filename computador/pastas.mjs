// Outro ORBE na raiz de um disco (pendrive, HD externo): deixa os dois iguais, nos dois sentidos, enquanto o disco estiver ligado.
//   Só entra cópia deste mesmo ORBE: toda cópia leva a chave "sincronia.familia". O ORBE de outra pessoa é ignorado e nem é aberto para gravação.
//   Nenhum programa do disco é executado: quem abre os dados de lá é o programa daqui. Entre uma sincronização e outra nada fica aberto, e o disco pode ser retirado.
import { createHash, timingSafeEqual } from 'node:crypto'; import { spawn } from 'node:child_process'; import * as fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { ladoCelular } from '../sincronia/lados.mjs'; import { sincronizaDados } from '../sincronia/juntar.mjs'; import { sincronizaPasta } from '../sincronia/pasta.mjs'; import { discoPasta } from '../sincronia/disco.mjs';

const chave = (r) => r.normalize('NFC').toLowerCase(), PULA = /(^|\/)(\.(lixeira|orbe|thumbnails|nomedia|trashed-[^/]*|pending-[^/]*)|desktop\.ini|thumbs\.db)(\/|$)|\.orbe-parcial$/i, SOBRA = 5e8;
const existe = (p) => fs.promises.stat(p).then(() => true, () => false), espera = (ms) => new Promise((r) => setTimeout(r, ms));
const igual = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length > 0 && x.length === y.length && timingSafeEqual(x, y); };
const pedidor = (e, k) => async (method, c, body) => { const r = await fetch(e + c, { method, body, headers: { 'x-sincronia': k } }); return { status: r.status, corpo: Buffer.from(await r.arrayBuffer()) }; };
const familiaDe = (settings) => settings.find((s) => s.key === 'sincronia.familia')?.value?.chave;

/** As pastas X:\ORBE dos discos ligados, menos a própria. */
export async function procura(minha) {
  const r = await Promise.all([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(async (l) => { const p = `${l}:\\ORBE`; return p.toLowerCase() !== minha.toLowerCase() && (await existe(path.join(p, 'dados', 'orbe.db'))) ? p : null; }));
  return r.filter(Boolean);
}
/** O ORBE daquela pasta está aberto neste computador? */
async function aberto(pasta) {
  try {
    const f = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.orbe', createHash('sha256').update(pasta.toLowerCase()).digest('hex').slice(0, 16) + '.json'), 'utf8')); if (!f.sincronia) return null;
    const r = await fetch(`http://127.0.0.1:${f.porta}/__orbe`, { headers: { 'x-orbe': f.sincronia }, signal: AbortSignal.timeout(3000) }); return r.ok ? { pede: pedidor(`http://127.0.0.1:${f.porta}`, f.sincronia), fecha: async () => {}, vivo: true } : null;
  } catch { return null; }
}
function familiaNoDisco(pasta) {
  const d = new DatabaseSync(path.join(pasta, 'dados', 'orbe.db'), { readOnly: true });
  try { return JSON.parse(d.prepare("select value from settings where key = 'sincronia.familia'").get()?.value ?? 'null')?.chave; } finally { d.close(); }
}
/** Abre os dados daquela pasta com o programa daqui, só para esta sincronização. */
function abre(pasta) {
  return new Promise((ok, ruim) => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, 'servidor.mjs')], { cwd: import.meta.dirname, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { ...process.env, ORBE_VISITA: pasta } });
    let erro = ''; p.stderr.on('data', (x) => { erro = (erro + x).slice(-2000); });
    const saiu = new Promise((r) => p.once('exit', r)), t = setTimeout(() => { p.kill(); ruim(new Error('a outra pasta não abriu a tempo')); }, 60e3);
    p.once('exit', () => { clearTimeout(t); ruim(new Error('a outra pasta não abriu: ' + (/Error: (.*)/.exec(erro)?.[1] ?? 'motivo desconhecido'))); });
    p.once('message', (m) => { clearTimeout(t); ok({ pede: pedidor(`http://127.0.0.1:${m.porta}`, m.sincronia), fecha: async () => { if (p.connected) p.disconnect(); await Promise.race([saiu, espera(15e3).then(() => p.kill())]); } }); });
  });
}

function arquivosDe(raiz) {
  const m = new Map(), anda = (d) => { for (const e of fs.readdirSync(path.join(raiz, d), { withFileTypes: true })) { const n = d ? `${d}/${e.name}` : e.name; if (PULA.test(n)) continue; if (e.isDirectory()) anda(n); else if (e.isFile()) m.set(chave(n), { k: chave(n), n, t: fs.statSync(path.join(raiz, n)).size }); } };
  anda(''); return m;
}
/**
 * Leva os arquivos novos de um lado para o outro. Nunca apaga e nunca troca um arquivo por outro.
 * antes: o que já foi visto igual nos dois. O que sumiu de um lado por fora do ORBE não volta sozinho e não some do outro.
 * No primeiro encontro os dois lados se somam; uma pasta vazia recebe tudo.
 */
export async function novosArquivos(A, B, antes, livres, diz) {
  for (const l of [A, B]) if (!fs.existsSync(l.raiz)) throw new Error('a pasta backup-pessoal não está acessível');
  const a = arquivosDe(A.raiz), b = arquivosDe(B.raiz), conhece = new Map(Object.entries(antes ?? {})), solto = new Set(livres.map(chave)), r = { copiados: 0, avisos: 0 };
  if ((!a.size || !b.size) && conhece.size) throw new Error('pasta vazia: não conta como exclusão');
  const so = (x, y) => [...x.values()].filter((f) => !y.has(f.k)), soA = so(a, b), soB = so(b, a), iguais = new Map([...a.values()].filter((f) => b.get(f.k)?.t === f.t).map((f) => [f.k, f.t]));
  // Mesmo tamanho de um que só existe do outro lado: é troca de nome feita por fora, não arquivo novo
  const tam = (l) => new Set(l.map((f) => f.t)), novo = (l, outro) => l.filter((f) => solto.has(f.k) || conhece.has(f.k) && conhece.get(f.k) !== f.t || !conhece.has(f.k) && !(f.t && outro.has(f.t)));
  for (const [de, para, l] of [[A, B, novo(soA, tam(soB))], [B, A, novo(soB, tam(soA))]]) {
    if (!l.length) continue; const s = fs.statfsSync(para.raiz), falta = l.reduce((n, f) => n + f.t, 0) - (s.bavail * s.bsize - SOBRA);
    if (falta > 0) { diz(`não cabe em ${para.nome}: faltam ${(falta / 1e9).toFixed(1)} GB para ${l.length} arquivos; não copiei nenhum`); r.avisos++; continue; }
    if (l.length > 20) diz(`copiando ${l.length} arquivos para ${para.nome}`);
    for (const f of l) try {
      const origem = path.join(de.raiz, f.n), destino = path.resolve(para.raiz, f.n), tmp = path.join(path.dirname(destino), 'copiando.orbe-parcial'); if (!destino.startsWith(path.resolve(para.raiz) + path.sep)) throw new Error('fora da pasta');
      const st = fs.statSync(origem); fs.mkdirSync(path.dirname(destino), { recursive: true }); await fs.promises.copyFile(origem, tmp); fs.utimesSync(tmp, st.atime, st.mtime);
      if (fs.statSync(tmp).size !== f.t || fs.existsSync(destino)) throw new Error('não chegou inteiro'); fs.renameSync(tmp, destino); iguais.set(f.k, f.t); r.copiados++; if (l.length <= 20) diz(`novo em ${para.nome}: ${f.n}`);
    } catch (e) { for (const x of [A, B]) if (!fs.existsSync(x.raiz)) throw new Error('o disco foi retirado'); diz(`  não copiei ${f.n.slice(0, 80)}: ${e.message.slice(0, 120)}`); r.avisos++; }
  }
  const visto = new Map(iguais); for (const [k, t] of conhece) if (!visto.has(k) && !solto.has(k) && (a.has(k) || b.has(k))) visto.set(k, t);
  r.iguais = iguais.size; r.soA = soA.filter((f) => !iguais.has(f.k)).length; r.soB = soB.filter((f) => !iguais.has(f.k)).length; r.diferentes = [...a.values()].filter((f) => b.has(f.k) && b.get(f.k).t !== f.t).length;
  return { ...r, visto: Object.fromEntries(visto) };
}

/** minha: { ORBE, pede, familia(), marca() }   →   olha(): chamar de tempos em tempos */
export function vigiaPastas({ ORBE, pede, marca, diz, leJ, poeJ }) {
  const GUARDA = path.join(ORBE, 'sincronia'), RN = path.join(ORBE, 'backup-pessoal'), vistos = new Map();
  const tamanho = (p) => fs.statSync(p, { throwIfNoEntry: false }), assina = (p) => { const s = tamanho(p); return s ? `${s.size}.${Math.round(s.mtimeMs)}` : '0'; };
  const retrato = async (p) => [await marca(), assina(path.join(RN, '.orbe/diario.jsonl')), assina(path.join(p, 'dados/orbe.db')), assina(path.join(p, 'backup-pessoal/.orbe/diario.jsonl'))].join('|');
  async function sincroniza(p, e, quieto) {
    const nome = p.slice(0, 2) + ' (outro ORBE)', eu = ladoCelular(pede, 'computador'), minha = familiaDe((await eu.estado()).t.settings); let c = await aberto(p);
    // Os dois abertos ao mesmo tempo: só um conduz
    if (c && p.toLowerCase() < ORBE.toLowerCase()) return false;
    const dela = c ? familiaDe((await ladoCelular(c.pede, nome).estado()).t.settings) : familiaNoDisco(p);
    if (!igual(minha, dela)) { e.recusado = true; diz(`${p} é outro ORBE, não uma cópia deste: não faço nada`); return false; }
    if (!quieto && !e.falhas) diz(`encontrei uma cópia deste ORBE em ${p}: sincronizando`);
    c ??= await abre(p);
    try {
      const j = await sincronizaDados(eu, ladoCelular(c.pede, nome), { pasta: GUARDA, diz }), R = path.join(p, 'backup-pessoal'), arq = path.join(j.par, 'diario.json'), est = path.join(j.par, 'arquivos.json'), n = (r) => r.insere + r.muda + r.apaga;
      const x = n(j.resumo.computador) + j.arquivos.paraA.length, y = n(j.resumo[nome]) + j.arquivos.paraB.length;
      if (!quieto && !e.falhas || x + y || j.conflitos.length) diz(`dados: computador recebeu ${x} | ${p} recebeu ${y} | mudados nos dois: ${j.conflitos.length + j.avisos.filter((a) => a.tipo === 'pagina').length}`);
      fs.mkdirSync(RN, { recursive: true }); if (!fs.existsSync(p)) throw new Error('o disco foi retirado'); fs.mkdirSync(R, { recursive: true });
      const g = await sincronizaPasta(discoPasta(RN), discoPasta(R), leJ(arq, {})); if (g.feitosA + g.feitosB) diz(`Gerenciador: ${g.feitosB} mudanças repetidas em ${p}, ${g.feitosA} no computador`); for (const a of g.avisos) diz('  ' + a);
      const f = await novosArquivos({ raiz: RN, nome: 'computador' }, { raiz: R, nome: p }, leJ(est, null), g.livres, diz); poeJ(est, f.visto); poeJ(arq, g.marca);
      if (!quieto || f.copiados) diz(`pasta backup-pessoal: ${f.iguais} iguais, ${f.copiados} copiados agora, ${f.soA} só no computador, ${f.soB} só em ${p}, ${f.diferentes} com tamanho diferente`);
    } finally { await c.fecha(); }
    return true;
  }
  return async function olha() {
    const agora = await procura(ORBE);
    for (const p of vistos.keys()) if (!agora.includes(p)) { if (vistos.get(p).em) diz(`${p} foi retirado`); vistos.delete(p); }
    for (const p of agora) {
      if (!vistos.has(p)) vistos.set(p, {}); const e = vistos.get(p); if (e.recusado || Date.now() < (e.depois ?? 0)) continue;
      try {
        const r = await retrato(p), mudou = !e.em || r !== e.r, parado = r === e.antes; e.antes = r;
        // Espera a mudança assentar por duas olhadas. De 10 em 10 minutos vê também o que chegou por fora do ORBE.
        if (mudou ? !e.em || parado : Date.now() - e.em > 6e5) { if (await sincroniza(p, e, !!e.em)) { e.em = Date.now(); if (!e.pronto) diz(`${p} está igual: pode ser retirado`); e.pronto = true; } else e.depois = Date.now() + 60e3; e.r = await retrato(p); e.aviso = ''; e.falhas = 0; }
      } catch (x) { if (x.message !== e.aviso) diz(`${p}: não terminou, vou tentar de novo: ${x.message}`); e.aviso = x.message; e.falhas = (e.falhas ?? 0) + 1; e.depois = Date.now() + Math.min(600, 15 * 2 ** (e.falhas - 1)) * 1000; }
    }
  };
}
