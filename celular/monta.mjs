// Monta o ORBE que roda dentro do celular, com o mesmo código do site.  node celular/monta.mjs <pasta de saída>
// Usa o empacotador que já vem com o Next e o CSS/fontes de um "npm run build" recente.
import { createRequire } from 'node:module'; import * as fs from 'node:fs'; import path from 'node:path';
const req = createRequire(import.meta.url), aqui = import.meta.dirname, raiz = path.dirname(aqui), saida = path.resolve(process.argv[2] ?? path.join(aqui, 'saida'));
const wp = req('next/dist/compiled/webpack/bundle5')().webpack;

const rotas = fs.readdirSync(path.join(raiz, 'src/app/api'), { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('route.ts'))
  .filter((f) => !/^(auth|cartao\/(arquivo|mini|entrada|local)|cartao\/route)/.test(f)).sort(); // sem senha; o cartão é lido pelo aplicativo
fs.writeFileSync(path.join(aqui, 'rotas.gerado.ts'), `// Gerado por monta.mjs\n${rotas.map((f, i) => `import * as r${i} from '../src/app/api/${f.slice(0, -3)}';`).join('\n')}\nexport const ROTAS: [string, unknown][] = [\n${rotas.map((f, i) => `  ['/api/${f.replace(/\/route\.ts$/, '')}', r${i}],`).join('\n')}\n];\n`);

const p = (x) => path.join(aqui, 'pecas', x), src = (x) => path.join(raiz, 'src', x);
const troca = [[src('lib/server/store/index.ts'), p('store.ts')], [src('lib/server/session.ts'), p('session.ts')], [src('lib/server/cartao.ts'), p('cartao.ts')]];
const base = {
  mode: 'production', context: raiz, devtool: false, performance: { hints: false }, optimization: { minimize: false },
  resolve: { extensions: ['.ts', '.tsx', '.js', '.json'], alias: { '@': src('') .replace(/[\\/]$/, ''), 'server-only$': p('vazio.ts'), 'next/server$': p('next-server.ts') } },
  module: { rules: [{ test: /\.tsx?$/, use: path.join(aqui, 'carrega-ts.cjs') }] },
  plugins: [
    new wp.NormalModuleReplacementPlugin(/^node:/, (r) => { r.request = p({ 'node:crypto': 'crypto.ts', 'node:fs/promises': 'fs.ts', 'node:path': 'path.ts' }[r.request] ?? 'vazio.ts'); }),
    new wp.NormalModuleReplacementPlugin(/./, (r) => { const c = r.createData; if (c?.resource) for (const [de, para] of troca) if (path.normalize(c.resource) === path.normalize(de)) { c.resource = para; c.context = path.dirname(para); c.request = c.request.replace(de, para); c.userRequest = para; } }),
  ],
};
const roda = (c) => new Promise((ok, ruim) => wp(c, (e, s) => (e ? ruim(e) : s.hasErrors() ? ruim(new Error(s.toString({ all: false, errors: true }))) : ok(s))));
fs.rmSync(saida, { recursive: true, force: true }); fs.mkdirSync(saida, { recursive: true });
await roda({ ...base, target: ['web', 'es2022'], entry: { orbe: path.join(aqui, 'cliente.tsx') }, output: { path: saida, filename: '[name].js', chunkFilename: '[name].js' }, plugins: [...base.plugins, new wp.DefinePlugin({ 'process.env.NODE_ENV': '"production"' })] });
await roda({ ...base, target: ['webworker', 'es2022'], entry: { motor: path.join(aqui, 'trabalhador.ts') }, output: { path: saida, filename: '[name].js' } });
await roda({ ...base, target: ['node', 'es2022'], entry: { 'motor-node': path.join(aqui, 'motor.ts') }, output: { path: path.join(aqui, 'teste'), filename: '[name].cjs', library: { type: 'commonjs2' } } });

// Aparência: exatamente o CSS e as fontes que o ORBE publicado usa
const est = path.join(raiz, process.env.ORBE_DIST || '.next', 'static'), css = fs.readdirSync(path.join(est, 'chunks')).filter((f) => f.endsWith('.css'));
if (!css.length) throw new Error('Rode "npm run build" antes: preciso do CSS pronto.');
const folha = css.map((f) => fs.readFileSync(path.join(est, 'chunks', f), 'utf8')).join('\n').replaceAll('../media/', 'fontes/');
fs.writeFileSync(path.join(saida, 'orbe.css'), folha); fs.mkdirSync(path.join(saida, 'fontes'));
for (const f of fs.readdirSync(path.join(est, 'media'))) if (folha.includes(f)) fs.copyFileSync(path.join(est, 'media', f), path.join(saida, 'fontes', f));
fs.copyFileSync(path.join(raiz, 'public/icon.svg'), path.join(saida, 'icon.svg')); fs.cpSync(path.join(raiz, 'modelos'), path.join(saida, 'modelos'), { recursive: true });
const classes = [...new Set([...folha.matchAll(/\.([\w-]+_variable)\b/g)].map((m) => m[1]))].join(' ');
fs.writeFileSync(path.join(saida, 'index.html'), `<!doctype html><html lang="pt-BR" data-theme="dark" class="${classes}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#07080c"><meta name="color-scheme" content="dark"><title>ORBE</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/orbe.css">
<script>{const d=Object.getOwnPropertyDescriptor(Navigator.prototype,'onLine');window.__rede=()=>d.get.call(navigator)}window.__orbe='celular';Object.defineProperty(navigator,'onLine',{get:()=>true});addEventListener('offline',e=>e.stopImmediatePropagation(),true)/* o ORBE está aqui dentro: não depende de internet */</script></head><body><div id="orbe" style="display:contents"></div><script src="/orbe.js"></script></body></html>`);
fs.writeFileSync(path.join(saida, 'motor.html'), '<!doctype html><meta charset="utf-8"><script>const w=new Worker("/motor.js"+location.hash);w.onerror=e=>console.error("worker",e.message,e.lineno)</script>');
console.log('pronto em', saida); for (const f of fs.readdirSync(saida)) console.log(' ', f, Math.round(fs.statSync(path.join(saida, f)).size / 1024) + ' KB');
