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
// Arquivos maiores que isto (PDFs de livros) só ficam no aparelho depois de abertos ou pelo botão "baixar tudo"
const GRANDE = 3 * 1024 * 1024;
type Grande = { url: string; bytes: number };
/**
 * Última rodada. Fica junto dos dados guardados: se eles forem apagados (login vencido, sair), some também
 * e a próxima rodada refaz a cópia. marcas = como estava cada conversa; se não mudou, não é baixada de novo.
 */
type Rodada = { em: number; fase: 'pronta' | 'incompleta'; feitos: number; total: number; grandes: Grande[]; marcas: Record<string, string> };
const RODADA = '/orbe-rodada';
async function lerRodada(): Promise<Rodada | null> {
  try { return ((await (await caches.match(RODADA, { cacheName: 'orbe-dados' }))?.json()) as Rodada | undefined) ?? null; } catch { return null; }
}
async function gravarRodada(r: Rodada) {
  try { await (await caches.open('orbe-dados')).put(RODADA, new Response(JSON.stringify(r))); } catch { /* sem espaço: a próxima rodada refaz */ }
}
const RECUSADOS = 'orbe-copia-recusados';       // arquivos que não couberam ou falharam: { url: quando }
const ESPERA_RECUSADO = 7 * 24 * 60 * 60 * 1000; // não baixa de novo antes disso
function ler<T>(k: string, padrao: T): T { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? padrao; } catch { return padrao; } }
function escrever(k: string, x: unknown) { try { localStorage.setItem(k, JSON.stringify(x)); } catch { /* ignore */ } }
const CHAVE = 'orbe-copia-completa';
const arquivo = (path: string) => `/api/files/${path.split('/').map(encodeURIComponent).join('/')}`;

let rodando = false;

/** Situação da cópia, mostrada no rodapé da lista de canais. */
export type EstadoCopia = { fase: 'nada' | 'copiando' | 'pronta' | 'incompleta'; feitos: number; total: number; grandes: Grande[] };
let estado: EstadoCopia = { fase: 'nada', feitos: 0, total: 0, grandes: [] };
const ouvintes = new Set<() => void>();
function mudar(e: Partial<EstadoCopia>) { estado = { ...estado, ...e }; ouvintes.forEach((f) => f()); }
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

const guardados = async () => new Set((await (await caches.open('orbe-arquivos')).keys()).map((k) => k.url.slice(location.origin.length)));

/** As páginas de uma conversa que já estão no aparelho, ou null se faltar alguma. */
async function conversaGuardada(id: string): Promise<MessagePage[] | null> {
  const dados = await caches.open('orbe-dados');
  const base = `${location.origin}/api/channels/${id}`;
  if (!(await dados.match(`${base}/pins`)) || !(await dados.match(`${base}/attachments`))) return null;
  const out: MessagePage[] = [];
  for (let offset = 0; offset < 20000; offset += 100) {
    const r = await dados.match(`${base}/messages?offset=${offset}&limit=100`);
    if (!r) return null;
    const p = (await r.json()) as MessagePage;
    out.push(p);
    if (!p.has_more) break;
  }
  return out;
}

/** Botão "baixar tudo": traz também os arquivos grandes que ainda não foram abertos neste aparelho. */
export async function baixarGrandes(): Promise<void> {
  if (rodando || !navigator.onLine || !navigator.serviceWorker?.controller) return;
  rodando = true;
  try {
    const lista = estado.grandes;
    let feitos = 0;
    mudar({ fase: 'copiando', feitos, total: lista.length });
    await emLotes(lista, 2, async ({ url }) => {
      await (await pegarArquivo(url))?.body?.cancel();
      mudar({ feitos: ++feitos });
    });
  } catch { /* sem conexão ou sessão encerrada: o botão continua lá */ }
  finally {
    rodando = false;
    const tem = await guardados(), r = await lerRodada();
    mudar({ fase: r?.fase ?? 'incompleta', feitos: r?.feitos ?? 0, total: r?.total ?? 0, grandes: estado.grandes.filter((g) => !tem.has(g.url)) });
  }
}

export async function copiarTudo(): Promise<void> {
  if (rodando || typeof navigator === 'undefined' || !navigator.onLine) return;
  if (!navigator.serviceWorker?.controller) return; // sem service worker não há onde guardar
  const ultima = await lerRodada();
  if (ultima && Date.now() - ultima.em < INTERVALO - 60_000 && Date.now() >= ultima.em && await caches.has('orbe-arquivos')) {
    const tem = await guardados();
    if (!rodando) mudar({ fase: ultima.fase, feitos: ultima.feitos, total: ultima.total, grandes: ultima.grandes.filter((g) => !tem.has(g.url)) });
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
    // Lidas antes das conversas: o que mudar no meio desta rodada é baixado na próxima
    const marcas = ((await (await pegar('/api/copia'))?.json()) as { marcas: Record<string, string> } | undefined)?.marcas ?? {};
    const novas: Record<string, string> = {};
    const arquivos = new Set<string>(), paginas = new Set<string>(), grandes = new Map<string, number>();
    const anotar = (a: { storage_path: string; size_bytes: number }) => {
      if (a.size_bytes > MAIOR_ARQUIVO) return;
      if (a.size_bytes > GRANDE) grandes.set(arquivo(a.storage_path), a.size_bytes);
      else arquivos.add(arquivo(a.storage_path));
    };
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
        lista.forEach(anotar);
        return;
      }
      // Nada mudou desde a última rodada: vale o que já está no aparelho
      const marca = marcas[c.id];
      const tenho = marca && marca === ultima?.marcas[c.id] ? await conversaGuardada(c.id) : null;
      if (tenho) {
        tenho.forEach((p) => p.attachments.forEach(anotar));
        novas[c.id] = marca;
        return;
      }
      let inteira = true;
      // Mensagens: as mesmas páginas de 100 que a conversa carrega (offset 0, 100, 200…)
      for (let offset = 0; offset < 20000; offset += 100) {
        const r = await pegar(`/api/channels/${c.id}/messages?offset=${offset}&limit=100`);
        if (!r) { falhas++; inteira = false; break; }
        const p = (await r.json()) as MessagePage;
        p.attachments.forEach(anotar);
        if (!p.has_more) break;
      }
      const extras = [await pegar(`/api/channels/${c.id}/pins`), await pegar(`/api/channels/${c.id}/attachments`)];
      if (marca && inteira && extras.every(Boolean)) novas[c.id] = marca;
    };
    await emLotes(ws.channels, 4, canal);

    // Arquivos: o service worker guarda cada um uma vez só (o conteúdo de um caminho nunca muda)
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
    if (!falhas) await limparAntigos(new Set([...arquivos, ...grandes.keys()]), paginas); // com falha, a lista pode estar incompleta

    // Confere o que realmente ficou no aparelho (o navegador pode recusar por falta de espaço)
    tem = await guardados();
    for (const u of tentados) if (!tem.has(u)) recusados[u] = Date.now();
    escrever(RECUSADOS, recusados);
    feitos = [...arquivos].filter((u) => tem.has(u)).length;
    const completa = feitos === total && !falhas;
    const fase = completa ? 'pronta' : 'incompleta';
    const lista = [...grandes].map(([url, bytes]) => ({ url, bytes }));
    await gravarRodada({ em: Date.now(), fase, feitos, total, grandes: lista, marcas: novas });
    mudar({ fase, feitos, total, grandes: lista.filter((g) => !tem.has(g.url)) });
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
