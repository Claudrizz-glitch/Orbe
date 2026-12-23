'use client';

import { useSyncExternalStore } from 'react';
import { api, RequestError } from './api';
import { uploadAttachment } from './upload';
import { juntar } from '../juntar';
import type { Attachment, Message } from '../types';

/**
 * Fila de envios feitos sem conexão. Fica guardada no aparelho (IndexedDB, que aceita
 * arquivos) e é enviada, na ordem em que foi feita, assim que a conexão volta.
 *
 * - mensagem: nova mensagem (com anexos) num canal de conversa
 * - editar / apagar: mudanças numa mensagem que já existe
 * - pagina: dados salvos por uma página HTML. Se nada mudou no servidor nesse meio tempo, vão
 *   direto; senão, são juntados item por item com o que foi alterado em outro aparelho.
 */
export type Items = Record<string, string>;

interface Base { id: string; criado: string; erro?: string }
export interface ItemMensagem extends Base {
  tipo: 'mensagem'; channel_id: string;
  body: { content: string; identity_id: string | null; reply_to_id: string | null; display_at: string };
  arquivos: File[]; message_id?: string; feitos?: number;
}
export interface ItemEditar extends Base { tipo: 'editar'; channel_id: string; message_id: string; body: { content: string } }
export interface ItemApagar extends Base { tipo: 'apagar'; channel_id: string; message_id: string }
export interface ItemPagina extends Base { tipo: 'pagina'; channel_id: string; base: Items; items: Items; versao?: string | null }
export type ItemFila = ItemMensagem | ItemEditar | ItemApagar | ItemPagina;

export type EventoFila =
  | { tipo: 'mensagem'; item: ItemMensagem; message: Message; attachments: Attachment[] }
  | { tipo: 'editar'; item: ItemEditar; message: Message }
  | { tipo: 'apagar'; item: ItemApagar }
  | { tipo: 'pagina'; item: ItemPagina; final: Items; versao: string | null }
  | { tipo: 'descartado'; item: ItemFila; erro: string };

