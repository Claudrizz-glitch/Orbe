import { ApiError, json, protectedRoute } from '@/lib/server/api';
import { receberEntrada } from '@/lib/server/cartao';

type Ctx = { params: Promise<{ id: string }> };

/** Um arquivo editado no ORBE chega aqui inteiro; depois "salva" (api/cartao/mexer) o põe no lugar. */
export const PUT = protectedRoute<Ctx>(async (req, { params }) => {
  const b = Buffer.from(await req.arrayBuffer());
  if (b.length > 48 << 20) throw new ApiError(413, 'O arquivo editado ficou grande demais.');
  await receberEntrada((await params).id, b);
  return json({ ok: true });
});
