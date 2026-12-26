import { ApiError, json, protectedRoute, readBody } from '@/lib/server/api';
import { store } from '@/lib/server/store';
import * as v from '@/lib/server/validate';
import { fichas, mudarFichas } from '@/lib/server/fichas';
import type { Escuta } from '@/lib/cartao';

interface Linha { arquivo: string; at: string; segundos: number; duracao: number; titulo: string; artista: string }

/** O que já foi ouvido, para contagens e retrospectivas. */
export const GET = protectedRoute(async () => {
  const l = await store().select<Linha>('escutas', { cols: 'arquivo, at, segundos, duracao, titulo, artista', order: [{ col: 'at' }] });
  return json({ escutas: l.map((e): Escuta => [e.arquivo, new Date(e.at).getTime(), e.segundos, e.duracao, e.titulo, e.artista]) });
});

/** Grava ou atualiza uma escuta (o mesmo id é reenviado enquanto a música toca; o tempo só aumenta). */
export const POST = protectedRoute(async (req) => {
  const b = await readBody(req), id = v.uuid(b.id), arquivo = String(b.arquivo ?? '');
  const num = (x: unknown) => Math.min(86400, Math.max(0, Math.round(Number(x) || 0))), at = Number(b.at);
  if (!/^[0-9a-f]{16}$/.test(arquivo) || !(at > 1.5e12 && at < Date.now() + 864e5)) throw new ApiError(400, 'Dados inválidos.');
  const segundos = num(b.segundos), s = store();
  const [nova] = await s.insert('escutas', [{
    id, arquivo, at: new Date(at).toISOString(), segundos, duracao: num(b.duracao),
    titulo: String(b.titulo ?? '').slice(0, 300), artista: String(b.artista ?? '').slice(0, 300),
  }], { ignoreDuplicatesOn: 'id', cols: 'id' });
  if (!nova) await s.update('escutas', { eq: { id }, lt: { segundos } }, { segundos }, 'id');
  return json({ ok: true });
});

/** Arquivos renomeados ou movidos: o que já foi ouvido e a ficha da música acompanham. { ids: { antigo: novo } } */
export const PATCH = protectedRoute(async (req) => {
  const ids = (await readBody(req)).ids as Record<string, unknown>, s = store(), ok = /^[0-9a-f]{16}$/;
  if (!ids || typeof ids !== 'object') throw new ApiError(400, 'Dados inválidos.');
  const usados = new Set((await s.select<{ arquivo: string }>('escutas', { cols: 'arquivo' })).map((e) => e.arquivo));
  for (const [a, b] of Object.entries(ids)) if (usados.has(a) && ok.test(a) && ok.test(String(b))) await s.update('escutas', { eq: { arquivo: a } }, { arquivo: String(b) }, 'id');
  const f = await fichas(), l = Object.entries(ids).filter(([a, b]) => Object.hasOwn(f, a) && a !== b && ok.test(String(b)));
  if (l.length) await mudarFichas((x) => { const r = { ...x }; for (const [a, b] of l) if (r[a]) { r[String(b)] = r[a]; delete r[a]; } return r; });
  return json({ ok: true });
});
