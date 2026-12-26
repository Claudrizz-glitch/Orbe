import { json, protectedRoute, readBody } from '@/lib/server/api';
import { noWindows } from '@/lib/server/cartao';

/** Copiar, mostrar na pasta ou abrir com o programa do Windows. Só no ORBE instalado no computador. */
export const POST = protectedRoute(async (req) => { const b = await readBody(req); await noWindows(String(b.acao), b.ids); return json({ ok: true }); });
