import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';
import { currentItems, history, saveItems, validItems } from '@/lib/server/pageState';

type Ctx = { params: Promise<{ id: string }> };

async function pageChannel(id: string) {
  if (!(await store().count('channels', { eq: { id } }))) throw new ApiError(404, 'Canal não encontrado.');
}

/**
 * Dados salvos pela página.
 *   (sem parâmetro) → estado atual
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
  return json({ items: await currentItems(id) });
});

/**
 * Grava os dados da página. Body: { items: {chave: valor}, restore_of?: uuid }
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
  const row = await saveItems(id, items, note);
  return json({ ok: true, saved: !!row, entry: row });
});
