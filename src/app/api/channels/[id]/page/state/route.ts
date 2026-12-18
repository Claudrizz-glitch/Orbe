import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';
import { currentItems, history, saveItems, ultimaVersao, validItems } from '@/lib/server/pageState';

type Ctx = { params: Promise<{ id: string }> };

async function pageChannel(id: string) {
  if (!(await store().count('channels', { eq: { id } }))) throw new ApiError(404, 'Canal não encontrado.');
}

/**
 * Dados salvos pela página.
 *   (sem parâmetro) → estado atual e a versão dele
 *   ?lista=1        → datas das versões guardadas
 *   ?versao=<id>    → o que mudou naquela versão
 */
export const GET = protectedRoute<Ctx>(async (req, { params }) => {
  const id = v.uuid((await params).id);
  await pageChannel(id);
  const versao = req.nextUrl.searchParams.get('versao');
  if (versao) {
    const [r] = await store().select<{ changes: unknown }>('page_history', { cols: 'changes', eq: { id: v.uuid(versao, 'Versão'), channel_id: id } });
    if (!r) throw new ApiError(404, 'Versão não encontrada.');
    return json({ changes: r.changes });
  }
  if (req.nextUrl.searchParams.has('lista')) return json({ history: await history(id) });
  // A versão é lida antes: se algo for salvo no meio, a próxima gravação com ela é recusada e refeita
  const atual = await ultimaVersao(id);
  return json({ items: await currentItems(id), versao: atual });
});

/**
 * Grava os dados da página. Body: { items: {chave: valor}, base?: versão, restore_of?: uuid }
 * base → a versão que a aba abriu. Se outra aba ou aparelho salvou depois, responde 409 e nada é
 *        gravado: uma aba aberta há muito tempo não desfaz o que foi feito em outro lugar.
 * restore_of → volta a uma versão anterior (fica registrado no histórico).
 */
export const PUT = protectedRoute<Ctx>(async (req, { params }) => {
  const id = v.uuid((await params).id);
  await pageChannel(id);
  const b = await readBody(req);
  let items = validItems(b.items);
  let note: string | undefined;
  if (b.restore_of !== undefined) {
    const rid = v.uuid(b.restore_of, 'Versão');
    const [r] = await store().select<{ items: Record<string, string>; at: string; channel_id: string }>('page_history', { cols: 'items, at, channel_id', eq: { id: rid } });
    if (!r || r.channel_id !== id) throw new ApiError(404, 'Versão não encontrada.');
    items = r.items;
    note = `restaurado de ${r.at}`;
  }
  if (b.restore_of === undefined && b.base !== undefined) {
    if (typeof b.base !== 'string') throw new ApiError(400, 'Versão inválida.');
    if (b.base !== (await ultimaVersao(id))) throw new ApiError(409, 'Esta página mudou em outra aba ou aparelho.');
  }
  const row = await saveItems(id, items, note);
  return json({ ok: true, saved: !!row, entry: row });
});
