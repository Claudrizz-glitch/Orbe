'use client';

import { useSyncExternalStore } from 'react';
import type { Channel, MessagePage, Workspace } from '../types';

/**
 * Cópia completa do ORBE no aparelho: com internet, percorre todos os canais e páginas
 * (e os arquivos deles) para o service worker guardar. Assim, offline, dá para ler tudo,
 * não só o que já tinha sido aberto.
 *
 * As URLs pedidas aqui são exatamente as que a interface usa — o service worker guarda
 * cada resposta pela URL e a devolve quando a rede falhar.
 */
const MAIOR_ARQUIVO = 100 * 1024 * 1024; // igual ao de public/sw.js
// O plano do banco tem limite de tráfego: a cópia é refeita a cada 3 h, e abrir o ORBE antes disso não repete.
// O que é aberto ou salvo nesse meio-tempo já atualiza a cópia na hora (service worker e copiaPagina.ts).
const INTERVALO = 3 * 60 * 60 * 1000;
const TENTATIVA = 'orbe-copia-tentativa';       // fim da última rodada: { em, fase, feitos, total }
const RECUSADOS = 'orbe-copia-recusados';       // arquivos que não couberam ou falharam: { url: quando }
const ESPERA_RECUSADO = 7 * 24 * 60 * 60 * 1000; // não baixa de novo antes disso
function ler<T>(k: string, padrao: T): T { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? padrao; } catch { return padrao; } }
function escrever(k: string, x: unknown) { try { localStorage.setItem(k, JSON.stringify(x)); } catch { /* ignore */ } }
const CHAVE = 'orbe-copia-completa';
const arquivo = (path: string) => `/api/files/${path.split('/').map(encodeURIComponent).join('/')}`;

let rodando = false;

/** Situação da cópia, mostrada no rodapé da lista de canais. */
export type EstadoCopia = { fase: 'nada' | 'copiando' | 'pronta' | 'incompleta'; feitos: number; total: number };
let estado: EstadoCopia = { fase: 'nada', feitos: 0, total: 0 };
const ouvintes = new Set<() => void>();
function mudar(e: EstadoCopia) { estado = e; ouvintes.forEach((f) => f()); }
export function useCopia(): EstadoCopia {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado, () => estado);
}

async function pegar(url: string, arquivo = false): Promise<Response | null> {
  try {
    const r = await fetch(url, { credentials: 'same-origin', cache: arquivo ? 'default' : 'no-store' });
    if (r.status === 401) throw new Error('sessão');
    // Resposta da cópia (sem rede): não adianta continuar
    if (r.headers.get('x-orbe-copia') === 'nenhuma' || (!arquivo && r.headers.get('x-orbe-copia'))) throw new Error('offline');
    return r.ok ? r : null;
  } catch (e) {
    if ((e as Error).message === 'sessão' || (e as Error).message === 'offline') throw e;
    throw new Error('offline');
  }
}

/** Arquivo que falha com a internet funcionando (grande demais, interrompido) não para a cópia dos outros. */
async function pegarArquivo(url: string): Promise<Response | null> {
  try { return await pegar(url, true); }
  catch (e) { if ((e as Error).message === 'sessão' || !navigator.onLine) throw e; return null; }
}

/** Roda `f` em até `n` itens ao mesmo tempo. */
async function emLotes<T>(lista: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) await f(lista[i++]);
  }));
}