// ── Armazenamento ──────────────────────────────────────────
const DB = 'orbe-fila', LOJA = 'itens';
let dbp: Promise<IDBDatabase> | null = null;
function abrir(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
}
async function tx<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await abrir();
  return new Promise((res, rej) => {
    const t = db.transaction(LOJA, modo);
    const req = f(t.objectStore(LOJA));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

// Cópia em memória (para a interface ler sem esperar)
let itens: ItemFila[] = [];
let carregado: Promise<void> | null = null;
const ouvintes = new Set<() => void>();
const eventos = new Set<(e: EventoFila) => void>();
const avisar = () => { itens = [...itens]; ouvintes.forEach((f) => f()); };

function carregar() {
  return (carregado ??= tx<ItemFila[]>('readonly', (s) => s.getAll())
    .then((l) => { itens = (l ?? []).sort((a, b) => a.id.localeCompare(b.id)); avisar(); })
    .catch(() => { /* sem IndexedDB: a fila só vive nesta aba */ }));
}

async function gravar(it: ItemFila) {
  const i = itens.findIndex((x) => x.id === it.id);
  if (i >= 0) itens[i] = it; else itens.push(it);
  avisar();
  try { await tx('readwrite', (s) => { s.put(it); }); } catch { /* fica só em memória */ }
}
async function tirar(id: string) {
  itens = itens.filter((x) => x.id !== id);
  avisar();
  try { await tx('readwrite', (s) => { s.delete(id); }); } catch { /* ignore */ }
}

let seq = 0;
const novoId = () => `${Date.now().toString(36).padStart(9, '0')}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// ── API pública ────────────────────────────────────────────
export async function filaItens(): Promise<ItemFila[]> { await carregar(); return itens; }

export async function enfileirarMensagem(channel_id: string, body: ItemMensagem['body'], arquivos: File[]): Promise<ItemMensagem> {
  await carregar();
  const it: ItemMensagem = { id: novoId(), criado: new Date().toISOString(), tipo: 'mensagem', channel_id, body, arquivos };
  await gravar(it);
  agendar();
  return it;
}

export async function enfileirarEdicao(channel_id: string, message_id: string, content: string) {
  await carregar();
  const ja = itens.find((x): x is ItemEditar => x.tipo === 'editar' && x.message_id === message_id);
  await gravar(ja ? { ...ja, body: { content } } : { id: novoId(), criado: new Date().toISOString(), tipo: 'editar', channel_id, message_id, body: { content } });
  agendar();
}

export async function enfileirarExclusao(channel_id: string, message_id: string) {
  await carregar();
  for (const x of itens.filter((x) => x.tipo === 'editar' && x.message_id === message_id)) await tirar(x.id);
  await gravar({ id: novoId(), criado: new Date().toISOString(), tipo: 'apagar', channel_id, message_id });
  agendar();
}

/** Guarda o estado da página; várias gravações offline viram uma só (a base é a do início). */
export async function enfileirarPagina(channel_id: string, base: Items, items: Items, versao: string | null) {
  await carregar();
  const ja = itens.find((x): x is ItemPagina => x.tipo === 'pagina' && x.channel_id === channel_id);
  await gravar(ja ? { ...ja, items } : { id: novoId(), criado: new Date().toISOString(), tipo: 'pagina', channel_id, base, items, versao });
  agendar();
}

/** Muda o texto de uma mensagem que ainda está na fila. */
export async function editarNaFila(id: string, content: string) {
  const it = itens.find((x): x is ItemMensagem => x.id === id && x.tipo === 'mensagem');
  if (it) await gravar({ ...it, body: { ...it.body, content } });
}

export async function descartar(id: string) { await tirar(id); }

export function paginaPendente(channel_id: string): Items | null {
  const it = itens.find((x): x is ItemPagina => x.tipo === 'pagina' && x.channel_id === channel_id);
  return it ? it.items : null;
}

export function ouvirFila(f: (e: EventoFila) => void) { eventos.add(f); return () => { eventos.delete(f); }; }
const emitir = (e: EventoFila) => eventos.forEach((f) => { try { f(e); } catch { /* ignore */ } });

function assinar(f: () => void) { ouvintes.add(f); void carregar(); return () => { ouvintes.delete(f); }; }
export function useFila(): ItemFila[] {
  return useSyncExternalStore(assinar, () => itens, () => itens);
}

// ── Envio ──────────────────────────────────────────────────
/** O servidor não recusou a mudança, só não pôde recebê-la agora: sem rede, fora do ar, sessão vencida, hospedagem pausada (402) ou excesso de pedidos (429). */
export const podeEsperar = (e: unknown) => e instanceof RequestError ? [0, 401, 402, 429].includes(e.status) || e.status >= 500 : true;
let falhas = 0; // seguidas: cada uma dobra a espera (30 s até 16 min), para não gastar tráfego à toa
let rodando: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function agendar(ms = 300) {
  if (typeof window === 'undefined') return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void sincronizarFila(); }, ms);
}

async function enviar(it: ItemFila) {
  switch (it.tipo) {
    case 'mensagem': {
      let message_id = it.message_id;
      let message: Message | null = null;
      if (!message_id) {
        message = await api<Message>(`/api/channels/${it.channel_id}/messages`, {
          method: 'POST', body: { ...it.body, with_attachments: it.arquivos.length > 0 },
        });
        message_id = message.id;
        it = { ...it, message_id, feitos: 0 };
        await gravar(it); // se cair no meio dos anexos, continua daqui sem duplicar a mensagem
      }
      const attachments: Attachment[] = [];
      for (let i = it.feitos ?? 0; i < it.arquivos.length; i++) {
        attachments.push(await uploadAttachment(message_id, it.arquivos[i]));
        it = { ...it, feitos: i + 1 };
        await gravar(it);
      }
      if (!message) [message] = await api<Message[]>(`/api/messages/${message_id}/locate`).catch(() => [null as unknown as Message]);
      await tirar(it.id);
      if (message) emitir({ tipo: 'mensagem', item: it, message, attachments });
      return;
    }
    case 'editar': {
      const message = await api<Message>(`/api/messages/${it.message_id}`, { method: 'PATCH', body: it.body });
      await tirar(it.id);
      emitir({ tipo: 'editar', item: it, message });
      return;
    }
    case 'apagar': {
      try { await api(`/api/messages/${it.message_id}`, { method: 'DELETE' }); }
      catch (e) { if (!(e instanceof RequestError && e.status === 404)) throw e; } // já tinha sido apagada
      await tirar(it.id);
      emitir({ tipo: 'apagar', item: it });
      return;
    }
    case 'pagina': {
      const { final, versao } = await gravarPagina(it.channel_id, it.base, it.items, it.versao ?? null);
      // A página pode ter mudado de novo enquanto esta subia: o que veio depois continua na fila
      const agora = itens.find((x): x is ItemPagina => x.id === it.id && x.tipo === 'pagina');
      if (agora && agora.items !== it.items) {
        await gravar({ ...agora, base: it.items, versao: null });
        agendar();
      } else await tirar(it.id);
      emitir({ tipo: 'pagina', item: it, final, versao });
      return;
    }
  }
}

/**
 * Salva os dados de uma página. `versao` é a que ela tinha aberta: se ainda for a mais nova, grava direto,
 * sem baixar nada; se outra aba ou aparelho salvou depois (409), baixa o estado atual e junta as mudanças.
 */
export async function gravarPagina(canal: string, base: Items, items: Items, versao: string | null): Promise<{ final: Items; versao: string | null }> {
  const url = `/api/channels/${canal}/page/state`;
  let final = items;
  for (let i = 0; i < 4; i++) {
    if (versao) {
      try {
        const r = await api<{ entry: { id: string } | null }>(url, { method: 'PUT', body: { items: final, base: versao } });
        return { final, versao: r.entry?.id ?? versao };
      } catch (e) { if (!(e instanceof RequestError && e.status === 409)) throw e; }
    }
    const atual = await api<{ items: Items; versao: string }>(url);
    final = juntar(base, items, atual.items ?? {}, true)!;
    versao = atual.versao;
    // Página que nunca salvou nada: não há versão para conferir
    if (!versao) {
      const r = await api<{ entry: { id: string } | null }>(url, { method: 'PUT', body: { items: final } });
      return { final, versao: r.entry?.id ?? null };
    }
  }
  throw new RequestError(0, 'A página está sendo mudada em outro lugar agora. A mudança ficou guardada e sobe em instantes.');
}

/** Envia tudo o que está na fila, em ordem. Para no primeiro erro de conexão. */
export function sincronizarFila(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return (rodando ??= (async () => {
    try {
      await carregar();
      for (const it of [...itens]) {
        if (!itens.some((x) => x.id === it.id)) continue; // descartado enquanto isso
        try {
          await enviar(it);
          falhas = 0;
        } catch (e) {
          if (podeEsperar(e)) { agendar(30_000 * 2 ** Math.min(falhas++, 5)); return; }
          // O servidor recusou (ex.: o canal foi apagado): tira da fila e avisa
          const erro = (e as Error).message;
          await tirar(it.id);
          emitir({ tipo: 'descartado', item: it, erro });
        }
      }
    } finally { rodando = null; }
  })());
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { falhas = 0; agendar(500); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && itens.length) agendar(500); });
  void carregar().then(() => { if (itens.length) agendar(1500); });
}
