'use client';

import { useSyncExternalStore } from 'react';
import { artistasDe, type Escuta } from '../cartao';

/**
 * Tocador de música do ORBE. Um áudio só, fora das páginas: continua tocando ao trocar de canal.
 * Conta o tempo realmente ouvido (avançar a música não conta) e grava em /api/cartao/escutas;
 * sem conexão, as escutas ficam no aparelho e sobem depois.
 */
/** seg: a pessoa pediu para tocar a seguir (vem antes do resto da lista, na ordem dos pedidos). a: artistas separados por "; ". canal: a página de onde veio. */
export interface Faixa { id: string; ti: string; a: string; dur: number; seg?: boolean; canal?: string }
export const nomesArtistas = (a: string) => artistasDe(a).join(', ');
export type Repetir = 'nao' | 'todas' | 'uma';
export interface EstadoTocador {
  fila: Faixa[]; pos: number; tocando: boolean; tempo: number; dur: number;
  aleatorio: boolean; repetir: Repetir; volume: number; erro: string | null;
}
interface Registro { id: string; arquivo: string; at: number; segundos: number; duracao: number; titulo: string; artista: string }

const LS_VOL = 'orbe:volume', LS_ESC = 'orbe:escutas';
const inicial: EstadoTocador = { fila: [], pos: -1, tocando: false, tempo: 0, dur: 0, aleatorio: false, repetir: 'nao', volume: 1, erro: null };
let E = inicial;
let audio: HTMLAudioElement | null = null;
let ordem: Faixa[] = [];            // a fila antes de embaralhar
let falhas = 0;
const ouvintes = new Set<() => void>();
const mudar = (p: Partial<EstadoTocador>) => { E = { ...E, ...p }; ouvintes.forEach((f) => f()); };
export const ouvirTocador = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const estadoTocador = () => E;
export const useTocador = () => useSyncExternalStore(ouvirTocador, estadoTocador, () => inicial);
export const capaHref = (id: string) => `/api/cartao/mini/${id}`;

// ---------- tempo ouvido ----------
let reg: Registro | null = null, ouvido = 0, ultTempo = 0, ultRelogio = 0, ultEnvio = 0, enviando = false;
const lerPend = (): Record<string, Registro> => { try { return JSON.parse(localStorage.getItem(LS_ESC) ?? '{}'); } catch { return {}; } };
const gravarPend = (p: Record<string, Registro>) => { try { localStorage.setItem(LS_ESC, JSON.stringify(p)); } catch { /* sem espaço: segue tocando */ } };