/** Tela inicial e código do app: na primeira visita eles carregam antes do service worker existir. */
async function copiarInterface() {
  const html = await (await pegar('/'))?.text();
  if (!html) return;
  const achar = (t: string) => t.match(/\/_next\/static\/[^"'\\\s)<>?]+/g) ?? [];
  const pecas = new Set([...achar(html), '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest']);
  await emLotes([...pecas], 4, async (u) => {
    const r = await pegar(u, true);
    if (!r || !u.endsWith('.css')) { await r?.body?.cancel(); return; }
    // Fontes citadas no CSS
    for (const m of (await r.text()).matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      const f = new URL(m[1], new URL(u, location.origin));
      if (f.origin === location.origin) await (await pegar(f.pathname, true))?.body?.cancel();
    }
  });
}

/** Tira da cópia arquivos e versões de páginas que não existem mais no ORBE. */
async function limparAntigos(arquivos: Set<string>, paginas: Set<string>) {
  const dados = await caches.open('orbe-dados');
  for (const k of await dados.keys()) {
    const u = k.url.slice(location.origin.length);
    if (u.includes('/page/view?') && !paginas.has(u)) await dados.delete(k);
  }
  const arq = await caches.open('orbe-arquivos');
  for (const k of await arq.keys()) if (!arquivos.has(k.url.slice(location.origin.length))) await arq.delete(k);
}

export async function copiarTudo(): Promise<void> {
  if (rodando || typeof navigator === 'undefined' || !navigator.onLine) return;
  if (!navigator.serviceWorker?.controller) return; // sem service worker não há onde guardar
  const ultima = ler<{ em: number; fase: 'pronta' | 'incompleta'; feitos: number; total: number } | null>(TENTATIVA, null);
  if (ultima && Date.now() - ultima.em < INTERVALO - 60_000 && Date.now() >= ultima.em && await caches.has('orbe-arquivos')) {
    mudar({ fase: ultima.fase, feitos: ultima.feitos, total: ultima.total });
    return;
  }
  if (rodando) return;
  rodando = true;
  let feitos = 0, total = 0;
  try {
    void navigator.storage?.persist?.().catch(() => false); // pede ao navegador para não descartar a cópia
    const ws = (await (await pegar('/api/workspace'))?.json()) as Workspace | undefined;
    if (!ws) return;
    await copiarInterface();
    await pegar('/api/identities');
    const arquivos = new Set<string>(), paginas = new Set<string>();
    let falhas = 0;
    for (const s of ws.spaces) if (s.icon_path) arquivos.add(arquivo(s.icon_path));
    for (const i of ws.identities ?? []) if (i.avatar_path) arquivos.add(arquivo(i.avatar_path));

    const canal = async (c: Channel) => {
      if (c.kind === 'page') {
        if (!c.page_path) return;
        const ver = `/api/channels/${c.id}/page/view?v=${encodeURIComponent(c.page_path)}`;
        paginas.add(ver);
        arquivos.add(arquivo(c.page_path)); // o HTML original, para baixar
        if (!(await pegar(ver))) falhas++;
        await pegar(`/api/channels/${c.id}/page/state?lista=1`); // datas do histórico
        const f = await pegar(`/api/channels/${c.id}/page/files`);
        if (!f) falhas++;
        const lista = f ? ((await f.json()) as { files: { storage_path: string; size_bytes: number }[] }).files : [];
        for (const a of lista) if (a.size_bytes <= MAIOR_ARQUIVO) arquivos.add(arquivo(a.storage_path));
        return;
      }
      // Mensagens: as mesmas páginas de 100 que a conversa carrega (offset 0, 100, 200…)
      for (let offset = 0; offset < 20000; offset += 100) {
        const r = await pegar(`/api/channels/${c.id}/messages?offset=${offset}&limit=100`);
        if (!r) { falhas++; break; }
        const p = (await r.json()) as MessagePage;
        for (const a of p.attachments) if (a.size_bytes <= MAIOR_ARQUIVO) arquivos.add(arquivo(a.storage_path));
        if (!p.has_more) break;
      }
      await pegar(`/api/channels/${c.id}/pins`);
      await pegar(`/api/channels/${c.id}/attachments`);
    };
    await emLotes(ws.channels, 4, canal);

    // Arquivos: o service worker guarda cada um uma vez só (o conteúdo de um caminho nunca muda)
    const guardados = async () => new Set((await (await caches.open('orbe-arquivos')).keys()).map((k) => k.url.slice(location.origin.length)));
    let tem = await guardados();
    total = arquivos.size;
    feitos = [...arquivos].filter((u) => tem.has(u)).length;
    if (feitos < total) mudar({ fase: 'copiando', feitos, total });
    const recusados = ler<Record<string, number>>(RECUSADOS, {});
    for (const u of Object.keys(recusados)) if (!arquivos.has(u) || Date.now() - recusados[u] > ESPERA_RECUSADO) delete recusados[u];
    const tentados = [...arquivos].filter((u) => !tem.has(u) && !recusados[u]);
    await emLotes(tentados, 4, async (u) => {
      const r = await pegarArquivo(u);
      await r?.body?.cancel(); // o service worker só responde depois de guardar
      mudar({ fase: 'copiando', feitos: ++feitos, total });
    });
    if (!falhas) await limparAntigos(arquivos, paginas); // com falha, a lista pode estar incompleta

    // Confere o que realmente ficou no aparelho (o navegador pode recusar por falta de espaço)
    tem = await guardados();
    for (const u of tentados) if (!tem.has(u)) recusados[u] = Date.now();
    escrever(RECUSADOS, recusados);
    feitos = [...arquivos].filter((u) => tem.has(u)).length;
    const completa = feitos === total && !falhas;
    mudar({ fase: completa ? 'pronta' : 'incompleta', feitos, total });
    escrever(TENTATIVA, { em: Date.now(), fase: completa ? 'pronta' : 'incompleta', feitos, total });
    if (completa) try { localStorage.setItem(CHAVE, new Date().toISOString()); } catch { /* ignore */ }
  } catch { // sem conexão ou sessão encerrada: tenta de novo mais tarde
    if (estado.fase === 'copiando') mudar({ fase: 'incompleta', feitos, total });
  }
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
