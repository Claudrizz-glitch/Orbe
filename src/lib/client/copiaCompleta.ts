'use client';

import type { Channel, MessagePage, Workspace } from '../types';

/**
 * Cópia completa do ORBE no aparelho: com internet, percorre todos os canais e páginas
 * (e os arquivos deles) para o service worker guardar. Assim, offline, dá para ler tudo,
 * não só o que já tinha sido aberto.
 *
 * As URLs pedidas aqui são exatamente as que a interface usa — o service worker guarda
 * cada resposta pela URL e a devolve quando a rede falhar.
 */
const MAIOR_ARQUIVO = 25 * 1024 * 1024;
const INTERVALO = 20 * 60 * 1000; // refaz a cópia a cada 20 min com o app aberto
const CHAVE = 'orbe-copia-completa';
const arquivo = (path: string) => `/api/files/${path.split('/').map(encodeURIComponent).join('/')}`;

let rodando = false;

async function pegar(url: string, arquivo = false): Promise<Response | null> {
  try {
    const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    if (r.status === 401) throw new Error('sessão');
    // Resposta da cópia (sem rede): não adianta continuar
    if (!arquivo && r.headers.get('x-orbe-copia')) throw new Error('offline');
    return r.ok ? r : null;
  } catch (e) {
    if ((e as Error).message === 'sessão' || (e as Error).message === 'offline') throw e;
    throw new Error('offline');
  }
}

/** Roda `f` em até `n` itens ao mesmo tempo. */
async function emLotes<T>(lista: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) await f(lista[i++]);
  }));
}

export async function copiarTudo(): Promise<void> {
  if (rodando || typeof navigator === 'undefined' || !navigator.onLine) return;
  if (!navigator.serviceWorker?.controller) return; // sem service worker não há onde guardar
  rodando = true;
  try {
    const ws = (await (await pegar('/api/workspace'))?.json()) as Workspace | undefined;
    if (!ws) return;
    const arquivos = new Set<string>();
    for (const i of ws.identities ?? []) if (i.avatar_path) arquivos.add(arquivo(i.avatar_path));

    const canal = async (c: Channel) => {
      if (c.kind === 'page') {
        if (!c.page_path) return;
        await pegar(`/api/channels/${c.id}/page/view?v=${encodeURIComponent(c.page_path)}`);
        const f = await pegar(`/api/channels/${c.id}/page/files`);
        const lista = f ? ((await f.json()) as { files: { storage_path: string; size_bytes: number }[] }).files : [];
        for (const a of lista) if (a.size_bytes <= MAIOR_ARQUIVO) arquivos.add(arquivo(a.storage_path));
        return;
      }
      // Mensagens: as mesmas páginas de 100 que a conversa carrega (offset 0, 100, 200…)
      for (let offset = 0; offset < 20000; offset += 100) {
        const r = await pegar(`/api/channels/${c.id}/messages?offset=${offset}&limit=100`);
        if (!r) break;
        const p = (await r.json()) as MessagePage;
        for (const a of p.attachments) if (a.size_bytes <= MAIOR_ARQUIVO) arquivos.add(arquivo(a.storage_path));
        if (!p.has_more) break;
      }
      await pegar(`/api/channels/${c.id}/pins`);
    };
    await emLotes(ws.channels, 4, canal);

    // Arquivos: o service worker guarda cada um uma vez só (o conteúdo de um caminho nunca muda)
    await emLotes([...arquivos], 4, async (u) => { const r = await pegar(u, true); await r?.arrayBuffer(); });
    try { localStorage.setItem(CHAVE, new Date().toISOString()); } catch { /* ignore */ }
  } catch { /* sem conexão ou sessão encerrada: tenta de novo mais tarde */ }
  finally { rodando = false; }
}

export function ultimaCopiaCompleta(): string | null {
  try { return localStorage.getItem(CHAVE); } catch { return null; }
}

/** Liga a cópia automática: ao abrir, ao voltar a conexão e de tempos em tempos. */
export function iniciarCopiaCompleta(): () => void {
  const rodar = () => { void copiarTudo(); };
  const t0 = setTimeout(rodar, 4000);
  const iv = setInterval(rodar, INTERVALO);
  const on = () => setTimeout(rodar, 3000);
  window.addEventListener('online', on);
  navigator.serviceWorker?.addEventListener('controllerchange', rodar);
  return () => {
    clearTimeout(t0); clearInterval(iv);
    window.removeEventListener('online', on);
    navigator.serviceWorker?.removeEventListener('controllerchange', rodar);
  };
}
