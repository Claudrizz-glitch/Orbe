/** Os "discos" de pasta.mjs: uma pasta deste computador e a pasta de um celular no cabo. */
import * as fs from 'node:fs/promises';
import path from 'node:path';
const OCUPADO = { EBUSY: 'está aberto em outro programa.', EPERM: 'está aberto em outro programa ou protegido.', EACCES: 'está aberto em outro programa ou protegido.', ENOENT: 'não está mais na pasta.', ENOTEMPTY: 'a pasta não está vazia.' };
const igual = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
const naLixeira = (p) => /^\.lixeira\/[0-9a-z]+-[0-9a-f]+$/.test(p);

export function discoPasta(raiz) {
  raiz = path.resolve(raiz);
  const abs = (p) => { const a = path.resolve(raiz, p); if (a !== raiz && !a.startsWith(raiz + path.sep)) throw new Error('fora da pasta'); return a; };
  const st = async (p) => { const s = await fs.lstat(abs(p)).catch((e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; }); return s && !s.isSymbolicLink() ? { pasta: s.isDirectory(), t: s.isDirectory() ? 0 : s.size, mt: Math.round(s.mtimeMs) } : null; };
  const faz = async (x) => {
    if (x.o === 'cria') await fs.mkdir(abs(x.p), { recursive: true });
    else if (x.o === 'move') {
      if (!igual(x.de, x.para) && (await st(x.para))) return 'já existe algo com esse nome no destino.';
      await fs.mkdir(path.dirname(abs(x.para)), { recursive: true }); await fs.rename(abs(x.de), abs(x.para));
    } else if (x.o === 'vazia') await fs.rmdir(abs(x.p));
    else if (x.o === 'apaga') { if (!naLixeira(x.p)) throw new Error('só a lixeira'); await fs.rm(abs(x.p), { recursive: true, force: true }); }
    return '';
  };
  return {
    info: async (ps) => { const r = []; for (const p of ps) r.push(await st(p)); return r; },
    async lista(p) {
      const r = [], anda = async (d) => { for (const e of await fs.readdir(abs(d), { withFileTypes: true }).catch((x) => { if (x.code === 'ENOENT') return []; throw x; })) { const q = d ? `${d}/${e.name}` : e.name, i = await st(q); if (!i) continue; r.push({ p: q, ...i }); if (i.pasta) await anda(q); } };
      await anda(p); return r;
    },
    async lote(ops) { const r = []; for (const x of ops) r.push(await faz(x).catch((e) => { if (OCUPADO[e.code]) return OCUPADO[e.code]; throw e; })); return r; },
    le: (p) => fs.readFile(abs(p), 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; }),
    async acrescenta(p, s) { await fs.mkdir(path.dirname(abs(p)), { recursive: true }); await fs.appendFile(abs(p), s); },
    data: (p, mt) => fs.utimes(abs(p), mt / 1000, mt / 1000),
    async escreve(p, s) { await fs.mkdir(path.dirname(abs(p)), { recursive: true }); await fs.writeFile(abs(p), s); },
  };
}

const q = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
/** roda(script) → o que o celular escreveu, já conferido até o fim. */
export function discoCelular(roda, raiz) {
  const abs = (p) => q('./' + p), em = (s) => roda(`cd ${q(raiz)} || exit 9\n${s}`), fatias = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
  const MSG = { JA: 'já existe algo com esse nome no destino.', NAO: 'não deu para mudar no celular.' };
  const faz = (x) => {
    if (x.o === 'cria') return `mkdir -p ${abs(x.p)} && echo OK || echo NAO`;
    if (x.o === 'vazia') return `rmdir ${abs(x.p)} 2>/dev/null && echo OK || echo NAO`;
    if (x.o === 'apaga') { if (!naLixeira(x.p)) throw new Error('só a lixeira'); return `rm -rf ${abs(x.p)} && echo OK || echo NAO`; }
    const pai = path.posix.dirname(x.para), mk = `mkdir -p ${abs(pai)}`;
    // Só maiúsculas mudaram: no cartão os dois nomes são o mesmo arquivo, então passa por um nome provisório
    if (igual(x.de, x.para)) return `mv ${abs(x.de)} ${abs(x.para + '.orbe-parcial')} && mv ${abs(x.para + '.orbe-parcial')} ${abs(x.para)} && echo OK || echo NAO`;
    return `if [ -e ${abs(x.para)} ]; then echo JA; elif ${mk} && mv ${abs(x.de)} ${abs(x.para)}; then echo OK; else echo NAO; fi`;
  };
  // o "find" do Android não informa o tipo: pergunta por pastas e por arquivos
  const linha = (l) => { const m = /^(\w) (\d+) (\d+)\S* (.*)$/.exec(l); return m && { pasta: m[1] === 'd', t: m[1] === 'd' ? 0 : +m[2], mt: +m[3] * 1000, p: m[4].replace(/^(\.\/)+/, '') }; };
  return {
    async info(ps) {
      const r = [];
      for (const f of fatias(ps, 200)) { const l = em(f.map((p) => `if [ -d ${abs(p)} ]; then T=d; elif [ -f ${abs(p)} ]; then T=f; else T=; fi; if [ $T ]; then stat -c "$T %s %Y ." ${abs(p)}; else echo -; fi`).join('\n')).split('\n').filter(Boolean); if (l.length !== f.length) throw new Error('resposta do celular incompleta'); for (const x of l) { const i = linha(x); r.push(i && { pasta: i.pasta, t: i.t, mt: i.mt }); } }
      return r;
    },
    lista: async (p) => em(`if [ -d ${abs(p || '.')} ]; then ${['d', 'f'].map((t) => `find ${abs(p || '.')} -mindepth 1 -type ${t} -printf '${t} %s %T@ %p\\n'`).join('; ')}; fi`).split('\n').map(linha).filter(Boolean),
    async lote(ops) { const r = []; for (const f of fatias(ops, 200)) { const l = em(f.map(faz).join('\n')).split('\n').filter(Boolean); if (l.length !== f.length) throw new Error('resposta do celular incompleta'); r.push(...l.map((x) => (x === 'OK' ? '' : MSG[x] ?? x))); } return r; },
    le: async (p) => { const s = em(`[ -f ${abs(p)} ] && cat ${abs(p)}; true`); return s || null; },
    async acrescenta(p, s) { em(`mkdir -p ${abs(path.posix.dirname(p))} && printf %s ${q(s)} >> ${abs(p)}`); },
    async escreve(p, s) { em(`mkdir -p ${abs(path.posix.dirname(p))} && printf %s ${q(s)} > ${abs(p)}`); },
  };
}
