import { json, protectedRoute } from '@/lib/server/api';
import * as v from '@/lib/server/validate';
import { retirarAnexo } from '@/lib/server/attachments';

type Ctx = { params: Promise<{ id: string }> };

/** Remove um anexo da mensagem (o arquivo fica preservado em LOG › #log). */
export const DELETE = protectedRoute<Ctx>(async (_req, { params }) => {
  const id = v.uuid((await params).id);
  const r = await retirarAnexo(id);
  return json({ ok: true, ...(r.logged ? { logged: true } : {}) });
});
