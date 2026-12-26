import 'server-only';
import { createHash } from 'node:crypto';
import { store } from './store';
import { ApiError } from './api';

/**
 * Dados salvos pelas páginas HTML (o "localStorage" delas).
 * A página roda isolada (sandbox, sem acesso ao ORBE), então o ORBE injeta um
 * localStorage próprio que começa com o estado salvo e avisa o ORBE a cada mudança.
 * Cada gravação vira uma linha em page_history (retrato completo), o que permite ver e
 * restaurar versões anteriores. O que mudou é calculado na hora, comparando com a anterior.
 */

export type Items = Record<string, string>;
export interface Change { key: string; before: string | null; after: string | null }
export interface HistoryRow { id: string; channel_id: string; at: string; items: Items; changes: Change[] }

const MAX_BYTES = 1024 * 1024;   // dados de uma página
const MAX_KEYS = 500;
const KEEP = 1000;               // versões guardadas por página

export function validItems(v: unknown): Items {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError(400, 'Dados inválidos.');
  const out: Items = {};
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > MAX_KEYS) throw new ApiError(413, 'Dados demais nesta página.');
  for (const [k, val] of entries) {
    if (k.length > 200) throw new ApiError(400, 'Chave longa demais.');
    out[k] = String(val);
  }
  if (Buffer.byteLength(JSON.stringify(out)) > MAX_BYTES) throw new ApiError(413, 'A página tentou salvar mais de 1 MB.');
  return out;
}

export async function currentItems(channelId: string): Promise<Items> {
  const [r] = await store().select<HistoryRow>('page_history', {
    cols: 'items', eq: { channel_id: channelId }, order: [{ col: 'at', asc: false }], limit: 1,
  });
  return r?.items ?? {};
}

/** Versão mais recente dos dados de uma página (só o id: leve, serve para saber se algo mudou). */
export async function ultimaVersao(channelId: string): Promise<string> {
  const [r] = await store().select<{ id: string }>('page_history', {
    cols: 'id', eq: { channel_id: channelId }, order: [{ col: 'at', asc: false }], limit: 1,
  });
  return r?.id ?? '0';
}

/** Lista de versões, sem o conteúdo (são centenas de retratos completos: dezenas de MB). */
export async function history(channelId: string, limit = 300): Promise<Pick<HistoryRow, 'id' | 'at'>[]> {
  return store().select<HistoryRow>('page_history', {
    cols: 'id, at', eq: { channel_id: channelId }, order: [{ col: 'at', asc: false }], limit,
  });
}

/** O que mudou de um retrato para outro. */
function comparar(antes: Items, depois: Items): Change[] {
  const out: Change[] = [];
  for (const key of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
    const a = antes[key] ?? null, b = depois[key] ?? null;
    if (a !== b) out.push({ key, before: a, after: b });
  }
  return out;
}

/** O que mudou numa versão guardada, comparando com a versão anterior da mesma página. */
export async function mudancas(channelId: string, versao: string): Promise<(Change & { note?: string })[] | null> {
  const s = store();
  const [r] = await s.select<HistoryRow>('page_history', { cols: 'items, changes, at', eq: { id: versao, channel_id: channelId } });
  if (!r) return null;
  const [antes] = await s.select<HistoryRow>('page_history', {
    cols: 'items', eq: { channel_id: channelId }, lt: { at: r.at }, order: [{ col: 'at', asc: false }], limit: 1,
  });
  const out: (Change & { note?: string })[] = comparar(antes?.items ?? {}, r.items);
  const note = (r.changes as { note?: string }[]).find((c) => c.note)?.note;
  if (note && out.length) out[0].note = note;
  return out;
}

/** Grava o novo estado se algo mudou; devolve a entrada criada (ou null). */
export async function saveItems(channelId: string, items: Items, note?: string): Promise<Pick<HistoryRow, 'id' | 'at'> | null> {
  const s = store();
  const [last] = await s.select<HistoryRow>('page_history', { cols: 'items, at', eq: { channel_id: channelId }, order: [{ col: 'at', asc: false }], limit: 1 });
  const before = last?.items ?? {};
  // Relógio atrasado em relação ao de outro aparelho: a versão nova ainda assim é a mais recente
  const at = new Date(Math.max(Date.now(), last ? new Date(last.at).getTime() + 1 : 0)).toISOString();
  if (!comparar(before, items).length) return null;
  const changes = note ? [{ note }] : []; // só a observação: guardar o antes e o depois dobraria o espaço
  const [row] = await s.insert<HistoryRow>('page_history', [{ channel_id: channelId, at, items, changes }], { cols: 'id, at' });

  // Mantém só as versões mais recentes
  const old = await s.select<{ id: string }>('page_history', { cols: 'id', eq: { channel_id: channelId }, order: [{ col: 'at', asc: false }], offset: KEEP, limit: 500 });
  if (old.length) await s.remove('page_history', { in: { id: old.map((o) => o.id) } });
  return row;
}

