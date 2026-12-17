'use client';

// Os dados da página vêm injetados no HTML entre estas marcas (ver storageShim no servidor)
export const MARCA = '/*orbe-itens*/';
export const jsonSeguro = (x: unknown) => JSON.stringify(x)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * Depois de salvar, põe os dados novos na cópia da página que já está no aparelho e acerta a etiqueta
 * dela (a segunda parte do ETag é a versão dos dados). A próxima abertura não baixa a página de novo,
 * e a cópia offline fica sempre com o que acabou de ser salvo.
 */
export async function atualizarCopiaPagina(src: string, items: Record<string, string>, versao: string | null): Promise<void> {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('orbe-dados');
    const url = new URL(src, location.origin).href;
    const r = await cache.match(url);
    if (!r) return;
    const html = await r.text();
    const i = html.indexOf(MARCA), j = i >= 0 ? html.indexOf(MARCA, i + MARCA.length) : -1;
    if (j < 0) return;
    const headers = new Headers(r.headers);
    const partes = headers.get('etag')?.split('.');
    if (versao && partes && partes.length >= 2) {
      partes[1] = partes.length === 2 ? `${versao}"` : versao;
      headers.set('etag', partes.join('.'));
    }
    headers.set('x-orbe-copia', new Date().toISOString());
    await cache.put(url, new Response(html.slice(0, i + MARCA.length) + jsonSeguro(items) + html.slice(j), { status: 200, headers }));
  } catch { /* a próxima abertura com internet refaz a cópia */ }
}
