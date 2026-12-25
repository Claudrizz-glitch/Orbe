import { COLUNAS } from './esquema';
import { ponte, type Valor } from './ponte';
import { montaPassos } from '../sincronia/passos.mjs';

/** O lado do celular na sincronização: conta o que tem, entrega o que pedirem e grava o resultado numa transação só. */
const FORA = new Set(['access_sessions', 'login_attempts']);
const TABELAS = Object.keys(COLUNAS).filter((t) => !FORA.has(t));
const le = (t: string, c: string, v: Valor) => { const k = COLUNAS[t][c]; return v === null ? null : k === 'j' ? JSON.parse(String(v)) : k === 'b' ? !!v : k === 'n' ? Number(v) : v; };
const guarda = (t: string, c: string, v: unknown): Valor => {
  const k = COLUNAS[t][c];
  if (k === 'j') return JSON.stringify(v ?? {});
  if (v === null || v === undefined) return null;
  if (k === 'd') return new Date(String(v)).toISOString();
  return k === 'b' ? (v ? 1 : 0) : k === 'n' ? Number(v) : String(v);
};
const linhas = (t: string, cs: string[], r: Valor[][]) => r.map((l) => Object.fromEntries(cs.map((c, i) => [c, le(t, c, l[i])])));
const naoAchou = () => Response.json({ error: 'Não encontrado.' }, { status: 404 });

export async function sincronia(acao: string, metodo: string, corpo: Uint8Array): Promise<Response> {
  if (acao === 'estado' && metodo === 'GET') {
    const ja = new Date().toISOString();
    const cols = TABELAS.map((t) => (t === 'page_history' ? ['id', 'channel_id', 'at'] : Object.keys(COLUNAS[t])));
    const r = await ponte().sql([
      { s: "insert into settings (key, value, updated_at) values ('sincronia.id', ?, ?) on conflict (key) do nothing", p: [JSON.stringify({ id: crypto.randomUUID() }), ja] },
      ...TABELAS.map((t, i) => ({ s: `select ${cols[i].map((c) => `"${c}"`).join(', ')} from "${t}"` })),
      { s: 'select path, content_type, size_bytes, created_at from files' },
    ]);
    const t = Object.fromEntries(TABELAS.map((n, i) => [n, linhas(n, cols[i], r[i + 1])]));
    return Response.json({ agora: new Date().toISOString(), t, files: r[r.length - 1].map(([path, content_type, size_bytes, created_at]) => ({ path, content_type, size_bytes, created_at })) });
  }
  if (metodo !== 'POST') return naoAchou();
  const b = JSON.parse(new TextDecoder().decode(corpo)) as Record<string, unknown>;
  if (acao === 'itens') {
    const ids = (b.ids as string[]).map(String); if (ids.length > 200) throw new Error('itens demais');
    const [r] = await ponte().sql([{ s: `select id, items, changes from page_history where id in (${ids.map(() => '?').join(',') || 'null'})`, p: ids }]);
    return Response.json(r.map(([id, items, changes]) => ({ id, items: JSON.parse(String(items)), changes: JSON.parse(String(changes)) })));
  }
  if (acao === 'aplica') {
    const cols = Object.fromEntries(TABELAS.map((t) => [t, Object.keys(COLUNAS[t])]));
    const passos = montaPassos(b, cols, { p: () => '?', f: () => '?', hora: (c) => c, valor: guarda, toca: true, maior: 'max' }, new Date().toISOString(), 'create temp table if not exists sincronia_prova (ok integer check (ok = 1))');
    try { await ponte().sql(passos); } catch (e) {
      if (/CHECK constraint failed: ok|FOREIGN KEY|UNIQUE constraint/i.test((e as Error).message)) return Response.json({ error: 'mudou' }, { status: 409 });
      throw e;
    }
    for (const f of ((b.arquivos as { saem?: { path: string }[] })?.saem ?? [])) await ponte().apaga(f.path).catch(() => {});
    return Response.json({ ok: true });
  }
  return naoAchou();
}
