import { json, protectedRoute, readBody } from '@/lib/server/api';
import { mexerCartao } from '@/lib/server/cartao';

/** Criar pasta, renomear, mover, excluir (para a lixeira), restaurar e ver propriedades. Regras em sincronia/pasta.mjs. */
export const POST = protectedRoute(async (req) => json(await mexerCartao(await readBody(req))));
