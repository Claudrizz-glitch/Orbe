// Os atalhos "Abrir ORBE" e "Fechar ORBE".  node abre.mjs abre|fecha|liga|vigia     liga: sem abrir o navegador     vigia: fica rodando e religa o ORBE se ele cair (para iniciar com o Windows)
import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import * as fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
/** ORBE_VISITA: outra pasta ORBE, aberta por este programa só durante uma sincronização (pastas.mjs). */
export const ORBE = process.env.ORBE_VISITA ? path.resolve(process.env.ORBE_VISITA) : path.dirname(import.meta.dirname);
/** Onde este computador anota a porta e a chave desta pasta. Fica fora da pasta: não viaja numa cópia. */
const guarda = path.join(os.homedir(), '.orbe'); fs.mkdirSync(guarda, { recursive: true });
export const FICHA = path.join(guarda, createHash('sha256').update(ORBE.toLowerCase()).digest('hex').slice(0, 16) + '.json');
export const leFicha = () => { try { return JSON.parse(fs.readFileSync(FICHA, 'utf8')); } catch { return null; } };
/** "Casa" desta pasta: número de série do disco + caminho nele. Um pendrive que só mudou de computador (ou de letra) continua na mesma casa; uma cópia, não. */
export const casa = () => `${BigInt.asUintN(32, fs.statSync(ORBE, { bigint: true }).dev).toString(16)}:${path.relative(path.parse(ORBE).root, ORBE).replaceAll('\\', '/').toLowerCase()}`;
const fala = async (method = 'GET') => { const f = leFicha(); if (!f?.sincronia) return null; try { const r = await fetch(`http://127.0.0.1:${f.porta}/__orbe`, { method, headers: { 'x-orbe': f.sincronia }, signal: AbortSignal.timeout(3000) }); return r.ok ? f : null; } catch { return null; } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const acao = process.argv[2] ?? 'abre'; let f = await fala();
  if (acao === 'fecha') {
    if (f) { await fala('POST'); for (let i = 0; i < 30 && (await fala()); i++) await espera(300); await espera(2000); }
    console.log('ORBE fechado. A pasta já pode ser copiada ou o pendrive retirado.'); await espera(1500); process.exit(0);
  }
  const erro = path.join(guarda, 'erro.txt'), sobe = (a, mais) => { const h = fs.openSync(erro, 'w'), p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, a[0]), ...a.slice(1)], { cwd: os.homedir(), windowsHide: true, stdio: ['ignore', h, h], ...mais }); fs.closeSync(h); return p; };
  if (acao === 'vigia') {
    if (f) process.exit(0); // já há um cuidando desta pasta
    for (let falhas = 0; ; ) {
      const em = Date.now(), c = await new Promise((ok) => { const p = sobe(['servidor.mjs']); p.on('exit', ok); p.on('error', () => ok(1)); });
      if (c === 0 || (await fala())) process.exit(0); // foi fechado pela pessoa, ou outro assumiu
      falhas = Date.now() - em < 60e3 ? falhas + 1 : 1; await espera(Math.min(300, 2 ** falhas) * 1000);
    }
  }
  if (!f) {
    sobe(['abre.mjs', 'vigia'], { detached: true, stdio: 'ignore' }).unref();
    let ruim = ''; for (let i = 0; i < 150 && !(f = await fala()); i++) { await espera(200); if (i > 10) { ruim = fs.readFileSync(erro, 'utf8'); if (/Error:/.test(ruim) && i > 40) break; } }
    if (!f) { console.log('O ORBE não abriu.\n' + ruim.slice(0, 1500)); process.exit(1); }
  }
  if (acao === 'abre') spawn('rundll32', ['url.dll,FileProtocolHandler', `http://127.0.0.1:${f.porta}/`], { detached: true, stdio: 'ignore' }).unref();
  else console.log(`ORBE em http://127.0.0.1:${f.porta}`);
  process.exit(0);
}
