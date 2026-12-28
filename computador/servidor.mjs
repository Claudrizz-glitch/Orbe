// O ORBE para Windows: roda de dentro da pasta ORBE, sem instalar nada, sem internet e sem outro servidor.
//   <pasta ORBE>/programa/servidor.mjs   dados em ../dados, miniaturas em ../miniaturas, arquivos pessoais em ../backup-pessoal
// Só este computador alcança (127.0.0.1), e só pelo endereço do próprio ORBE.
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'; import * as fs from 'node:fs'; import path from 'node:path';
import { Readable } from 'node:stream'; import { pipeline } from 'node:stream/promises';
import { spawn, spawnSync } from 'node:child_process'; import { gzipSync } from 'node:zlib';
import { ORBE, FICHA, leFicha, casa as qualCasa } from './abre.mjs';

const VISITA = !!process.env.ORBE_VISITA, aqui = import.meta.dirname, WEB = path.join(aqui, 'web'), dados = path.join(ORBE, 'dados'), arquivos = path.join(dados, 'arquivos'), pessoal = path.join(ORBE, 'backup-pessoal'), minis = path.join(ORBE, 'miniaturas'), COPIAS = path.join(ORBE, 'copias');
/** O que falhou e quando. Só caminhos, nunca conteúdo. */
function anota(t) {
  const f = path.join(ORBE, 'registro.txt'), d = new Date(), z = (n) => String(n).padStart(2, '0');
  try { if (fs.existsSync(f) && fs.statSync(f).size > 2e5) fs.renameSync(f, path.join(ORBE, 'registro-antigo.txt')); fs.appendFileSync(f, `${z(d.getDate())}/${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())} computador: ${String(t).replace(/[\r\n]+/g, ' ').slice(0, 600)}\r\n`); } catch { /* pasta fora */ }
}
process.on('uncaughtException', (e) => { anota(e.stack ?? e); console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { anota(e?.stack ?? e); });

// Na dúvida, para: nunca começa um ORBE vazio ao lado de dados que já existem
const banco = path.join(dados, 'orbe.db');
if (!fs.existsSync(banco) && fs.existsSync(arquivos) && fs.readdirSync(arquivos).length) throw new Error('A pasta ORBE tem arquivos, mas falta o banco (dados/orbe.db). Nada foi alterado.');
for (const d of [arquivos, pessoal, minis]) fs.mkdirSync(d, { recursive: true });
process.env.ORBE_CARTAO = pessoal; process.env.ORBE_MINIATURAS = minis; process.env.ORBE_MODELOS = path.join(WEB, 'modelos'); process.env.NODE_ENV = 'production'; delete process.env.VERCEL;

// ---------- banco e arquivos ----------
const db = new DatabaseSync(banco);
// Um programa por vez neste banco; cada gravação só termina quando está mesmo no disco (a pasta pode estar num pendrive)
db.exec('pragma busy_timeout=3000; pragma locking_mode=exclusive; pragma journal_mode=truncate; pragma synchronous=full; pragma foreign_keys=on; begin exclusive; commit');
const prontas = new Map();
function prepara(s) {
  let q = prontas.get(s); if (q) return q;
  q = db.prepare(s); q.setReturnArrays(true); if (prontas.size > 300) prontas.clear(); prontas.set(s, q); return q;
}
const arquivo = (c) => { if (typeof c !== 'string' || !/^[A-Za-z0-9._\-/ ]+$/.test(c) || c.includes('..') || c.startsWith('/')) throw new Error('Caminho inválido.'); return path.join(arquivos, c); };
function escreve(f, b, modo) { const h = fs.openSync(f, modo); try { fs.writeFileSync(h, b); fs.fsyncSync(h); } finally { fs.closeSync(h); } }
const ponte = {
  /** Tudo ou nada. */
  async sql(passos) {
    db.exec('begin immediate');
    try { const r = passos.map(({ s, p = [] }) => { const q = prepara(s); if (/^select/i.test(s)) return q.all(...p); q.run(...p); return []; }); db.exec('commit'); return r; }
    catch (e) { if (db.isTransaction) db.exec('rollback'); throw e; }
  },
  async grava(c, b, mais) {
    const f = arquivo(c); fs.mkdirSync(path.dirname(f), { recursive: true });
    if (mais) escreve(f, b, 'a'); else { escreve(f + '.parcial', b, 'w'); fs.renameSync(f + '.parcial', f); }
  },
  le: (c) => fs.promises.readFile(arquivo(c)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }),
  async copia(a, b) { await ponte.grava(b, fs.readFileSync(arquivo(a)), false); },
  /** Nada some na hora: fica 30 dias em copias/apagados. */
  async apaga(c) { const f = arquivo(c); if (!fs.existsSync(f)) return; const d = path.join(COPIAS, 'apagados', new Date().toLocaleDateString('sv-SE'), `${Date.now().toString(36)}-${c.replaceAll('/', '__').slice(-140)}`); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.renameSync(f, d); },
  async disco() { throw new Error('No computador a pasta é lida direto.'); },
  async modelo(n) { if (!/^[a-z]+\.html$/.test(n)) throw new Error('modelo'); return fs.promises.readFile(path.join(WEB, 'modelos', n)); },
};
const motor = createRequire(import.meta.url)('./motor.cjs'); motor.ligaPonte(ponte); await motor.prepara();

