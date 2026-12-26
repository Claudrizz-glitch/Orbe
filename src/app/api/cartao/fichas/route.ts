import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { fichas, mudarFichas } from '@/lib/server/fichas';
import type { Ficha } from '@/lib/cartao';

const ID = /^[0-9a-f]{16}$/;

/** Nome, artista e gênero corrigidos de cada música. */
export const GET = protectedRoute(async () => json({ fichas: await fichas() }));

/** Acrescenta ou troca fichas; null apaga. { fichas: { id: { t, a, g } | null } } */
export const POST = protectedRoute(async (req) => {
  const b = (await readBody(req)).fichas as Record<string, Partial<Ficha> | null>;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ApiError(400, 'Dados inválidos.');
  const l = Object.entries(b), txt = (x: unknown, n: number) => String(x ?? '').trim().slice(0, n);
  if (l.length > 5000 || l.some(([id, f]) => !ID.test(id) || (f && !txt(f.t, 300)))) throw new ApiError(400, 'Dados inválidos.');
  await mudarFichas((atual) => {
    const r = { ...atual };
    for (const [id, f] of l) if (f) r[id] = { t: txt(f.t, 300), a: txt(f.a, 300), g: txt(f.g, 60) }; else delete r[id];
    return r;
  });
  return json({ ok: true });
});
