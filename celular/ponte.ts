/** O que o motor precisa do aparelho: um banco SQLite e uma pasta de arquivos. */
export type Valor = string | number | null;
export interface Passo { s: string; p?: Valor[] }
export interface Ponte {
  /** Executa os passos numa transação só; devolve as linhas de cada um (vazio se não for consulta). */
  sql(passos: Passo[]): Promise<Valor[][][]>;
  grava(caminho: string, dados: Uint8Array, acrescenta: boolean): Promise<void>;
  le(caminho: string): Promise<Uint8Array | null>;
  copia(de: string, para: string): Promise<void>;
  apaga(caminho: string): Promise<void>;
  /** A pasta "backup-pessoal": ver Disco em sincronia/pasta.mjs. */
  disco(pedido: Record<string, unknown>): Promise<unknown>;
  /** Página em branco de um ORBE novo (pasta modelos/). */
  modelo(nome: string): Promise<Uint8Array>;
}
const g = globalThis as unknown as { __orbePonte?: Ponte };
export const ponte = () => { if (!g.__orbePonte) throw new Error('Ponte não ligada.'); return g.__orbePonte; };
export const ligaPonte = (p: Ponte) => { g.__orbePonte = p; };
