// Monta o programa do ORBE para Windows, que mora dentro da própria pasta ORBE.
//   node celular/monta.mjs <web>   e depois   node computador/monta.mjs <web> <pasta ORBE>
// Só escreve em <pasta ORBE>/programa e nos dois atalhos: os dados não são tocados. O Node usado é o desta máquina (sem downloads).
import { createRequire } from 'node:module'; import * as fs from 'node:fs'; import path from 'node:path';
const req = createRequire(import.meta.url), aqui = import.meta.dirname, raiz = path.dirname(aqui), cel = path.join(raiz, 'celular');
const [web, orbe] = process.argv.slice(2).map((x) => path.resolve(x)); if (!orbe || !fs.existsSync(path.join(web, 'orbe.js'))) throw new Error('Uso: node computador/monta.mjs <web> <pasta ORBE>');
const wp = req('next/dist/compiled/webpack/bundle5')().webpack, novo = path.join(orbe, 'programa.novo'), final = path.join(orbe, 'programa');
fs.rmSync(novo, { recursive: true, force: true }); fs.mkdirSync(novo, { recursive: true });

// Todas as rotas do site, menos a senha. A pasta "backup-pessoal" usa o mesmo código do site.
const rotas = fs.readdirSync(path.join(raiz, 'src/app/api'), { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('route.ts') && !f.startsWith('auth')).sort();
const gerado = path.join(aqui, 'rotas.gerado.ts');
fs.writeFileSync(gerado, `// Gerado por monta.mjs\n${rotas.map((f, i) => `import * as r${i} from '../src/app/api/${f.slice(0, -3)}';`).join('\n')}\nexport const ROTAS: [string, unknown][] = [\n${rotas.map((f, i) => `  ['/api/${f.replace(/\/route\.ts$/, '')}', r${i}],`).join('\n')}\n];\n`);
const p = (x) => path.join(cel, 'pecas', x), src = (x) => path.join(raiz, 'src', x);
const troca = [[src('lib/server/store/index.ts'), p('store.ts')], [src('lib/server/session.ts'), p('session.ts')], [p('cartao.ts'), src('lib/server/cartao.ts')], [path.join(cel, 'rotas.gerado.ts'), gerado]];
await new Promise((ok, ruim) => wp({
  mode: 'production', context: raiz, devtool: false, performance: { hints: false }, optimization: { minimize: false }, target: ['node', 'es2022'],
  entry: { motor: path.join(cel, 'motor.ts') }, output: { path: novo, filename: '[name].cjs', library: { type: 'commonjs2' } }, externals: { sharp: 'commonjs sharp' },
  resolve: { extensions: ['.ts', '.tsx', '.js', '.json'], alias: { '@': src('').replace(/[\\/]$/, ''), 'server-only$': p('vazio.ts'), 'next/server$': p('next-server.ts') } },
  module: { rules: [{ test: /\.tsx?$/, use: path.join(cel, 'carrega-ts.cjs') }] },
  plugins: [
    new wp.optimize.LimitChunkCountPlugin({ maxChunks: 1 }),
    new wp.NormalModuleReplacementPlugin(/./, (r) => { const c = r.createData; if (c?.resource) for (const [de, para] of troca) if (path.normalize(c.resource) === path.normalize(de)) { c.resource = para; c.context = path.dirname(para); c.request = c.request.replace(de, para); c.userRequest = para; break; } }),
  ],
}, (e, s) => (e ? ruim(e) : s.hasErrors() ? ruim(new Error(s.toString({ all: false, errors: true }))) : ok())));

for (const f of ['servidor.mjs', 'abre.mjs', 'conexao.mjs', 'pastas.mjs']) fs.writeFileSync(path.join(novo, f), fs.readFileSync(path.join(aqui, f), 'utf8').replaceAll("'../sincronia/", "'./sincronia/"));
fs.cpSync(path.join(raiz, 'sincronia'), path.join(novo, 'sincronia'), { recursive: true, filter: (f) => !/\.(test\.mjs|ts)$/.test(f) });
// O adb conversa com o celular no cabo. Pasta "platform-tools" do Android em ORBE_ADB; sem ela o ORBE funciona, só não sincroniza pelo cabo
const adb = process.env.ORBE_ADB; if (adb) { fs.mkdirSync(path.join(novo, 'adb')); for (const f of ['adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll', 'NOTICE.txt']) fs.copyFileSync(path.join(adb, f), path.join(novo, 'adb', f)); } else console.log('aviso: sem adb (ORBE_ADB)');
fs.cpSync(web, path.join(novo, 'web'), { recursive: true, filter: (f) => !/[\\/]motor\.(js|html)$/.test(f) });
const ind = path.join(novo, 'web/index.html'), h = fs.readFileSync(ind, 'utf8'), h2 = h.replace("window.__orbe='celular'", "window.__orbe='computador'").replace('window.__rede=()=>d.get.call(navigator)', ''); if (h === h2) throw new Error('index'); fs.writeFileSync(ind, h2);
fs.copyFileSync(process.execPath, path.join(novo, 'node.exe'));
// sharp (miniaturas) e o que ele precisa, só para este tipo de computador
const leva = new Set(), mod = path.join(raiz, 'node_modules'), junta = (n) => { if (leva.has(n) || !fs.existsSync(path.join(mod, n))) return; leva.add(n); const k = JSON.parse(fs.readFileSync(path.join(mod, n, 'package.json'), 'utf8')); Object.keys({ ...k.dependencies, ...(n === 'sharp' ? { [`@img/sharp-${process.platform}-${process.arch}`]: 1 } : {}) }).forEach(junta); };
junta('sharp'); for (const n of leva) fs.cpSync(path.join(mod, n), path.join(novo, 'node_modules', n), { recursive: true, dereference: true });

const velho = path.join(orbe, 'programa.anterior'); fs.rmSync(velho, { recursive: true, force: true });
if (fs.existsSync(final)) fs.renameSync(final, velho); fs.renameSync(novo, final); fs.rmSync(velho, { recursive: true, force: true });
const cmd = (acao) => `@echo off\r\n"%~dp0programa\\node.exe" "%~dp0programa\\abre.mjs" ${acao}\r\nif errorlevel 1 pause\r\n`;
fs.writeFileSync(path.join(orbe, 'Abrir ORBE.cmd'), cmd('abre')); fs.writeFileSync(path.join(orbe, 'Fechar ORBE.cmd'), cmd('fecha'));
const mb = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).reduce((a, e) => a + (e.isFile() ? fs.statSync(path.join(e.parentPath, e.name)).size : 0), 0) / 1048576;
console.log('programa', mb(final).toFixed(0) + ' MB', '| pacotes:', [...leva].join(', '));