// Uma pasta copiada é outro aparelho: ganha identidade própria, senão os dois se apresentariam como o mesmo na sincronização.
{
  const casa = JSON.stringify({ v: qualCasa() });
  const [[tem], [id]] = await ponte.sql([{ s: "select value from settings where key = 'sincronia.casa'" }, { s: "select value from settings where key = 'sincronia.id'" }]);
  if (tem?.[0] !== casa) {
    const ja = new Date().toISOString(), poe = 'insert into settings (key, value, updated_at) values (?, ?, ?) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at';
    await ponte.sql([{ s: "delete from settings where key like 'sincronia.com.%'" }, { s: poe, p: ['sincronia.id', JSON.stringify({ id: randomUUID() }), ja] }, { s: poe, p: ['sincronia.casa', casa, ja] }]);
    if (id) anota('esta pasta é uma cópia: passou a ser um aparelho novo na sincronização');
  }
  // Toda cópia leva esta chave: é por ela que dois ORBEs sabem que são da mesma pessoa. Nunca sai na sincronização.
  await ponte.sql([{ s: "insert into settings (key, value, updated_at) values ('sincronia.familia', ?, ?) on conflict (key) do nothing", p: [JSON.stringify({ chave: randomBytes(32).toString('hex') }), new Date().toISOString()] }]);
}

