import { json, protectedRoute } from '@/lib/server/api';
import { canaisDoCartao, listaCartao } from '@/lib/server/cartao';

/** Tudo o que há na pasta "cartão sd" e quais páginas podem ver. */
export const GET = protectedRoute(async () => json({ ...(await listaCartao()), canais: await canaisDoCartao() }));