export function escutaAtual(): Escuta | null {
  return reg && reg.segundos >= 3 ? [reg.arquivo, reg.at, reg.segundos, reg.duracao, reg.titulo, reg.artista] : null;
}
function novoRegistro(f: Faixa) {
  // crypto.randomUUID só existe em https ou localhost; o ORBE também abre por http na rede de casa
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const id = [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
  reg = { id, arquivo: f.id, at: Date.now(), segundos: 0, duracao: Math.round(f.dur), titulo: f.ti, artista: f.a };
  ouvido = 0; ultTempo = 0; ultRelogio = Date.now(); ultEnvio = Date.now();
}
function contar() {
  if (!audio || !reg) return;
  const d = audio.currentTime - ultTempo, relogio = (Date.now() - ultRelogio) / 1000;
  if (d > 0 && d <= relogio + 0.75) ouvido += d;
  ultTempo = audio.currentTime; ultRelogio = Date.now();
  reg.segundos = Math.round(ouvido);
  if (audio.duration && isFinite(audio.duration)) reg.duracao = Math.round(audio.duration);
}
function guardarEscuta() {
  contar();
  if (!reg || reg.segundos < 3) return;
  ultEnvio = Date.now();
  gravarPend({ ...lerPend(), [reg.id]: { ...reg } });
  void enviarEscutas();
}
export async function enviarEscutas() {
  if (enviando) return;
  enviando = true;
  try {
    for (let voltas = 0; voltas < 500; voltas++) {
      const r = Object.values(lerPend())[0];
      if (!r) break;
      const res = await fetch('/api/cartao/escutas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r), credentials: 'same-origin', keepalive: true });
      if (!res.ok && res.status !== 400) break;
      const p = lerPend();
      if (p[r.id]?.segundos === r.segundos) { delete p[r.id]; gravarPend(p); }
    }
  } catch { /* sem conexão: tenta na próxima */ } finally { enviando = false; }
}

// ---------- áudio ----------
function preparar(): HTMLAudioElement {
  if (audio) return audio;
  const a = (audio = new Audio());
  a.preload = 'auto';
  const v = Number(localStorage.getItem(LS_VOL) ?? 1);
  a.volume = v >= 0 && v <= 1 ? v : 1;
  E = { ...E, volume: a.volume };
  a.addEventListener('playing', () => { falhas = 0; ultTempo = a.currentTime; ultRelogio = Date.now(); mudar({ tocando: true, erro: null }); });
  a.addEventListener('pause', () => { guardarEscuta(); mudar({ tocando: false }); });
  a.addEventListener('seeking', () => { ultTempo = a.currentTime; ultRelogio = Date.now(); });
  a.addEventListener('durationchange', () => { if (isFinite(a.duration)) { mudar({ dur: a.duration }); posicaoNoSistema(); } });
  a.addEventListener('timeupdate', () => {
    if (!a.seeking) contar();
    if (Date.now() - ultEnvio > 15000 && !a.paused) guardarEscuta();
    mudar({ tempo: a.currentTime });
  });
  a.addEventListener('ended', () => {
    guardarEscuta();
    if (E.repetir === 'uma') tocarPos(E.pos); else proxima(true);
  });
  a.addEventListener('error', () => {
    if (!a.getAttribute('src')) return;
    mudar({ erro: 'Não foi possível tocar este arquivo.', tocando: false });
    if (++falhas < 4 && E.pos < E.fila.length - 1) setTimeout(() => { if (E.erro) proxima(true); }, 1500);
  });
  window.addEventListener('pagehide', guardarEscuta);
  window.addEventListener('online', () => void enviarEscutas());
  if ('mediaSession' in navigator) {
    const m = navigator.mediaSession, liga = (k: MediaSessionAction, f: MediaSessionActionHandler) => { try { m.setActionHandler(k, f); } catch { /* ação sem suporte */ } };
    liga('play', () => alternar(true)); liga('pause', () => alternar(false));
    liga('previoustrack', () => anterior()); liga('nexttrack', () => proxima());
    liga('seekto', (d) => { if (d.seekTime !== undefined) irPara(d.seekTime); });
  }
  return a;
}
function posicaoNoSistema() {
  if (!audio || !isFinite(audio.duration) || !('mediaSession' in navigator)) return;
  try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 }); } catch { /* opcional */ }
}
function tocarPos(pos: number) {
  const f = E.fila[pos], a = preparar();
  if (!f) return;
  guardarEscuta();
  f.seg = false;
  novoRegistro(f);
  a.src = `/api/cartao/arquivo/${f.id}`;
  mudar({ pos, tempo: 0, dur: f.dur, erro: null, tocando: true });
  if ('mediaSession' in navigator && 'MediaMetadata' in window) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: f.ti, artist: nomesArtistas(f.a), artwork: [{ src: capaHref(f.id), sizes: '360x360', type: 'image/webp' }] });
  }
  a.play().catch((e: Error) => { if (e.name === 'NotAllowedError') mudar({ tocando: false }); });
}
const embaralhar = <T,>(l: T[]) => { const r = [...l]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

/** Toca uma lista. `pos` -1 com aleatório: começa por qualquer uma. */
export function tocar(lista: Faixa[], pos: number, aleatorio = E.aleatorio) {
  if (!lista.length) return;
  const pedidas = E.pos < 0 ? [] : E.fila.slice(E.pos + 1).filter((f) => f.seg); // trocar de lista não desfaz a fila de "a seguir"
  ordem = lista; falhas = 0;
  if (!aleatorio) E = { ...E, fila: lista, aleatorio };
  else {
    const p = pos < 0 ? Math.floor(Math.random() * lista.length) : pos;
    E = { ...E, fila: [lista[p], ...embaralhar(lista.filter((_, i) => i !== p))], aleatorio };
  }
  const inicio = aleatorio ? 0 : Math.max(0, pos), atual = E.fila[inicio];
  if (pedidas.length) { E = { ...E, fila: encaixar(E.fila, atual, pedidas) }; ordem = encaixar(ordem, atual, pedidas); }
  tocarPos(inicio);
}
/** Depois da música atual e das que já foram pedidas: a primeira pedida toca primeiro. */
function encaixar(l: Faixa[], atual: Faixa, novas: Faixa[]) {
  let i = l.indexOf(atual) + 1;
  while (l[i]?.seg) i++;
  return [...l.slice(0, i), ...novas, ...l.slice(i)];
}
/** Põe no fim da fila de "tocar a seguir". Devolve em quantas músicas a primeira delas toca (0 = agora). */
export function aSeguir(l: Faixa[]): number {
  if (!l.length) return -1;
  const novas = l.map((f) => ({ ...f, seg: true }));
  if (E.pos < 0) { tocar(novas, 0, false); return 0; }
  const atual = E.fila[E.pos];
  ordem = encaixar(ordem, atual, novas);
  mudar({ fila: encaixar(E.fila, atual, novas) });
  return E.fila.indexOf(novas[0]) - E.pos;
}
/** Tira da fila uma música que ainda não tocou. */
export function tirarDaFila(pos: number) {
  const f = E.fila[pos];
  if (!f || pos <= E.pos) return;
  ordem = ordem.filter((x) => x !== f);
  mudar({ fila: E.fila.filter((_, i) => i !== pos) });
}
/** Arquivos renomeados, movidos ou excluídos no Gerenciador: a fila acompanha. */
export function arquivosMudaram(ids: Record<string, string>, fora: Set<string> = new Set()) {
  if (E.pos < 0) return;
  for (const f of new Set([...E.fila, ...ordem])) if (ids[f.id]) f.id = ids[f.id];
  if (reg && ids[reg.arquivo]) reg.arquivo = ids[reg.arquivo];
  const atual = E.fila[E.pos], fica = (f: Faixa) => f === atual || !fora.has(f.id), fila = E.fila.filter(fica);
  ordem = ordem.filter(fica);
  mudar({ fila, pos: fila.indexOf(atual) });
}
export function pularPara(pos: number) { falhas = 0; tocarPos(pos); }
export function alternar(tocar = !E.tocando) {
  if (E.pos < 0) return;
  if (tocar) void preparar().play().catch(() => mudar({ tocando: false })); else preparar().pause();
}
export function proxima(sozinha = false) {
  if (E.pos < 0) return;
  if (E.pos < E.fila.length - 1) tocarPos(E.pos + 1);
  else if (E.repetir === 'todas' || !sozinha) tocarPos(0);
  else mudar({ tocando: false });
}
export function anterior() {
  if (audio && (audio.currentTime > 3 || E.pos <= 0)) irPara(0); else tocarPos(E.pos - 1);
}
export function irPara(s: number) {
  if (!audio) return;
  contar();
  audio.currentTime = Math.max(0, Math.min(s, audio.duration || s));
  ultTempo = audio.currentTime; mudar({ tempo: audio.currentTime }); posicaoNoSistema();
}
export function definirVolume(v: number) { preparar().volume = v; try { localStorage.setItem(LS_VOL, String(v)); } catch { /* ignora */ } mudar({ volume: v }); }
export function alternarAleatorio() {
  const atual = E.fila[E.pos], resto = E.fila.slice(E.pos + 1);
  if (!E.aleatorio) mudar({ aleatorio: true, fila: [...E.fila.slice(0, E.pos + 1), ...resto.filter((f) => f.seg), ...embaralhar(resto.filter((f) => !f.seg))] });
  else mudar({ aleatorio: false, fila: ordem, pos: Math.max(0, ordem.indexOf(atual)) });
}
export function alternarRepetir() { mudar({ repetir: E.repetir === 'nao' ? 'todas' : E.repetir === 'todas' ? 'uma' : 'nao' }); }
export function fechar() {
  guardarEscuta(); reg = null;
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  ordem = []; mudar({ fila: [], pos: -1, tocando: false, tempo: 0, dur: 0, erro: null });
}
