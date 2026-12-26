import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { canaisQueMexem, permitirCanal } from '@/lib/server/cartao';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';

/** Páginas que podem mudar os arquivos do cartão. */
export const GET = protectedRoute(async () => json({ mexem: await canaisQueMexem() }));

/** A pessoa autorizou uma página a ver os arquivos do cartão (ou a mexer neles). */
export const POST = protectedRoute(async (req) => {
  const b = await readBody(req), id = v.uuid(b.canal);
  if (!(await store().count('channels', { eq: { id, kind: 'page' } }))) throw new ApiError(404, 'Página não encontrada.');
  await permitirCanal(id, b.mexer === true);
  return json({ ok: true });
});
