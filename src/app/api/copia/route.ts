import { json, protectedRoute } from '@/lib/server/api';
import { store } from '@/lib/server/store';

/** Impressão digital de cada conversa: a cópia offline só baixa de novo as que mudaram. */
export const GET = protectedRoute(async () => json({ marcas: (await store().marcasConversas?.()) ?? {} }));
