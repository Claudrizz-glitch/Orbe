'use client';

import type { Escuta, ItemCartao } from '../cartao';
import { api } from './api';
import { aSeguir, alternar, escutaAtual, estadoTocador, ouvirTocador, tocar, type Faixa } from './tocador';

export const arquivoHref = (id: string) => `/api/cartao/arquivo/${id}`;
interface Resposta { configurado: boolean; itens: ItemCartao[]; canais: string[] }

let itens = new Map<string, ItemCartao>();
let canais = new Set<string>();
let carregado: Promise<Resposta> | null = null;
function carregar(denovo = false): Promise<Resposta> {
  if (denovo || !carregado) {
    const p = (carregado = api<Resposta>('/api/cartao').then((r) => {
      itens = new Map(r.itens.map((i) => [i.id, i])); canais = new Set(r.canais);
      return r;
    }));
    p.catch(() => { if (carregado === p) carregado = null; });
  }
  return carregado;
}

/** Miniatura. O servidor não abre vídeos: na primeira vez o navegador captura um quadro e guarda lá. */
const semMini = new Set<string>();
const filasVideo: Promise<unknown>[] = [Promise.resolve(), Promise.resolve(), Promise.resolve()];
let proxFila = 0;
async function miniatura(id: string): Promise<Blob | null> {
  if (semMini.has(id)) return null;
  const r = await fetch(`/api/cartao/mini/${id}`, { credentials: 'same-origin' });
  if (r.status === 200) return r.blob();
  if (r.status !== 204) throw new Error('Não foi possível abrir a miniatura.');
  let b: Blob | null = null;
  if (itens.get(id)?.tp === 'video') {
    const k = proxFila++ % filasVideo.length, vez = filasVideo[k].then(() => quadro(id));
    filasVideo[k] = vez.catch(() => {});
    b = await vez.catch(() => null);
    if (b) void fetch(`/api/cartao/mini/${id}`, { method: 'PUT', body: b, credentials: 'same-origin' }).catch(() => {});
  }
  if (!b) semMini.add(id);
  return b;
}
function quadro(id: string): Promise<Blob | null> {
  return new Promise((ok) => {
    const v = document.createElement('video');
    const fim = (b: Blob | null) => { clearTimeout(t); v.removeAttribute('src'); v.load(); ok(b); };
    const t = setTimeout(() => fim(null), 12000);
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v.onerror = () => fim(null);
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 4); };
    v.onseeked = () => {
      const w = v.videoWidth, h = v.videoHeight, l = Math.min(w, h), c = document.createElement('canvas');
      if (!l) { fim(null); return; }
      c.width = c.height = 360;
      c.getContext('2d')!.drawImage(v, (w - l) / 2, (h - l) / 2, l, l, 0, 0, 360, 360);
      c.toBlob(fim, 'image/jpeg', 0.85);
    };
    v.src = arquivoHref(id);
  });
}

const faixas = (l: unknown): Faixa[] => (Array.isArray(l) ? l : []).slice(0, 5000).flatMap((x: Partial<Faixa>) => {
  const i = itens.get(String(x?.id));
  return i?.tp === 'audio' ? [{ id: i.id, ti: String(x.ti || i.ti || i.n).slice(0, 300), a: String(x.a ?? i.a ?? '').slice(0, 300), dur: i.dur ?? 0 }] : [];
});

export interface PedidoVisor { itens: ItemCartao[]; inicio: number; fav: Set<string> }
interface Contexto { canal: string; permitir: () => Promise<boolean>; ver: (p: PedidoVisor) => void }

/** Pedidos que uma página faz sobre o cartão (window.orbe.cartao). Só páginas autorizadas são atendidas. */
export async function pedidoCartao(acao: string, a: Record<string, unknown>, ctx: Contexto): Promise<unknown> {
  const r = await carregar(acao === 'lista');
  if (!r.configurado) return acao === 'lista' ? { configurado: false, itens: [] } : null;
  if (!canais.has(ctx.canal)) {
    if (acao !== 'lista' || !(await ctx.permitir())) throw new Error('sem-permissao');
    await api('/api/cartao/permitir', { method: 'POST', body: { canal: ctx.canal } });
    canais.add(ctx.canal);
  }
  const id = String(a.id ?? '');
  switch (acao) {
    case 'lista': return { configurado: true, itens: r.itens };
    case 'mini': return miniatura(id);
    case 'escutas': return (await api<{ escutas: Escuta[] }>('/api/cartao/escutas')).escutas;
    case 'ver': {
      const pedidos = Array.isArray(a.ids) ? a.ids : [], ids = pedidos.filter((x) => itens.has(String(x)));
      if (ids.length) ctx.ver({ itens: ids.map((x) => itens.get(String(x))!), inicio: Math.max(0, ids.indexOf(pedidos[Number(a.inicio) || 0])), fav: new Set(Array.isArray(a.fav) ? a.fav.map(String) : []) });
      return true;
    }
    case 'baixar': baixar(id); return true;
    case 'tocar': tocar(faixas(a.faixas), Number(a.inicio ?? 0), typeof a.aleatorio === 'boolean' ? a.aleatorio : undefined); return true;
    case 'seguir': { const [f] = faixas([a.faixa]); if (f) aSeguir(f); return true; }
    case 'alternar': alternar(); return true;
    case 'estado': return resumoTocador();
    default: throw new Error('Pedido desconhecido.');
  }
}
export const podeVerCartao = (canal: string) => canais.has(canal);

export function baixar(id: string) {
  const i = itens.get(id);
  if (!i) return;
  const l = document.createElement('a');
  l.href = `${arquivoHref(id)}?download=1`; l.download = i.n;
  document.body.append(l); l.click(); l.remove();
}

/** O que as páginas precisam saber do tocador (sem o andamento segundo a segundo). */
function resumoTocador() {
  const e = estadoTocador();
  return { id: e.fila[e.pos]?.id ?? null, tocando: e.tocando, escuta: escutaAtual() };
}
export function ouvirResumo(f: (r: ReturnType<typeof resumoTocador>) => void) {
  let antes = '';
  return ouvirTocador(() => {
    const r = resumoTocador(), k = `${r.id}|${r.tocando}|${r.escuta?.[1]}|${Math.floor((r.escuta?.[2] ?? 0) / 5)}`;
    if (k !== antes) { antes = k; f(r); }
  });
}
