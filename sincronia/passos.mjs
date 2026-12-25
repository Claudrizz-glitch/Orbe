/**
 * Transforma o que um lado precisa mudar (ver dados.mjs) numa única transação SQL, para Postgres ou SQLite.
 * Cada mudança confere antes se o item ainda é o que foi lido: se alguém mexeu no meio, nada é gravado e a sincronização recomeça.
 */
const PAIS = { spaces: [['categories', 'space_id'], ['channels', 'space_id']], channels: [['messages', 'channel_id'], ['page_history', 'channel_id']], messages: [['attachments', 'message_id']] };
const CHAVE = { settings: ['key'], import_map: ['source', 'kind', 'external_id'] };
const TOCA = new Set(['identities', 'spaces', 'categories', 'channels', 'messages', 'settings', 'import_jobs']);

/**
 * sql: { p(tabela, coluna) → marcador do parâmetro; hora(coluna) → coluna em ms; valor(tabela, coluna, v) → valor guardado; toca: grava updated_at }
 * colunas: { tabela: [colunas] } — só o que está aqui pode ser gravado.
 */
export function montaPassos(o, colunas, sql, agora, prova) {
  const passos = [], poe = (s, p = []) => passos.push({ s, p });
  const col = (t, c) => { if (!colunas[t]?.includes(c)) throw new Error(`Coluna inválida: ${t}.${c}`); return `"${c}"`; };
  const val = (t, c, v) => (col(t, c), sql.valor(t, c, v));
  const onde = (t, l) => { const k = CHAVE[t] ?? ['id']; return { s: k.map((c) => `${col(t, c)} = ${sql.p(t, c)}`).join(' and '), p: k.map((c) => val(t, c, l[c])) }; };
  const exige = (cond, p) => poe(`insert into sincronia_prova (ok) select 0 where case when ${cond} then 0 else 1 end = 1`, p);
  const igualAoLido = (t, antes) => {
    const w = onde(t, antes);
    if (TOCA.has(t)) exige(`exists (select 1 from "${t}" where ${w.s} and ${sql.hora('updated_at')} = ${sql.p(t, 'updated_at')})`, [...w.p, val(t, 'updated_at', antes.updated_at)]);
    else if (t === 'attachments') exige(`exists (select 1 from "${t}" where ${w.s} and message_id = ${sql.p(t, 'message_id')})`, [...w.p, val(t, 'message_id', antes.message_id)]);
    else exige(`exists (select 1 from "${t}" where ${w.s})`, w.p);
  };
  const insere = (t, l) => { const cs = colunas[t].filter((c) => l[c] !== undefined); poe(`insert into "${t}" (${cs.map((c) => col(t, c)).join(', ')}) values (${cs.map((c) => sql.p(t, c)).join(', ')})`, cs.map((c) => val(t, c, l[c]))); };
  const muda = (t, k, cs) => {
    const n = Object.keys(cs); if (!n.length) return; const w = onde(t, k), toca = sql.toca && TOCA.has(t);
    poe(`update "${t}" set ${n.map((c) => `${col(t, c)} = ${t === 'escutas' && c === 'segundos' ? `${sql.maior}(segundos, ${sql.p(t, c)})` : sql.p(t, c)}`).join(', ')}${toca ? `, updated_at = ${sql.p(t, 'updated_at')}` : ''} where ${w.s}`, [...n.map((c) => val(t, c, cs[c])), ...(toca ? [val(t, 'updated_at', agora)] : []), ...w.p]);
  };
  const lista = (q, t) => o[q]?.[t] ?? [];

  poe(prova); poe('delete from sincronia_prova');
  for (const t of Object.keys(colunas)) { for (const m of lista('muda', t)) igualAoLido(t, m.antes); for (const l of lista('apaga', t)) igualAoLido(t, l); }
  for (const [canal, id] of Object.entries(o.versoes ?? {})) exige(id ? `(select id from page_history where channel_id = ${sql.p('page_history', 'channel_id')} order by at desc limit 1) = ${sql.p('page_history', 'id')}` : `not exists (select 1 from page_history where channel_id = ${sql.p('page_history', 'channel_id')})`, id ? [canal, id] : [canal]);

  const apaga = (t) => { for (const l of lista('apaga', t)) { const w = onde(t, l); for (const [f, c] of PAIS[t] ?? []) exige(`not exists (select 1 from "${f}" where "${c}" = ${sql.p(f, c)})`, [val(f, c, l.id)]); poe(`delete from "${t}" where ${w.s}`, w.p); } };
  apaga('attachments');
  // O que liga um item a outro da mesma tabela, ou que não pode repetir, entra por último
  const depois = [], semLaco = (t, l, cs) => { const n = { ...l }, d = {}; for (const c of cs) if (n[c] != null) { d[c] = n[c]; n[c] = null; } if (Object.keys(d).length) depois.push([t, l, d]); return n; };
  for (const t of ['identities', 'spaces']) for (const l of lista('insere', t)) insere(t, l);
  for (const l of lista('insere', 'categories')) insere('categories', semLaco('categories', l, ['parent_id']));
  // Um canal que troca de espaço ou de categoria solta a antiga antes
  for (const m of lista('muda', 'channels')) if ('category_id' in m.campos || 'space_id' in m.campos) muda('channels', m.k, { category_id: null });
  const mudaTudo = (t, cs = []) => { for (const m of lista('muda', t)) muda(t, m.k, semLaco2(t, m, cs)); };
  const semLaco2 = (t, m, cs) => { const n = { ...m.campos }, d = {}; for (const c of cs) if (c in n) { d[c] = n[c]; delete n[c]; } if (Object.keys(d).length) depois.push([t, m.k, d]); return n; };
  for (const t of ['identities', 'spaces']) mudaTudo(t);
  mudaTudo('categories', ['parent_id']);
  for (const m of lista('muda', 'channels')) { const c = { ...m.campos }; if ('space_id' in c && !('category_id' in c)) c.category_id = m.antes.category_id; muda('channels', m.k, c); }
  for (const l of lista('insere', 'channels')) insere('channels', l);
  for (const l of lista('insere', 'messages')) insere('messages', semLaco('messages', l, ['reply_to_id', 'source_ref']));
  mudaTudo('messages', ['reply_to_id', 'source_ref']);
  mudaTudo('attachments');
  for (const t of ['attachments', 'settings', 'import_map', 'import_jobs', 'escutas', 'page_history']) for (const l of lista('insere', t)) insere(t, l);
  for (const t of ['settings', 'import_map', 'import_jobs', 'escutas']) mudaTudo(t);
  for (const t of ['messages', 'page_history', 'channels', 'categories', 'spaces', 'identities', 'settings', 'import_map', 'import_jobs', 'escutas']) apaga(t);
  for (const [t, k, d] of depois) muda(t, k, d);

  for (const f of o.arquivos?.entram ?? []) poe(`insert into files (path, content_type, size_bytes, ${sql.dados ? 'data, ' : ''}created_at) values (${sql.f('path')}, ${sql.f('content_type')}, ${sql.f('size_bytes')}, ${sql.dados ? `${sql.dados}, ` : ''}${sql.f('created_at')}) on conflict (path) do nothing`, [f.path, f.content_type, f.size_bytes, ...(sql.dados ? [f.data] : []), f.created_at]);
  for (const f of o.arquivos?.saem ?? []) poe(`delete from files where path = ${sql.f('path')}`, [f.path]);
  for (const [k, v] of Object.entries(o.marcas ?? {})) { if (!k.startsWith('sincronia.')) throw new Error('marca'); poe(`insert into settings (key, value, updated_at) values (${sql.p('settings', 'key')}, ${sql.p('settings', 'value')}, ${sql.p('settings', 'updated_at')}) on conflict (key) do update set value = excluded.value`, [k, val('settings', 'value', v), val('settings', 'updated_at', agora)]); }
  return passos;
}
