'use client';

import { artistasDe, type Escuta, type Ficha, type ItemCartao } from '../cartao';
import { api } from './api';
import { arquivosMudaram, aSeguir, alternar, escutaAtual, estadoTocador, ouvirTocador, tocar, type Faixa } from './tocador';

/** Foto e texto levam o tamanho no endereço: depois de editados, o navegador não mostra a versão antiga. */
export const arquivoHref = (id: string) => { const i = itens.get(id); return `/api/cartao/arquivo/${id}${i && (i.tp === 'foto' || (i.tp === 'doc' && !/\.pdf$/i.test(i.n))) ? `?v=${i.t}` : ''}`; };
interface Resposta { configurado: boolean; windows?: boolean; itens: ItemCartao[]; pastas?: string[]; canais: string[] }

let itens = new Map<string, ItemCartao>();
let canais = new Set<string>();
let carregado: Promise<Resposta> | null = null;
let noPc = false;
export type Aparelho = 'celular' | 'windows' | 'web';
/** Onde os arquivos estão: neste celular, neste computador, ou longe (o navegador só baixa). */
export const aparelho = (): Aparelho => ((window as unknown as { __orbe?: string }).__orbe === 'celular' ? 'celular' : noPc ? 'windows' : 'web');
function carregar(denovo = false): Promise<Resposta> {
  if (denovo || !carregado) {
    const p = (carregado = Promise.all([api<Resposta>('/api/cartao'), api<{ fichas: Record<string, Ficha> }>('/api/cartao/fichas').catch(() => ({ fichas: {} as Record<string, Ficha> }))]).then(([r, { fichas }]) => {
      for (const i of r.itens) { const f = i.tp === 'audio' && Object.hasOwn(fichas, i.id) ? fichas[i.id] : null; if (f) { i.ti = f.t; i.a = f.a; i.g = f.g; } }
      itens = new Map(r.itens.map((i) => [i.id, i])); canais = new Set(r.canais); noPc = r.windows === true;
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
  const r = await fetch(`/api/cartao/mini/${id}?v=${itens.get(id)?.t ?? 0}`, { credentials: 'same-origin' });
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

const faixas = (l: unknown, canal: string): Faixa[] => (Array.isArray(l) ? l : []).slice(0, 5000).flatMap((x: Partial<Faixa>) => {
  const i = itens.get(String(x?.id));
  return i?.tp === 'audio' ? [{ id: i.id, ti: String(x.ti || i.ti || i.n).slice(0, 300), a: artistasDe(String(x.a ?? i.a ?? '').slice(0, 300)).join('; '), dur: i.dur ?? 0, canal }] : [];
});

export interface PedidoVisor { itens: ItemCartao[]; inicio: number; mexe?: boolean; editar?: boolean }
interface Contexto { canal: string; permitir: () => Promise<boolean>; permitirMexer: () => Promise<boolean>; confirmar: (o: { titulo: string; texto: string; botao: string }) => Promise<boolean>; ver: (p: PedidoVisor) => void }

// ---------- mudanças na pasta ----------
let mexem: Set<string> | null = null;
const nArq = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'arquivo' : 'arquivos'}`;
async function mexer(p: Record<string, unknown>, ctx: Contexto): Promise<unknown> {
  const acao = String(p.acao);
  if (acao === 'salva') throw new Error('Quem salva edições é o ORBE.');
  if (acao !== 'propriedades' && acao !== 'lixeira') {
    mexem ??= new Set((await api<{ mexem: string[] }>('/api/cartao/permitir')).mexem);
    if (!mexem.has(ctx.canal)) {
      if (!(await ctx.permitirMexer())) return { cancelado: true };
      await api('/api/cartao/permitir', { method: 'POST', body: { canal: ctx.canal, mexer: true } });
      mexem.add(ctx.canal);
    }
  }
  // Quem confirma é o ORBE, não a página
  if (acao === 'exclui') {
    const l = (Array.isArray(p.itens) ? p.itens : []).map(String), nome = (x: string) => x.slice(x.lastIndexOf('/') + 1);
    const n = [...itens.values()].filter((i) => { const c = i.p ? `${i.p}/${i.n}` : i.n; return l.some((x) => c === x || c.startsWith(x + '/')); }).length;
    if (!(await ctx.confirmar({ titulo: l.length === 1 ? `Excluir “${nome(l[0])}”?` : `Excluir ${l.length} itens?`, botao: 'Excluir', texto: `${nArq(n)} ${n === 1 ? 'vai' : 'vão'} para a lixeira do Gerenciador e ${n === 1 ? 'sai' : 'saem'} também dos outros aparelhos na próxima sincronização. Dá para restaurar por 30 dias.` }))) return { cancelado: true };
  }
  if (acao === 'esvazia') {
    const n = Array.isArray(p.ks) ? p.ks.length : 0;
    if (!(await ctx.confirmar({ titulo: 'Apagar de vez?', botao: 'Apagar de vez', texto: `${n} ${n === 1 ? 'item da lixeira será apagado' : 'itens da lixeira serão apagados'} deste aparelho. Não dá para desfazer.` }))) return { cancelado: true };
  }
  const r = await api<Record<string, unknown>>('/api/cartao/mexer', { method: 'POST', body: p });
  if (r.ids) arquivosMudaram(r.ids as Record<string, string>);
  if (acao === 'exclui') { const l = (p.itens as unknown[]).map(String); arquivosMudaram({}, new Set([...itens.values()].filter((i) => { const c = i.p ? `${i.p}/${i.n}` : i.n; return l.some((x) => c === x || c.startsWith(x + '/')); }).map((i) => i.id))); }
  const ids = r.ids as Record<string, string> | undefined;
  if (ids && Object.keys(ids).some((x) => itens.get(x)?.tp === 'audio')) await api('/api/cartao/escutas', { method: 'PATCH', body: { ids: Object.fromEntries(Object.entries(ids).filter(([x]) => itens.get(x)?.tp === 'audio')) } });
  return r;
}
// ---------- editar e compartilhar ----------
export type ModoSalvar = 'copia' | 'substitui';
/** Grava o arquivo editado: uma cópia ao lado, ou no lugar do original (que vai para a lixeira). A foto continua na data dela. */
export async function salvarEdicao(i: ItemCartao, b: Blob, ext: string, modo: ModoSalvar): Promise<ItemCartao> {
  if (b.size > 47 << 20) throw new Error('O arquivo ficou grande demais para salvar.');
  const de = crypto.randomUUID(), e = await fetch(`/api/cartao/entrada/${de}`, { method: 'PUT', body: await b.arrayBuffer(), credentials: 'same-origin' });
  if (!e.ok) throw new Error((await e.json().catch(() => null))?.error ?? 'Não consegui salvar.');
  const r = await api<{ p: string; id: string; t: number }>('/api/cartao/mexer', { method: 'POST', body: { acao: 'salva', p: i.p ? `${i.p}/${i.n}` : i.n, de, ext, modo, ...(i.tp === 'foto' ? { mt: i.d } : {}) } });
  // Reler a pasta inteira demora no celular: o arquivo novo já entra na lista, e a releitura vem depois
  const n: ItemCartao = { ...i, id: r.id, n: r.p.slice(r.p.lastIndexOf('/') + 1), t: r.t, ...(i.tp === 'foto' ? {} : { d: Date.now() }) };
  semMini.delete(r.id); itens.set(r.id, n); carregado = null;
  return n;
}
/** Envia arquivos para outros programas. No Windows, quando a janela de compartilhar não serve, o arquivo fica copiado para colar. */
export async function compartilhar(ids: string[]): Promise<'aberto' | 'copiado' | 'cancelado'> {
  if (!ids.some((x) => itens.has(x))) await carregar(); // do tocador, o Gerenciador pode nem ter sido aberto
  const l = ids.map((x) => itens.get(x)).filter((x) => !!x);
  if (!l.length) throw new Error('O arquivo não está mais na pasta.');
  if (aparelho() === 'celular') {
    if (l.length > 100) throw new Error('Compartilhe até 100 arquivos por vez.');
    await api('/api/celular/compartilha', { method: 'POST', body: l.map((i) => i.id) }); return 'aberto';
  }
  // O navegador aceita até 10 arquivos e 50 MB, e só alguns tipos
  if (navigator.canShare && l.length <= 10 && l.reduce((s, i) => s + i.t, 0) < 50e6) try {
    const files = await Promise.all(l.map(async (i) => { const r = await fetch(arquivoHref(i.id), { credentials: 'same-origin' }); if (!r.ok) throw new Error('fora'); const b = await r.blob(); return new File([b], i.n, { type: b.type.split(';')[0] }); }));
    if (navigator.canShare({ files })) { await navigator.share({ files }); return 'aberto'; }
  } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelado'; }
  if (aparelho() !== 'windows') throw new Error('Este navegador não compartilha este arquivo. Baixe e envie.');
  await noWindows('copiar', l.map((i) => i.id)); return 'copiado';
}
export const COPIADO = 'Copiado. Agora é só colar (Ctrl+V) na conversa, no e-mail ou em uma pasta.';
export const noWindows = (acao: 'copiar' | 'mostrar' | 'abrir', ids: string[]) => api('/api/cartao/local', { method: 'POST', body: { acao, ids } });
export const propriedades = (i: ItemCartao) => api<{ mt: number }>('/api/cartao/mexer', { method: 'POST', body: { acao: 'propriedades', p: i.p ? `${i.p}/${i.n}` : i.n } });

/** Largura e altura de uma foto ou vídeo, lidas pelo navegador. */
export function medidas(id: string): Promise<[number, number] | null> {
  const i = itens.get(id);
  if (i?.tp !== 'foto' && i?.tp !== 'video') return Promise.resolve(null);
  return new Promise((ok) => {
    const t = setTimeout(() => ok(null), 8000), fim = (w: number, h: number) => { clearTimeout(t); ok(w && h ? [w, h] : null); };
    if (i.tp === 'foto') { const m = new Image(); m.onload = () => fim(m.naturalWidth, m.naturalHeight); m.onerror = () => fim(0, 0); m.src = arquivoHref(id); }
    else { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => { fim(v.videoWidth, v.videoHeight); v.removeAttribute('src'); v.load(); }; v.onerror = () => fim(0, 0); v.src = arquivoHref(id); }
  });
}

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
    case 'lista': return { configurado: true, itens: r.itens, pastas: r.pastas, aparelho: aparelho() };
    case 'mexer': return mexer((a.pedido ?? {}) as Record<string, unknown>, ctx);
    case 'medidas': return medidas(id);
    case 'mini': return miniatura(id);
    case 'escutas': return (await api<{ escutas: Escuta[] }>('/api/cartao/escutas')).escutas;
    case 'ver': {
      const pedidos = Array.isArray(a.ids) ? a.ids : [], ids = pedidos.filter((x) => itens.has(String(x)));
      if (ids.length) ctx.ver({ itens: ids.map((x) => itens.get(String(x))!), inicio: Math.max(0, ids.indexOf(pedidos[Number(a.inicio) || 0])), mexe: a.mexe === true, editar: a.editar === true });
      return true;
    }
    case 'baixar': baixar(id); return true;
    case 'compartilhar': return compartilhar((Array.isArray(a.ids) ? a.ids : []).map(String));
    case 'windows': { const q = String(a.oque); if (q !== 'copiar' && q !== 'mostrar' && q !== 'abrir') throw new Error('Pedido desconhecido.'); await noWindows(q, (Array.isArray(a.ids) ? a.ids : []).map(String)); return true; }
    case 'tocar': tocar(faixas(a.faixas, ctx.canal), Number(a.inicio ?? 0), typeof a.aleatorio === 'boolean' ? a.aleatorio : undefined); return true;
    case 'seguir': return aSeguir(faixas(Array.isArray(a.faixa) ? a.faixa : [a.faixa], ctx.canal));
    case 'alternar': alternar(); return true;
    case 'artista': { const n = pedido?.canal === ctx.canal ? pedido.nome : null; if (n) pedido = null; return n; }
    case 'estado': return resumoTocador();
    default: throw new Error('Pedido desconhecido.');
  }
}
// No tocador, a pessoa tocou no nome de um artista: a página de onde a música veio mostra tudo dele.
// O pedido fica guardado até a página buscar, porque ela pode ainda estar abrindo.
let pedido: { canal: string; nome: string } | null = null;
const esperam = new Set<() => void>();
export function pedirArtista(canal: string, nome: string) { pedido = { canal, nome }; esperam.forEach((f) => f()); }
export const ouvirArtista = (f: () => void) => { esperam.add(f); return () => { esperam.delete(f); }; };
export const podeVerCartao = (canal: string) => canais.has(canal);

export function baixar(id: string) {
  const i = itens.get(id);
  if (!i) return;
  const l = document.createElement('a');
  l.href = `/api/cartao/arquivo/${id}?download=1`; l.download = i.n;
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
