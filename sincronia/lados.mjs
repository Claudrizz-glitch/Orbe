/** Os dois lados de uma sincronização, com a mesma cara: estado, itens, aplica, leArquivo, gravaArquivo. */
import { randomUUID } from 'node:crypto';
import { COLUNAS } from './colunas.mjs';
import { TABELAS, ErroDados } from './dados.mjs';
import { montaPassos } from './passos.mjs';

const iso = (v) => (v == null ? null : new Date(v).toISOString());
const mudouNoMeio = () => new ErroDados('mudou', 'Algo foi alterado durante a sincronização.');

/** ORBE em Postgres. sql: conexão da biblioteca "postgres". */
export function ladoPostgres(sql, nome) {
  const cols = Object.fromEntries(TABELAS.map((t) => [t, Object.keys(COLUNAS[t])]));
  const tipo = { d: 'timestamptz', j: 'jsonb', b: 'boolean', u: 'uuid', t: 'text', n: 'float8' }, tf = { path: 'text', content_type: 'text', size_bytes: 'int', created_at: 'timestamptz' };
  return {
    nome,
    async estado() {
      await sql`insert into settings (key, value) values ('sincronia.id', ${sql.json({ id: randomUUID() })}) on conflict (key) do nothing`;
      return sql.begin('isolation level repeatable read read only', async (q) => {
        const t = {};
        for (const n of TABELAS) {
          const cs = n === 'page_history' ? ['id', 'channel_id', 'at'] : cols[n];
          t[n] = (await q`select ${q(cs)} from ${q(n)}`).map((l) => Object.fromEntries(cs.map((c) => [c, COLUNAS[n][c] === 'd' ? iso(l[c]) : COLUNAS[n][c] === 'n' && l[c] !== null ? Number(l[c]) : l[c]])));
        }
        const files = (await q`select path, content_type, size_bytes, created_at from files`).map((f) => ({ ...f, created_at: iso(f.created_at) }));
        return { agora: new Date().toISOString(), t, files };
      });
    },
    itens: async (ids) => new Map((await sql`select id, items, changes from page_history where id in ${sql(ids)}`).map((r) => [r.id, { items: r.items, changes: r.changes }])),
    leArquivo: async (p) => (await sql`select data from files where path = ${p}`)[0]?.data ?? null,
    /** O conteúdo só entra no banco junto com o resto, na mesma transação. */
    gravaArquivo: null,
    async aplica(o) {
      let n; const marca = (tp) => `$${++n}::text::${tp}`;
      const d = { p: (t, c) => `#${tipo[COLUNAS[t][c]]}#`, f: (c) => `#${tf[c]}#`, dados: '#bytea#', hora: (c) => `date_trunc('milliseconds', ${c})`, toca: false, maior: 'greatest', valor: (t, c, v) => (COLUNAS[t][c] === 'j' ? JSON.stringify(v ?? {}) : v == null ? null : String(v)) };
      const passos = montaPassos(o, cols, d, new Date().toISOString(), 'create temp table if not exists sincronia_prova (ok integer check (ok = 1)) on commit drop');
      try {
        await sql.begin(async (q) => {
          await q.unsafe(`lock table ${TABELAS.map((t) => `"${t}"`).join(', ')}, files in share row exclusive mode`);
          for (const { s, p } of passos) { n = 0; await q.unsafe(s.replace(/#(\w+)#/g, (_, tp) => (tp === 'bytea' ? `$${++n}::bytea` : marca(tp))), p.map((v) => (v == null || Buffer.isBuffer(v) ? v : String(v)))); }
        });
      } catch (e) { if ((e.code === '23514' && e.table_name === 'sincronia_prova') || e.code === '23503' || e.code === '23505') throw mudouNoMeio(); throw e; }
    },
  };
}

/** ORBE dentro de um celular. pede(metodo, caminho, corpo) → { status, corpo: Buffer }. */
export function ladoCelular(pede, nome) {
  const R = '/api/celular/sincronia/';
  const chama = async (m, a, b) => {
    const r = await pede(m, R + a, b === undefined || Buffer.isBuffer(b) ? b : Buffer.from(JSON.stringify(b)));
    if (r.status === 409) throw mudouNoMeio();
    if (r.status >= 400) throw new ErroDados('celular', `O celular respondeu ${r.status}: ${r.corpo.toString().slice(0, 200)}`);
    return r.corpo;
  };
  const js = async (...a) => JSON.parse((await chama(...a)).toString());
  return {
    nome,
    estado: () => js('GET', 'estado'),
    async itens(ids) { const m = new Map(); for (let i = 0; i < ids.length; i += 40) for (const r of await js('POST', 'itens', { ids: ids.slice(i, i + 40) })) m.set(r.id, { items: r.items, changes: r.changes }); return m; },
    leArquivo: (p) => chama('GET', 'arquivo?c=' + encodeURIComponent(p)),
    async gravaArquivo(p, dados) {
      for (let i = 0; i === 0 || i < dados.length; i += 4 << 20) await chama('POST', `arquivo?c=${encodeURIComponent(p)}&de=${i}`, dados.subarray(i, i + (4 << 20)));
    },
    async aplica(o) { const b = Buffer.from(JSON.stringify(o)); if (b.length > 40 << 20) throw new ErroDados('grande', 'Há mudanças demais para uma vez só.'); await chama('POST', 'aplica', b); },
  };
}
