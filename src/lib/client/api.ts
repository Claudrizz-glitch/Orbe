'use client';

import { notarFalha, notarResposta } from './offline';

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * fetch para os endpoints do ORBE. Converte respostas de erro em mensagens
 * legíveis e redireciona ao login quando a sessão expira.
 */
/** Envio de arquivo (multipart). */
export async function apiUpload<T = unknown>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new RequestError(0, 'Sem conexão com o servidor.');
  }
  if (res.status === 401) { window.location.href = '/login'; throw new RequestError(401, 'Sessão expirada.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new RequestError(res.status, (data as { error?: string } | null)?.error ?? `Erro ${res.status}`);
  return data as T;
}

/**
 * Falha passageira (a internet voltando depois de abrir o notebook, o banco demorando a responder):
 * tenta mais uma vez. Só no que pode ser repetido sem duplicar nada.
 */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  try {
    return await pedir<T>(path, init);
  } catch (e) {
    const repetivel = ['GET', 'PUT', 'PATCH'].includes(init.method ?? 'GET');
    if (!repetivel || !passageira(e) || !navigator.onLine) throw e;
    await new Promise((r) => setTimeout(r, 1200));
    return pedir<T>(path, init);
  }
}
const passageira = (e: unknown) => e instanceof RequestError && (e.status === 0 || e.status >= 500);

async function pedir<T>(path: string, init: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    notarFalha();
    throw new RequestError(0, 'Sem conexão com o servidor. Verifique sua internet e tente de novo.');
  }
  notarResposta(res);
  if (res.status === 503 && res.headers.get('x-orbe-copia') === 'nenhuma') {
    throw new RequestError(0, 'Sem conexão. Este conteúdo ainda não foi aberto neste aparelho, então não há cópia para mostrar.');
  }
  if (res.status === 401) {
    window.location.href = '/login';
    throw new RequestError(401, 'Sessão expirada.');
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Erro ${res.status}`;
    throw new RequestError(res.status, msg);
  }
  return data as T;
}
