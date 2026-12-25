import { ApiError, json, protectedRoute } from '@/lib/server/api';
import { mini, receberMini } from '@/lib/server/cartao';

type Ctx = { params: Promise<{ id: string }> };

/** Miniatura: foto reduzida, capa da música ou quadro do vídeo (enviado pelo navegador). 204: não há. */
export const GET = protectedRoute<Ctx>(async (_req, { params }) => {
  const b = await mini((await params).id);
  if (!b) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  return new Response(new Uint8Array(b), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
});

export const PUT = protectedRoute<Ctx>(async (req, { params }) => {
  if (Number(req.headers.get('content-length') ?? 0) > 2e6) throw new ApiError(413, 'Miniatura grande demais.');
  const b = Buffer.from(await req.arrayBuffer());
  if (!b.length || b.length > 2e6) throw new ApiError(413, 'Miniatura inválida.');
  await receberMini((await params).id, b);
  return json({ ok: true });
});