// ---------- respostas ----------
const SEGURO = { 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()' };
const erro = (r, s, t) => { const b = Buffer.from(JSON.stringify({ error: t })); r.writeHead(s, { ...SEGURO, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': b.length }).end(b); };
const TIPO = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff' };
function doApp(q, r, n, mais = {}) {
  const f = path.join(WEB, n); let b; try { b = fs.readFileSync(f); } catch { return erro(r, 404, 'Não encontrado.'); }
  const e = n.split('.').pop();
  r.writeHead(200, { ...SEGURO, 'content-type': `${TIPO[e] ?? 'application/octet-stream'}${/js|css|html|svg/.test(e) ? '; charset=utf-8' : ''}`, 'cache-control': n.startsWith('fontes/') ? 'private, max-age=31536000, immutable' : 'no-cache', 'Content-Length': b.length, ...mais }).end(q.method === 'HEAD' ? undefined : b);
}
/** Anexos e páginas saem direto do disco, inteiros ou em partes. */
async function doDisco(q, r, f, cab) {
  const st = await fs.promises.stat(f).catch(() => null); if (!st?.isFile()) return erro(r, 404, 'O arquivo não está na pasta do ORBE.');
  let de = 0, ate = st.size - 1, s = 200; const m = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range ?? '');
  cab['accept-ranges'] = 'bytes';
  if (m && (m[1] || m[2])) {
    if (m[1]) { de = +m[1]; if (m[2]) ate = Math.min(ate, +m[2]); } else de = Math.max(0, st.size - +m[2]);
    if (de > ate) return void r.writeHead(416, { ...SEGURO, 'Content-Range': `bytes */${st.size}` }).end();
    s = 206; cab['content-range'] = `bytes ${de}-${ate}/${st.size}`;
  }
  cab['content-length'] = String(Math.max(0, ate - de + 1)); r.writeHead(s, { ...SEGURO, ...cab });
  if (q.method === 'HEAD' || !st.size) return void r.end();
  await pipeline(fs.createReadStream(f, { start: de, end: ate, highWaterMark: 1 << 18 }), r);
}
const LIMITE = 48 << 20;
async function corpo(q) { const p = []; let n = 0; for await (const x of q) { n += x.length; if (n > LIMITE) throw Object.assign(new Error('grande'), { grande: true }); p.push(x); } return Buffer.concat(p); }
const igual = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// ---------- pedidos ----------
const antes = VISITA ? null : leFicha(), chave = antes?.chave ?? randomBytes(32).toString('hex'), sincronia = randomBytes(32).toString('hex'), SINC = '/api/celular/sincronia/';
let porta, COOKIE, conexao, fechando = false;
async function pedido(q, r) {
  if (![`127.0.0.1:${porta}`, `localhost:${porta}`].includes(q.headers.host) || !q.url.startsWith('/')) return erro(r, 403, 'Recusado.');
  const endereco = 'http://' + q.headers.host, u = new URL(q.url, endereco), c = u.pathname, le = q.method === 'GET' || q.method === 'HEAD';
  if (c === '/__orbe') { // o atalho conversa por aqui
    if (!igual(q.headers['x-orbe'], sincronia)) return erro(r, 403, 'Recusado.');
    r.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }).end(JSON.stringify({ marca: `${process.pid}.${db.prepare('select total_changes() n').get().n}` })); if (q.method === 'POST') fecha(); return;
  }
  if (le && (c === '/' || c === '/login')) return doApp(q, r, 'index.html', { 'cache-control': 'no-store', 'Set-Cookie': `${COOKIE}=${chave}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` });
  // Neste endereço podia morar o ORBE antigo, que guardava uma cópia da tela no navegador: ela sai sozinha
  if (le && c === '/sw.js') return void r.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end("addEventListener('install',()=>skipWaiting());addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('orbe-'))await caches.delete(k);await registration.unregister();for(const c of await clients.matchAll({type:'window'}))c.navigate(c.url).catch(()=>{})})()))");
  if (le && /^\/(orbe\.js|orbe\.css|icon\.svg|fontes\/[\w.-]+)$/.test(c)) return doApp(q, r, c.slice(1));
  if (!c.startsWith('/api/')) return erro(r, 404, 'Não encontrado.');
  const sinc = c.startsWith(SINC), meu = (q.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (sinc ? !igual(q.headers['x-sincronia'], sincronia) : !igual(meu, chave)) return erro(r, 401, 'Abra pelo atalho do ORBE.');
  if (!sinc && !le && q.headers.origin !== endereco) return erro(r, 403, 'Recusado.');
  if (Number(q.headers['content-length'] ?? 0) > LIMITE) return erro(r, 413, 'Grande demais.');
  const b = await corpo(q);
  if (c === '/api/celular/registro') { if (q.method === 'POST' && b.length <= 2000) anota('tela: ' + b); return void r.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'); }
  if (c === '/api/auth/logout') return void r.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  if (c === SINC + 'arquivo') {
    const n = u.searchParams.get('c'), f = arquivo(n); if (le) return doDisco(q, r, f, { 'content-type': 'application/octet-stream' });
    const de = Number(u.searchParams.get('de')); if (de > 0 && (fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0) !== de) return erro(r, 400, 'Parte fora de ordem.');
    await ponte.grava(n, b, de > 0); return void r.writeHead(200).end('{}');
  }
  if (c === SINC + 'fim') return void r.writeHead(200).end('{}');
  const h = Object.fromEntries(Object.entries(q.headers).filter(([k, v]) => k !== 'cookie' && typeof v === 'string'));
  const x = await motor.atende(q.method === 'HEAD' ? 'GET' : q.method, endereco + q.url, h, b), cab = Object.fromEntries(x.headers), direto = cab['x-orbe-arquivo'];
  delete cab['x-orbe-arquivo'];
  if (direto) return doDisco(q, r, arquivo(decodeURIComponent(direto)), cab);
  if (x.status >= 500) anota(`${q.method} ${c}: ${x.status}`);
  r.writeHead(x.status, { ...SEGURO, ...cab });
  if (!x.body || q.method === 'HEAD') { await x.body?.cancel(); return void r.end(); }
  await pipeline(Readable.fromWeb(x.body), r);
}
const servidor = createServer((q, r) => { pedido(q, r).catch((e) => {
  if (e.code === 'ERR_STREAM_PREMATURE_CLOSE' || e.code === 'ECONNRESET' || r.destroyed) return; // a tela desistiu do pedido
  anota(`${q.method} ${q.url.split('?')[0]}: ${e.message}`); if (r.headersSent) r.destroy(); else erro(r, e.grande ? 413 : 500, e.grande ? 'Grande demais.' : 'Erro interno no ORBE.');
}); });
function fecha() {
  if (fechando) return; fechando = true;
  servidor.close(); setTimeout(() => servidor.closeAllConnections(), 1500).unref();
  setTimeout(() => {
    conexao?.kill(); if (VISITA) { try { db.close(); } catch { /* já fechado */ } process.exit(0); } const adb = path.join(aqui, 'adb/adb.exe'); if (fs.existsSync(adb)) spawnSync(adb, ['kill-server'], { windowsHide: true, timeout: 5000 }); // senão a pasta fica presa
    try { db.close(); } catch { /* já fechado */ } const f = leFicha(); if (f?.pid === process.pid) fs.writeFileSync(FICHA, JSON.stringify({ chave, porta })); process.exit(0);
  }, 1700);
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, fecha);

// A mesma pasta procura sempre a mesma porta: o que o navegador lembra (tema, última página) continua valendo
const tenta = (n) => new Promise((ok) => { const ruim = () => ok(false); servidor.once('error', ruim); servidor.listen(n, '127.0.0.1', () => { servidor.off('error', ruim); ok(true); }); });
if (VISITA) { if (await tenta(0)) porta = servidor.address().port; }
else for (const n of [Number(process.env.ORBE_PORTA) || 0, antes?.porta ?? 0, ...Array.from({ length: 20 }, (_, i) => 47901 + i * 100)].filter(Boolean)) if (await tenta(n)) { porta = n; break; }
if (!porta) throw new Error('Nenhuma porta livre para o ORBE neste computador.');
COOKIE = 'orbe_' + porta;
if (VISITA) { process.on('disconnect', fecha); process.send({ porta, sincronia }); }
else fs.writeFileSync(FICHA, JSON.stringify({ chave, porta, sincronia, pid: process.pid, pasta: ORBE }), { mode: 0o600 });
console.log('ORBE na porta', porta);

// ---------- cabo e cópia do dia ----------
(function liga() {
  if (fechando || VISITA) return; const f = fs.openSync(FICHA.replace(/json$/, 'sincronia.txt'), 'w');
  conexao = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(aqui, 'conexao.mjs')], { cwd: aqui, windowsHide: true, stdio: ['ignore', f, f, 'ipc'], env: { ...process.env, ORBE_AQUI: String(porta), ORBE_CHAVE: sincronia, ADB_MDNS: '0' /* só cabo: sem isto o adb procura celulares na rede e o Windows pede permissão no firewall */ } }); fs.closeSync(f);
  conexao.on('exit', (c) => { if (c && !fechando) { anota('a sincronia parou (' + c + '): religando'); setTimeout(liga, 15000).unref(); } });
})();
/** Uma cópia do banco por dia, conferida, em ORBE/copias. As feitas aqui ficam 30 dias; as outras não são tocadas. */
function copiaDoDia() {
  try {
    const dia = new Date().toLocaleDateString('sv-SE'), final = path.join(COPIAS, `banco-${dia}.db.gz`), velho = (n) => Date.now() - Date.parse(n) > 31 * 864e5;
    if (!fs.existsSync(final)) {
      fs.mkdirSync(COPIAS, { recursive: true }); const tmp = path.join(COPIAS, 'copiando.db'); fs.rmSync(tmp, { force: true }); db.prepare('vacuum into ?').run(tmp);
      const p = new DatabaseSync(tmp, { readOnly: true }), conta = (b) => b.prepare('select (select count(*) from messages) m, (select count(*) from channels) c, (select count(*) from page_history) h, (select count(*) from files) f').get(), ok = p.prepare('pragma integrity_check').get().integrity_check === 'ok' && JSON.stringify(conta(p)) === JSON.stringify(conta(db)); p.close();
      if (!ok) throw new Error('a cópia não confere'); fs.writeFileSync(final + '.parcial', gzipSync(fs.readFileSync(tmp), { level: 4 })); fs.renameSync(final + '.parcial', final); fs.rmSync(tmp, { force: true });
    }
    for (const n of fs.readdirSync(COPIAS)) { const m = /^banco-(\d{4}-\d\d-\d\d)\.db\.gz$/.exec(n); if (m && velho(m[1])) fs.rmSync(path.join(COPIAS, n)); }
    const ap = path.join(COPIAS, 'apagados'); if (fs.existsSync(ap)) for (const n of fs.readdirSync(ap)) if (/^\d{4}-\d\d-\d\d$/.test(n) && velho(n)) fs.rmSync(path.join(ap, n), { recursive: true, force: true });
  } catch (e) { anota('cópia do dia: ' + e.message); }
}
if (!VISITA) setTimeout(copiaDoDia, 60e3).unref(), setInterval(copiaDoDia, 36e5).unref();
