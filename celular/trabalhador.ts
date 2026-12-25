import { atende, ligaPonte, prepara } from './motor';
import type { Passo, Valor } from './ponte';

/** Roda num worker escondido do aplicativo: busca pedidos no servidor do app, atende e devolve. */
const chave = decodeURIComponent(self.location.hash.slice(1));
const chama = async (c: string, o: RequestInit = {}) => {
  const r = await fetch(`/__motor/${c}`, { ...o, cache: 'no-store', headers: { ...(o.headers as Record<string, string>), 'X-Motor': chave } });
  if (!r.ok) throw new Error((await r.text()) || `Falha do aparelho (${r.status})`);
  return r;
};
const arq = (acao: string, c: string, para = '') => `arquivo/${acao}?c=${encodeURIComponent(c)}${para ? `&para=${encodeURIComponent(para)}` : ''}`;
ligaPonte({
  sql: async (passos: Passo[]) => (await chama('sql', { method: 'POST', body: JSON.stringify(passos) })).json() as Promise<Valor[][][]>,
  grava: async (c, d, mais) => { await chama(arq(mais ? 'acrescenta' : 'grava', c), { method: 'POST', body: d as BodyInit }); },
  le: async (c) => { const r = await chama(arq('le', c)); return r.status === 204 && r.headers.get('X-Ausente') ? null : new Uint8Array(await r.arrayBuffer()); },
  copia: async (de, para) => { await chama(arq('copia', de, para), { method: 'POST' }); },
  apaga: async (c) => { await chama(arq('apaga', c), { method: 'POST' }); },
  modelo: async (n) => new Uint8Array(await (await chama(`modelo?c=${encodeURIComponent(n)}`)).arrayBuffer()),
});

async function responde(r: Response) {
  const p = JSON.parse(decodeURIComponent(r.headers.get('X-Pedido')!)) as { n: number; m: string; u: string; h: Record<string, string> };
  const s = await atende(p.m, p.u, p.h, new Uint8Array(await r.arrayBuffer())), direto = s.headers.get('x-orbe-arquivo');
  const meta = encodeURIComponent(JSON.stringify({ s: s.status, h: Object.fromEntries(s.headers) }));
  await chama(`resposta/${p.n}`, { method: 'POST', headers: { 'X-Resposta': meta }, body: direto ? null : await s.arrayBuffer() });
}
/** Uma espera só: o navegador abre no máximo 6 conexões, e as outras são do banco e dos arquivos. */
async function espera() {
  for (;;) {
    try {
      const r = await chama('proximo');
      if (r.status !== 204) responde(r).catch((e) => console.error('[motor]', e));
    } catch (e) { console.error('[motor]', e); await new Promise((r) => setTimeout(r, 500)); }
  }
}
prepara().then(() => chama('pronto', { method: 'POST' })).then(espera, (e: Error) => chama('falhou', { method: 'POST', body: e.message }));
