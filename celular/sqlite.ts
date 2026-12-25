import type { Filter, Query, Row, Store, Table } from '../src/lib/server/store/types';
import { fileHeaders } from '../src/lib/server/files';
import { AGORA, COLUNAS } from './esquema';
import { ponte, type Passo, type Valor } from './ponte';

/** Armazenamento do ORBE no próprio aparelho: SQLite + pasta de arquivos. Mesmo contrato do Postgres. */
const erro = (code: string, message: string) => Object.assign(new Error(message), { code });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tipo(t: Table, c: string) {
  const k = COLUNAS[t]?.[c];
  if (!k) throw new Error(`Coluna inválida: ${t}.${c}`);
  return k;
}
/** Valor do ORBE → valor guardado. */
function guarda(t: Table, c: string, v: unknown): Valor {
  const k = tipo(t, c);
  if (k === 'j') return JSON.stringify(v ?? {});
  if (v === null || v === undefined) return null;
  if (k === 'd') { const d = v instanceof Date ? v : new Date(String(v)); if (Number.isNaN(d.getTime())) throw erro('22P02', 'Data inválida.'); return d.toISOString(); }
  if (k === 'b') return v === true || v === 'true' || v === 1 ? 1 : 0;
  if (k === 'n') { const n = Number(v); if (!Number.isFinite(n)) throw erro('22P02', 'Número inválido.'); return n; }
  if (k === 'u') { if (!UUID.test(String(v))) throw erro('22P02', 'Identificador inválido.'); return String(v).toLowerCase(); }
  return String(v);
}
function devolve(t: Table, c: string, v: Valor): unknown {
  const k = tipo(t, c);
  if (v === null) return null;
  return k === 'j' ? JSON.parse(String(v)) : k === 'b' ? !!v : k === 'n' ? Number(v) : v;
}
const lista = (t: Table, spec?: string) => (!spec || spec.trim() === '*' ? Object.keys(COLUNAS[t]) : spec.split(',').map((c) => c.trim()));
const aspas = (t: Table, cs: string[]) => cs.map((c) => (tipo(t, c), `"${c}"`)).join(', ');

function onde(t: Table, f: Filter, p: Valor[]): string {
  const partes: string[] = [];
  const um = (c: string, op: string, v: unknown) => { p.push(guarda(t, c, v)); partes.push(`"${c}" ${op} ?`); };
  for (const [c, v] of Object.entries(f.eq ?? {})) { if (v === null) partes.push(`"${(tipo(t, c), c)}" is null`); else um(c, '=', v); }
  for (const [c, l] of Object.entries(f.in ?? {})) {
    if (!l.length) { partes.push('0'); continue; }
    partes.push(`"${c}" in (${l.map((v) => (p.push(guarda(t, c, v)), '?')).join(',')})`);
  }
  for (const [c, v] of Object.entries(f.gte ?? {})) um(c, '>=', v);
  for (const [c, v] of Object.entries(f.lt ?? {})) um(c, '<', v);
  return partes.length ? ` where ${partes.join(' and ')}` : '';
}
const temFiltro = (f: Filter) => Object.values(f).some((x) => x && Object.keys(x).length);
const inteiro = (n: number) => Math.max(0, Math.trunc(Number(n)) || 0);

async function roda(passos: Passo[]) {
  try { return await ponte().sql(passos); } catch (e) {
    const m = String((e as Error).message);
    if (/FOREIGN KEY/i.test(m)) throw erro('23503', m);
    if (/CHECK constraint/i.test(m)) throw erro('23514', m);
    if (/UNIQUE constraint|PRIMARY KEY/i.test(m)) throw erro('23505', m);
    if (/NOT NULL/i.test(m)) throw erro('23502', m);
    throw e;
  }
}
const linhas = <T>(t: Table, cs: string[], r: Valor[][]) => r.map((l) => Object.fromEntries(cs.map((c, i) => [c, devolve(t, c, l[i])]))) as T[];
const chaves = (t: Table) => (t === 'settings' ? ['key'] : t === 'import_map' ? ['source', 'kind', 'external_id'] : ['id']);
const agora = () => new Date().toISOString();
const tamanho = async (path: string) => { const [[r]] = await roda([{ s: 'select size_bytes, content_type from files where path = ?', p: [path] }]); return r ? { n: Number(r[0]), tipo: String(r[1]) } : null; };