/**
 * Dados que a página pede para ler de outras páginas do mesmo espaço (só leitura), com
 * <meta name="orbe-le" content="Nome do canal:chave">. Devolve { id do canal: { chave: valor } }.
 */
export async function outrasPaginas(html: string, channelId: string, spaceId: string): Promise<Record<string, Items>> {
  const out: Record<string, Items> = {};
  const lidos = new Map<string, Items>(); // cada página é lida do banco uma vez só
  for (const [c, chave] of await leituras(html, channelId, spaceId)) {
    if (!lidos.has(c)) lidos.set(c, await currentItems(c));
    out[c] = { ...out[c], [chave]: lidos.get(c)![chave] ?? '' };
  }
  return out;
}

async function leituras(html: string, channelId: string, spaceId: string): Promise<[string, string][]> {
  const pedidos = [...html.matchAll(/<meta\s+name="orbe-le"\s+content="([^":]{1,100}):([^"]{1,200})"/gi)].slice(0, 10);
  if (!pedidos.length) return [];
  const canais = await store().select<{ id: string; name: string }>('channels', { cols: 'id, name', eq: { space_id: spaceId } });
  return pedidos.flatMap(([, nome, chave]): [string, string][] => {
    const c = canais.find((x) => x.id !== channelId && x.name.normalize() === nome.trim().normalize());
    return c ? [[c.id, chave]] : [];
  });
}

/** Canais que a página lê, sem repetir. */
export async function canaisLidos(html: string, channelId: string, spaceId: string): Promise<string[]> {
  return [...new Set((await leituras(html, channelId, spaceId)).map(([c]) => c))];
}

/**
 * Etiqueta da página montada: arquivo + versão dos dados dela + versão das páginas que ela lê.
 * Enquanto nada muda, o aparelho usa a cópia que já tem (304) e o banco não reenvia a página.
 * O app troca a parte dos dados ao salvar (ver lib/client/copiaPagina.ts): manter o formato.
 */
