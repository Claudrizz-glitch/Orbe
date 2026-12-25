/**
 * Junta duas versões dos dados de uma página que partiram da mesma base: o que este aparelho mudou
 * (de `base` para `meu`) entra por cima do que já está salvo (`atual`), item por item.
 *
 * - Listas de itens com id: o que foi acrescentado, editado ou apagado em cada lado é mantido.
 * - Editado de um lado e apagado do outro: fica o editado (não se perde texto).
 * - Itens sem id, mas com título único na lista (ex.: seções do currículo): o título faz o papel do id.
 * - O mesmo campo mudado nos dois lados: vale o deste aparelho; o outro continua no histórico.
 */
export type Itens = Record<string, string>;
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

/** Os dois lados criaram itens diferentes com o mesmo número: não há como saber qual é qual. */
class Choque extends Error {}

const ehObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function igual(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => igual(x, b[i]));
  if (ehObj(a) && ehObj(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && igual(a[k], b[k]));
  }
  return false;
}

/** undefined = não existe daquele lado. */
function tres(base: Json | undefined, meu: Json | undefined, atual: Json | undefined): Json | undefined {
  if (igual(meu, atual) || igual(base, meu)) return atual;
  if (igual(base, atual)) return meu;
  if (meu === undefined) return atual;
  if (atual === undefined) return meu;
  if (ehObj(meu) && ehObj(atual)) return objetos(ehObj(base) ? base : {}, meu, atual);
  if (Array.isArray(meu) && Array.isArray(atual)) return listas(Array.isArray(base) ? base : [], meu, atual);
  return meu;
}

function objetos(base: Obj, meu: Obj, atual: Obj): Obj {
  const out: [string, Json][] = [];
  const de = (o: Obj, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);
  for (const k of new Set([...Object.keys(atual), ...Object.keys(meu)])) {
    const v = tres(de(base, k), de(meu, k), de(atual, k));
    if (v !== undefined) out.push([k, v]);
  }
  return Object.fromEntries(out);
}

/** Lista → itens por chave, ou null se houver chave repetida ou faltando. */
function porChave(l: Json[], chave: (x: Json) => string | null): Map<string, Json> | null {
  const m = new Map<string, Json>();
  for (const x of l) {
    const k = chave(x);
    if (k === null || m.has(k)) return null;
    m.set(k, x);
  }
  return m;
}
const peloId = (x: Json) => (ehObj(x) && (typeof x.id === 'string' || typeof x.id === 'number') ? `${typeof x.id}:${x.id}` : null);
const peloTitulo = (x: Json) => (ehObj(x) && typeof x.title === 'string' && x.title.trim() ? `titulo:${x.title.trim().toLowerCase()}` : null);

function listas(base: Json[], meu: Json[], atual: Json[]): Json[] {
  let b = porChave(base, peloId), m = porChave(meu, peloId), a = porChave(atual, peloId);
  const comId = !!(b && m && a);
  if (!comId) { // sem isto, a seção editada e a antiga contariam como duas e ficariam repetidas
    b = porChave(base, peloTitulo); m = porChave(meu, peloTitulo); a = porChave(atual, peloTitulo);
  }
  if (!b || !m || !a) {
    // Lista de posições fixas (ex.: dias da semana, níveis): junta posição por posição
    if (base.length === meu.length && base.length === atual.length) return meu.map((x, i) => tres(base[i], x, atual[i])!);
    const texto = (x: Json) => JSON.stringify(x);
    b = porChave(base, texto); m = porChave(meu, texto); a = porChave(atual, texto);
    if (!b || !m || !a) return meu;
  }
  const B = b!, M = m!, A = a!;
  const fica = new Map<string, Json>();
  for (const k of new Set([...A.keys(), ...M.keys()])) {
    if (comId && k.startsWith('number:') && !B.has(k) && M.has(k) && A.has(k) && !igual(M.get(k), A.get(k))) throw new Choque();
    const v = tres(B.get(k), M.get(k), A.get(k));
    if (v !== undefined) fica.set(k, v);
  }
  // Ordem: a deste aparelho se ele reordenou; senão, a que já está salva. Os itens que só existem do
  // outro lado entram logo depois do vizinho que tinham lá.
  const comuns = (x: Map<string, Json>, y: Map<string, Json>) => [...x.keys()].filter((k) => y.has(k)).join('\n');
  const reordenei = comuns(M, B) !== comuns(B, M);
  const [guia, outra] = reordenei ? [M, A] : [A, M];
  const ordem = [...guia.keys()].filter((k) => fica.has(k));
  let antes: string | null = null;
  for (const k of outra.keys()) {
    if (!fica.has(k)) continue;
    if (!guia.has(k)) ordem.splice(antes === null ? 0 : ordem.indexOf(antes) + 1, 0, k);
    antes = k;
  }
  return ordem.map((k) => fica.get(k)!);
}

function valores(base: string | undefined, meu: string, atual: string): string {
  let j: [Json | undefined, Json, Json];
  try { j = [base === undefined ? undefined : JSON.parse(base), JSON.parse(meu), JSON.parse(atual)]; } catch { return meu; } // texto comum
  return JSON.stringify(tres(...j));
}

/** null = não dá para juntar sem risco (ver Choque). Com `forcar`, vale a chave deste aparelho. */
export function juntar(base: Itens, meu: Itens, atual: Itens, forcar = false): Itens | null {
  const final = { ...atual };
  for (const k of new Set([...Object.keys(base), ...Object.keys(meu)])) {
    const b = base[k], m = meu[k], a = atual[k];
    if (b === m || m === a) continue;                     // não mexi, ou já está igual
    if (m === undefined) { if (a === b) delete final[k]; continue; } // apaguei: só vale se ninguém editou
    if (a === undefined || a === b) { final[k] = m; continue; }
    try { final[k] = valores(b, m, a); }
    catch (e) {
      if (!(e instanceof Choque)) throw e;
      if (!forcar) return null;
      final[k] = m;
    }
  }
  return final;
}

export const mesmosItens = (a: Itens, b: Itens) => {
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => a[x] === b[x]);
};
