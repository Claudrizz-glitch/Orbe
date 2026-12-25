import './pecas/ambiente';
import { Pedido } from './pecas/next-server';
import { ROTAS } from './rotas.gerado';
import { loadWorkspace } from '../src/lib/server/workspace';
import { primeiroUso } from '../src/lib/server/primeiroUso';
import { canaisDoCartao } from './pecas/cartao';
import { ponte } from './ponte';
import { ESQUEMA } from './esquema';
import { sincronia } from './sincronia';
export { ligaPonte } from './ponte';
export { ESQUEMA, COLUNAS } from './esquema';

type Metodo = (req: Pedido, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>;
// Caminho fixo ganha de caminho com parâmetro, como no Next
const rotas = ROTAS.map(([molde, mod]) => {
  const nomes: string[] = [];
  const re = new RegExp('^' + molde.split('/').map((s) => {
    const m = /^\[(\.\.\.)?(\w+)\]$/.exec(s);
    if (!m) return s;
    nomes.push((m[1] ?? '') + m[2]);
    return m[1] ? '(.+)' : '([^/]+)';
  }).join('/') + '$');
  return { re, nomes, mod: mod as unknown as Record<string, Metodo | undefined>, peso: nomes.length + (molde.includes('...') ? 10 : 0) };
}).sort((a, b) => a.peso - b.peso);

export async function prepara() {
  await ponte().sql(ESQUEMA.map((s) => ({ s })));
  // Banco novo: o perfil principal, como em db/schema.sql
  const ja = new Date().toISOString();
  await ponte().sql([{ s: "insert into identities (id, name, is_owner, created_at, updated_at) select ?, 'Eu', 1, ?, ? where not exists (select 1 from identities where is_owner)", p: [crypto.randomUUID(), ja, ja] }]);
}

export async function atende(metodo: string, url: string, cabecalhos: Record<string, string>, corpo: Uint8Array): Promise<Response> {
  const caminho = new URL(url).pathname;
  try {
    // O que a página inicial carrega no servidor do ORBE hospedado
    if (caminho === '/api/celular/inicio' && metodo === 'GET') {
      let w = await loadWorkspace();
      if (!w.spaces.length && (await primeiroUso())) w = await loadWorkspace();
      return Response.json(w);
    }
    if (caminho === '/api/celular/canais' && metodo === 'GET') return Response.json(await canaisDoCartao());
    if (caminho.startsWith('/api/celular/sincronia/')) return await sincronia(caminho.slice(23), metodo, corpo);
    for (const r of rotas) {
      const m = r.re.exec(caminho);
      if (!m) continue;
      const f = r.mod[metodo];
      if (!f) return Response.json({ error: 'Método não permitido.' }, { status: 405 });
      const params = Object.fromEntries(r.nomes.map((n, i) => (n.startsWith('...') ? [n.slice(3), m[i + 1].split('/').map(decodeURIComponent)] : [n, decodeURIComponent(m[i + 1])])));
      return await f(new Pedido(metodo, url, new Headers(cabecalhos), corpo), { params: Promise.resolve(params) });
    }
    return Response.json({ error: 'Não encontrado.' }, { status: 404 });
  } catch (e) {
    console.error('[ORBE celular]', e);
    return Response.json({ error: 'Erro interno no ORBE.' }, { status: 500 });
  }
}
