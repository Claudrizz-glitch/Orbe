// Os atalhos "Abrir ORBE" e "Fechar ORBE".  node abre.mjs abre|fecha|liga     liga: sem abrir o navegador
import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import * as fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
export const ORBE = path.dirname(import.meta.dirname);
/** Onde este computador anota a porta e a chave desta pasta. Fica fora da pasta: não viaja numa cópia. */
const guarda = path.join(os.homedir(), '.orbe'); fs.mkdirSync(guarda, { recursive: true });
export const FICHA = path.join(guarda, createHash('sha256').update(ORBE.toLowerCase()).digest('hex').slice(0, 16) + '.json');
export const leFicha = () => { try { return JSON.parse(fs.readFileSync(FICHA, 'utf8')); } catch { return null; } };
const fala = async (method = 'GET') => { const f = leFicha(); if (!f?.sincronia) return null; try { const r = await fetch(`http://127.0.0.1:${f.porta}/__orbe`, { method, headers: { 'x-orbe': f.sincronia }, signal: AbortSignal.timeout(3000) }); return r.ok ? f : null; } catch { return null; } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const acao = process.argv[2] ?? 'abre'; let f = await fala();
  if (acao === 'fecha') {
    if (f) { await fala('POST'); for (let i = 0; i < 30 && (await fala()); i++) await espera(300); await espera(2000); }
    console.log('ORBE fechado. A pasta já pode ser copiada ou o pendrive retirado.'); await espera(1500); process.exit(0);
  }
  if (!f) {
    const erro = path.join(guarda, 'erro.txt'), h = fs.openSync(erro, 'w');
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, 'servidor.mjs')], { cwd: import.meta.dirname, detached: true, windowsHide: true, stdio: ['ignore', h, h] });
    let caiu = false; p.on('exit', () => { caiu = true; }); p.unref();
    for (let i = 0; i < 150 && !caiu && !(f = await fala()); i++) await espera(200);
    if (!f) { console.log('O ORBE não abriu.\n' + fs.readFileSync(erro, 'utf8').slice(0, 1500)); process.exit(1); }
  }
  if (acao === 'abre') spawn('rundll32', ['url.dll,FileProtocolHandler', `http://127.0.0.1:${f.porta}/`], { detached: true, stdio: 'ignore' }).unref();
  else console.log(`ORBE em http://127.0.0.1:${f.porta}`);
  process.exit(0);
}