const VERSAO_APP = (process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 10);
let versaoShim: string | undefined;
export function etiqueta(pagePath: string, origem: string, dados: string, outras: [string, string][]): string {
  // O script injetado também conta: se ele muda, a cópia guardada no aparelho deixa de valer
  versaoShim ??= createHash('sha256').update(storageShim({}, '')).digest('hex').slice(0, 10);
  const base = createHash('sha256').update(`${VERSAO_APP}|${versaoShim}|${origem}|${pagePath}`).digest('hex').slice(0, 20);
  return `"${[base, dados, ...outras.map(([c, v]) => `${c}~${v}`)].join('.')}"`;
}
/** A etiqueta que o aparelho tem continua valendo? */
export async function etiquetaVale(tag: string | null, pagePath: string, origem: string, channelId: string): Promise<boolean> {
  const t = tag?.replace(/^W\//, '') ?? '';
  if (!/^"[\w~.-]{20,2000}"$/.test(t)) return false;
  const outras = t.slice(1, -1).split('.').slice(2).map((x) => x.split('~')[0]);
  if (outras.length > 10 || outras.some((c) => !/^[0-9a-f-]{36}$/.test(c))) return false;
  const [dados, ...resto] = await Promise.all([channelId, ...outras].map(ultimaVersao));
  return etiqueta(pagePath, origem, dados, outras.map((c, i) => [c, resto[i]])) === t;
}

/** Script injetado no topo da página: troca o localStorage pelo do ORBE. */
export function storageShim(items: Items, parentOrigin: string, outras: Record<string, Items> = {}): string {
  const json = (x: unknown) => JSON.stringify(x)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script data-orbe="storage">(function(){
var M=new Map(Object.entries(/*orbe-itens*/${json(items)}/*orbe-itens*/)),T=null,O=${json(parentOrigin)};
function send(){T=null;if(window.parent!==window){try{window.parent.postMessage({orbe:"storage",items:Object.fromEntries(M)},O)}catch(e){}}}
function q(){if(!T)T=setTimeout(send,500)}
var S={getItem:function(k){k=String(k);return M.has(k)?M.get(k):null},setItem:function(k,v){M.set(String(k),String(v));q()},
removeItem:function(k){M.delete(String(k));q()},clear:function(){M.clear();q()},key:function(i){var a=Array.from(M.keys());return i<a.length?a[i]:null},
get length(){return M.size}};
try{Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return S}})}catch(e){}
addEventListener("pagehide",function(){if(T){clearTimeout(T);send()}});
var Q={},N=0,IN=window.parent!==window;
addEventListener("message",function(e){if(e.source!==window.parent)return;var d=e.data;if(d&&d.orbe==="reply"&&Q[d.id]){var q=Q[d.id];delete Q[d.id];if(d.error)q[1](new Error(d.error));else q[0](d.result)}});
function ask(t,a,ms){return new Promise(function(res,rej){if(!IN){rej(new Error("Disponível só dentro do ORBE."));return}var id=++N;Q[id]=[res,rej];
window.parent.postMessage({orbe:t,id:id,args:a||null},O);setTimeout(function(){if(Q[id]){delete Q[id];rej(new Error("O ORBE não respondeu. Recarregue a página do ORBE (Ctrl+F5) e tente de novo."))}},ms||10000)})}
addEventListener("message",function(e){if(e.source!==window.parent)return;var d=e.data;if(d&&d.orbe==="evento")dispatchEvent(new CustomEvent("orbe:"+d.nome,{detail:d.dado}))});
function ct(acao,a,ms){a=a||{};a.acao=acao;return ask("cartao",a,ms||60000)}
var U={};
var OU=/*orbe-outras*/${json(outras)}/*orbe-outras*/,OV={};for(var oi in OU)for(var ok in OU[oi])OV[ok]=OU[oi][ok];
window.orbe={inside:IN,outras:OV,files:function(){return ask("files")},open:function(id){return ask("open",{id:String(id)})},
read:function(id){return ask("read",{id:String(id)},30000)},
url:function(id){id=String(id);return U[id]||(U[id]=ask("read",{id:id},30000).then(function(r){return URL.createObjectURL(r.blob)},function(e){delete U[id];throw e}))},
menu:function(){if(IN)window.parent.postMessage({orbe:"menu"},O)},
upload:function(blob,name){return ask("upload",{blob:blob,name:String(name||"arquivo"),type:blob&&blob.type},120000)},
cartao:{lista:function(){return ct("lista",null,600000)},artista:function(){return ct("artista")},mini:function(id){return ct("mini",{id:id})},ver:function(ids,inicio,fav,mexe,editar){return ct("ver",{ids:ids,inicio:inicio||0,fav:fav||[],mexe:!!mexe,editar:!!editar})},
compartilhar:function(ids){return ct("compartilhar",{ids:ids},600000)},windows:function(oque,ids){return ct("windows",{oque:oque,ids:ids})},
mexer:function(p){return ct("mexer",{pedido:p},600000)},medidas:function(id){return ct("medidas",{id:id})},
baixar:function(id){return ct("baixar",{id:id})},tocar:function(faixas,inicio,aleatorio){return ct("tocar",{faixas:faixas,inicio:inicio,aleatorio:aleatorio})},seguir:function(f){return ct("seguir",{faixa:f})},
alternar:function(){return ct("alternar")},estado:function(){return ct("estado")},escutas:function(){return ct("escutas")}}};
function alvo(h){if(h===""||h==="top")return document.documentElement;var e=document.getElementById(h);if(!e)try{e=document.getElementById(decodeURIComponent(h))}catch(x){}
if(!e){var n=document.getElementsByName(h);e=n&&n[0]}return e||null}
function ir(h,ev){var e=alvo(h);if(!e)return false;if(ev)ev.preventDefault();
for(var p=e.parentElement;p;p=p.parentElement){if(p.tagName==="DETAILS"&&!p.open)p.open=true}
try{e.scrollIntoView({block:"start",behavior:"instant"})}catch(x){e.scrollIntoView()}
try{var r=e.getBoundingClientRect(),c=0,v=document.elementsFromPoint(innerWidth/2,Math.max(0,r.top)+1);for(var i=0;i<v.length;i++){for(var p=v[i];p&&p!==document.body;p=p.parentElement){var ps=getComputedStyle(p).position;if(ps==="sticky"||ps==="fixed"){var b=p.getBoundingClientRect();if(b.top<=r.top+1&&b.bottom>c)c=b.bottom}}}
if(c>r.top)scrollBy(0,-(c-r.top+8))}catch(x){}
try{history.replaceState(history.state,"","#"+h)}catch(x){}
try{dispatchEvent(new HashChangeEvent("hashchange"))}catch(x){}return true}
addEventListener("click",function(ev){if(ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
var a=ev.target&&ev.target.closest?ev.target.closest("a[href]"):null;if(!a)return;var raw=a.getAttribute("href")||"";
if(raw.charAt(0)==="#"){if(!ir(raw.slice(1),ev))ev.preventDefault();return}
if(/^https?:/i.test(raw)&&!a.target){a.target="_blank";a.rel="noopener"}});
})();</script>`;
}

/** Insere o script logo após <head> (ou no início do documento). */
export function injectShim(html: string, shim: string): string {
  const m = /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html);
  if (m) return html.slice(0, m.index + m[0].length) + shim + html.slice(m.index + m[0].length);
  const dt = /^\s*<!doctype[^>]*>/i.exec(html);
  return dt ? dt[0] + shim + html.slice(dt[0].length) : shim + html;
}
