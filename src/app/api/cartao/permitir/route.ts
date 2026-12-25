import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { permitirCanal } from '@/lib/server/cartao';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';

/** A pessoa autorizou uma página a ver os arquivos do cartão. */
export const POST = protectedRoute(async (req) => {
  const id = v.uuid((await readBody(req)).canal);
  if (!(await store().count('channels', { eq: { id, kind: 'page' } }))) throw new ApiError(404, 'Página não encontrada.');
  await permitirCanal(id);
  return json({ ok: true });
});
