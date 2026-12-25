/** Fala com o ORBE local de um celular ligado no cabo USB (depuração ativa). Nada passa pela rede. */
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { ladoCelular } from './lados.mjs';
import { ErroDados } from './dados.mjs';

export const PACOTE = 'orbe.app.local';
const PORTA = 47811;

export async function ligaCabo(adb, serie, { nome = 'celular', diz } = {}) {
  const roda = (...a) => { const r = spawnSync(adb, ['-s', serie, ...a], { timeout: 30e3, windowsHide: true }); if (r.status !== 0) throw new ErroDados('desligado', `O celular não respondeu: ${String(r.stderr ?? r.error ?? '').trim().slice(0, 200)}`); return r.stdout.toString('utf8').replaceAll('\r', '').trim(); };
  roda('shell', `am start-foreground-service -n ${PACOTE}/orbe.local.Servico`);
  const porta = Number(roda('forward', 'tcp:0', `tcp:${PORTA}`)); if (!porta) throw new ErroDados('desligado', 'Não consegui abrir o caminho pelo cabo.');
  const fecha = () => { try { roda('forward', '--remove', `tcp:${porta}`); } catch { /* já saiu do cabo */ } };
  let chave;
  const pede = (metodo, caminho, corpo) => new Promise((ok, ruim) => {
    const r = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: { host: `127.0.0.1:${PORTA}`, 'x-sincronia': chave, 'content-length': corpo?.length ?? 0 }, timeout: 130e3, agent: false }, (s) => {
      const p = []; s.on('data', (d) => p.push(d)); s.on('error', ruim);
      s.on('end', () => (s.complete ? ok({ status: s.statusCode, corpo: Buffer.concat(p) }) : ruim(new Error('resposta cortada'))));
    });
    r.on('timeout', () => r.destroy(new Error('o celular demorou demais'))); r.on('error', ruim); r.end(corpo);
  });
  try {
    for (let i = 0; ; i++) {
      try {
        chave = roda('shell', `cat /storage/*/Android/data/${PACOTE}/files/sincronia.txt`).slice(0, 64); // o mesmo cartão aparece em mais de um caminho
        const r = await pede('POST', '/api/celular/sincronia/itens', Buffer.from('{"ids":[]}'));
        if (r.status === 200) break;
        throw new Error(`resposta ${r.status}`);
      } catch (e) { if (i >= 20) throw new ErroDados('desligado', `O ORBE do celular não ligou: ${e.message}`); if (i === 3) diz?.('esperando o ORBE do celular ligar'); await new Promise((r) => setTimeout(r, 1500)); }
    }
  } catch (e) { fecha(); throw e; }
  return { lado: ladoCelular(pede, nome), avisa: (t) => pede('POST', '/api/celular/sincronia/fim', Buffer.from(t)).catch(() => {}), fecha };
}
