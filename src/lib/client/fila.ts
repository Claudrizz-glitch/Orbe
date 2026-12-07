'use client';

import { useSyncExternalStore } from 'react';
import { api, RequestError } from './api';
import { uploadAttachment } from './upload';
import type { Attachment, Message } from '../types';

/**
 * Fila de envios feitos sem conexão. Fica guardada no aparelho (IndexedDB, que aceita
 * arquivos) e é enviada, na ordem em que foi feita, assim que a conexão volta.
 *
 * - mensagem: nova mensagem (com anexos) num canal de conversa
 * - editar / apagar: mudanças numa mensagem que já existe
 * - pagina: dados salvos por uma página HTML. Ao sincronizar, só as chaves que a página
 *   mudou offline são aplicadas sobre o estado atual do servidor (o que foi alterado em
 *   outro aparelho nesse meio tempo não é apagado).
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
export interface ItemPagina extends Base { tipo: 'pagina'; channel_id: string; base: Items; items: Items }
export type ItemFila = ItemMensagem | ItemEditar | ItemApagar | ItemPagina;

export type EventoFila =
  | { tipo: 'mensagem'; item: ItemMensagem; message: Message; attachments: Attachment[] }
  | { tipo: 'editar'; item: ItemEditar; message: Message }
  | { tipo: 'apagar'; item: ItemApagar }
  | { tipo: 'pagina'; item: ItemPagina }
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
export async function enfileirarPagina(channel_id: string, base: Items, items: Items) {
  await carregar();
  const ja = itens.find((x): x is ItemPagina => x.tipo === 'pagina' && x.channel_id === channel_id);
  await gravar(ja ? { ...ja, items } : { id: novoId(), criado: new Date().toISOString(), tipo: 'pagina', channel_id, base, items });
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
const semRede = (e: unknown) => e instanceof RequestError ? e.status === 0 || e.status >= 500 : true;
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
      const atual = (await api<{ items: Items }>(`/api/channels/${it.channel_id}/page/state`)).items ?? {};
      const final: Items = { ...atual };
      for (const k of new Set([...Object.keys(it.base), ...Object.keys(it.items)])) {
        const antes = it.base[k], depois = it.items[k];
        if (antes === depois) continue;          // a página não mexeu nesta chave
        if (depois === undefined) delete final[k];
        else final[k] = depois;
      }
      await api(`/api/channels/${it.channel_id}/page/state`, { method: 'PUT', body: { items: final } });
      await tirar(it.id);
      emitir({ tipo: 'pagina', item: it });
      return;
    }
  }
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
        } catch (e) {
          if (semRede(e)) { agendar(30_000); return; }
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
  window.addEventListener('online', () => agendar(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && itens.length) agendar(500); });
  void carregar().then(() => { if (itens.length) agendar(1500); });
}