export const sqliteStore: Store = {
  kind: 'local',

  async select<T>(t: Table, q: Query = {}) {
    const cs = lista(t, q.cols), p: Valor[] = [];
    let s = `select ${aspas(t, cs)} from "${t}"${onde(t, q, p)}`;
    // Vazios por último, como no Postgres; a ordem de criação desempata
    if (q.order?.length) s += ` order by ${q.order.map((o) => `${aspas(t, [o.col])} ${o.asc === false ? 'desc nulls first' : 'asc nulls last'}`).join(', ')}, rowid`;
    if (q.limit !== undefined || q.offset) s += ` limit ${q.limit === undefined ? -1 : inteiro(q.limit)} offset ${inteiro(q.offset ?? 0)}`;
    const [r] = await roda([{ s, p }]);
    const l = linhas<T>(t, cs, r), n = q.order?.[0]?.col;
    // Nomes em ordem alfabética de gente (acentos e números), que o SQLite não sabe fazer
    if (n && q.order!.length === 1 && tipo(t, n) === 't' && cs.includes(n) && q.limit === undefined && !q.offset) l.sort((a, b) => String((a as Row)[n] ?? '').localeCompare(String((b as Row)[n] ?? ''), 'pt-BR', { numeric: true }) * (q.order![0].asc === false ? -1 : 1));
    return l;
  },

  async count(t, f = {}) {
    const p: Valor[] = [], [[r]] = await roda([{ s: `select count(*) from "${t}"${onde(t, f, p)}`, p }]);
    return Number(r[0]);
  },

  async insert<T>(t: Table, rows: Row[], opts: { ignoreDuplicatesOn?: string; cols?: string } = {}) {
    if (!rows.length) return [];
    const usadas = new Set(rows.flatMap((r) => Object.keys(r))), auto = t === 'login_attempts', ks = chaves(t);
    const cs = Object.keys(COLUNAS[t]).filter((c) => usadas.has(c) || AGORA.has(c) || (c === 'id' && !auto));
    usadas.forEach((c) => tipo(t, c));
    if (opts.ignoreDuplicatesOn) tipo(t, opts.ignoreDuplicatesOn);
    const ja = agora(), novas = rows.map((r) => (r.id || !COLUNAS[t].id || auto ? r : { ...r, id: crypto.randomUUID() }));
    const passos: Passo[] = [];
    for (const r of novas) {
      // Coluna que esta linha não informa fica com o padrão do banco
      const minhas = cs.filter((c) => c in r || AGORA.has(c));
      passos.push({ s: `insert into "${t}" (${aspas(t, minhas)}) values (${minhas.map(() => '?').join(',')})${opts.ignoreDuplicatesOn ? ` on conflict ("${opts.ignoreDuplicatesOn}") do nothing` : ''}`, p: minhas.map((c) => (c in r ? guarda(t, c, (r as Row)[c]) : ja)) });
      const out = lista(t, opts.cols);
      passos.push(auto ? { s: `select ${aspas(t, out)} from "${t}" where id = last_insert_rowid()` }
        : { s: `select ${aspas(t, out)} from "${t}" where changes() > 0 and ${ks.map((k) => `"${k}" = ?`).join(' and ')}`, p: ks.map((k) => guarda(t, k, (r as Row)[k])) });
    }
    const res = await roda(passos), out = lista(t, opts.cols);
    return res.filter((_, i) => i % 2).flatMap((r) => linhas<T>(t, out, r));
  },

  async update<T>(t: Table, f: Filter, patch: Row, cols?: string) {
    if (!temFiltro(f)) throw new Error('Atualização sem filtro bloqueada.');
    const ks = Object.keys(patch);
    if (!ks.length) return [];
    const k = chaves(t), pf: Valor[] = [], w = onde(t, f, pf);
    const [achadas] = await roda([{ s: `select ${aspas(t, k)} from "${t}"${w}`, p: pf }]);
    if (!achadas.length) return [];
    const toca = COLUNAS[t].updated_at && !('updated_at' in patch);
    const set = [...ks.map((c) => `${aspas(t, [c])} = ?`), ...(toca ? ['updated_at = ?'] : [])].join(', ');
    const ps = [...ks.map((c) => guarda(t, c, patch[c])), ...(toca ? [agora()] : [])], out = lista(t, cols);
    // O filtro vai junto: se algo mudou entre achar e gravar, a linha que não vale mais fica de fora
    const passos = achadas.flatMap((a): Passo[] => {
      const id = k.map((c) => `"${c}" = ?`).join(' and ');
      return [{ s: `update "${t}" set ${set}${w ? `${w} and ` : ' where '}${id}`, p: [...ps, ...pf, ...a] }, { s: `select ${aspas(t, out)} from "${t}" where changes() > 0 and ${id}`, p: a }];
    });
    return (await roda(passos)).filter((_, i) => i % 2).flatMap((r) => linhas<T>(t, out, r));
  },

  async remove(t, f) {
    if (!temFiltro(f)) throw new Error('Exclusão sem filtro bloqueada.');
    const p: Valor[] = [], w = onde(t, f, p);
    const [[[n]]] = await roda([{ s: `select count(*) from "${t}"${w}`, p }, { s: `delete from "${t}"${w}`, p }]);
    return Number(n);
  },

  async reorder(t, ids) {
    if (!['spaces', 'categories', 'channels', 'identities', 'messages'].includes(t)) throw new Error('Tabela não permitida.');
    const ja = agora();
    await roda(ids.map((id, i) => ({ s: `update "${t}" set position = ?, updated_at = ? where id = ?`, p: [i, ja, guarda(t, 'id', id)] })));
  },

  async moveChannel(channelId, categoryId, orderedIds) {
    const ja = agora();
    await roda([
      { s: 'update channels set category_id = ?, updated_at = ? where id = ?', p: [guarda('channels', 'category_id', categoryId), ja, guarda('channels', 'id', channelId)] },
      ...orderedIds.map((id, i) => ({ s: 'update channels set position = ?, updated_at = ? where id = ?', p: [i, ja, guarda('channels', 'id', id)] })),
    ]);
  },

  async putFile(path, data, contentType) {
    await ponte().grava(path, data, false);
    await roda([{ s: 'insert into files (path, content_type, size_bytes, created_at) values (?, ?, ?, ?) on conflict (path) do update set content_type = excluded.content_type, size_bytes = excluded.size_bytes', p: [path, contentType, data.byteLength, agora()] }]);
  },
  async appendFile(path, data) {
    if (!(await tamanho(path))) throw new Error('Envio não iniciado (parte inicial ausente).');
    await ponte().grava(path, data, true);
    await roda([{ s: 'update files set size_bytes = size_bytes + ? where path = ?', p: [data.byteLength, path] }]);
  },
  async copyFile(from, to) {
    if (!(await tamanho(from)) || (await tamanho(to))) return;
    await ponte().copia(from, to);
    await roda([{ s: 'insert into files (path, content_type, size_bytes, created_at) select ?, content_type, size_bytes, ? from files where path = ? on conflict (path) do nothing', p: [to, agora(), from] }]);
  },
  async fileSize(path) { return (await tamanho(path))?.n ?? null; },
  async removeFile(path) {
    await roda([{ s: 'delete from files where path = ?', p: [path] }]);
    await ponte().apaga(path);
  },

  async fileResponse(path, opts = {}) {
    const f = await tamanho(path);
    if (!f) return new Response(JSON.stringify({ error: 'Arquivo não encontrado.' }), { status: 404 });
    let lido = false;
    // Só é lido se alguém pedir o corpo: normalmente o aparelho entrega o arquivo direto (x-orbe-arquivo)
    const corpo = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (lido) return c.close();
        lido = true;
        const b = await ponte().le(path);
        if (!b) return c.error(new Error('Arquivo ausente na pasta do ORBE.'));
        if (b.byteLength) c.enqueue(b);
        c.close();
      },
    }, { highWaterMark: 0 });
    return new Response(corpo, { headers: { ...fileHeaders(path, f.tipo, f.n, opts), 'x-orbe-arquivo': encodeURIComponent(path) } });
  },
};
